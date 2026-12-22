import { Capacitor } from '@capacitor/core';
import { saveFile } from './save-file.util';

const writeFile = jest.fn();
const share = jest.fn();
jest.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: { writeFile: (o: unknown) => writeFile(o) } }));
jest.mock('@capacitor/share', () => ({ Share: { share: (o: unknown) => share(o) } }));

describe('saveFile', () => {
  const blob = new Blob(['hola'], { type: 'text/plain' });
  let click: jest.SpyInstance;
  beforeEach(() => {
    writeFile.mockReset().mockResolvedValue({ uri: 'file:///cache/plan.xlsx' });
    share.mockReset().mockResolvedValue({});
    click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:x'), revokeObjectURL: jest.fn() });
  });
  afterEach(() => jest.restoreAllMocks());

  it('web: downloads through an anchor', async () => {
    await saveFile(blob, 'plan.xlsx');
    expect(click).toHaveBeenCalledTimes(1);
    expect(share).not.toHaveBeenCalled();
  });

  it('app: a WebView ignores blob downloads, so the file goes to the share sheet', async () => {
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    await saveFile(blob, 'plan.xlsx');
    expect(click).not.toHaveBeenCalled();
    expect(writeFile).toHaveBeenCalledWith({ path: 'plan.xlsx', data: 'aG9sYQ==', directory: 'CACHE' });
    expect(share).toHaveBeenCalledWith({ files: ['file:///cache/plan.xlsx'] });
  });

  it('app: closing the share sheet is not an error', async () => {
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    share.mockRejectedValue(new Error('Share canceled'));
    await expect(saveFile(blob, 'plan.xlsx')).resolves.toBeUndefined();
  });

  it('app: a failed write is reported', async () => {
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    writeFile.mockRejectedValue(new Error('disk full'));
    await expect(saveFile(blob, 'plan.xlsx')).rejects.toThrow('disk full');
  });
});
