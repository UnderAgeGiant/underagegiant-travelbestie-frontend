import { Capacitor } from '@capacitor/core';
import { environment } from '../../../environments/environment';
import { publicOrigin, buildShareLink, buildWhatsappUrl, shareMessage, withReferral } from './share-url.util';

describe('share url helpers', () => {
  it('builds the public share link from a shareId', () => {
    expect(buildShareLink('abc', 'https://tripilove.app')).toBe('https://tripilove.app/shared/abc');
  });

  it('builds an api.whatsapp.com/send url (wa.me\'s redirect corrupts emoji into U+FFFD)', () => {
    const url = buildWhatsappUrl('Mi Viaje', 'abc', 'https://tripilove.app');
    expect(url.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(url).not.toContain('%EF%BF%BD');
    const text = decodeURIComponent(url.split('text=')[1]);
    expect(text).toContain('🌍');
    expect(text).toContain('Mi Viaje');
    expect(text).toContain('https://tripilove.app/shared/abc');
  });

  it('in the app links use the public site, never https://localhost', () => {
    expect(publicOrigin()).toBe(location.origin);
    const native = jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const site = jest.replaceProperty(environment, 'siteUrl', 'https://tripilove.com');
    expect(buildShareLink('abc')).toBe('https://tripilove.com/shared/abc');
    expect(decodeURIComponent(buildWhatsappUrl('V', 'abc'))).toContain('https://tripilove.com/shared/abc');
    native.mockRestore(); site.restore();
  });

  it('withReferral leaves the link unchanged without a code (logged-out sharer)', () => {
    expect(withReferral('https://x/shared/abc', null, 'shared_plan')).toBe('https://x/shared/abc');
  });

  it('withReferral appends ref and via', () => {
    expect(withReferral('https://x/shared/abc', 'ana7k2xq', 'shared_plan')).toBe('https://x/shared/abc?ref=ana7k2xq&via=shared_plan');
  });

  it('buildWhatsappUrl carries the sharer code', () => {
    const text = decodeURIComponent(buildWhatsappUrl('Mi Viaje', 'abc', 'https://x', undefined, 'ana7k2xq').split('text=')[1]);
    expect(text).toContain('https://x/shared/abc?ref=ana7k2xq&via=shared_plan');
  });

  it('shareMessage: own trip claims authorship, someone else’s does not', () => {
    expect(shareMessage(true)).toContain('armé');
    expect(shareMessage(false)).not.toContain('armé');
    expect(shareMessage(false)).toContain('Mira este viaje');
  });
});
