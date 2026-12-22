import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { routes } from '../../app.routes';
import { STORE_URLS, UpdateRequiredComponent } from './update-required.component';

describe('UpdateRequiredComponent', () => {
  afterEach(() => jest.restoreAllMocks());

  it('explains the update and opens the store; it has no other way out', () => {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    const fixture = TestBed.createComponent(UpdateRequiredComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Actualiza la app');
    expect(el.textContent).toContain('Esta versión ya no es compatible. Descarga la última para seguir usando Tripilove.');
    expect(el.querySelectorAll('a, button').length).toBe(1);
    el.querySelector<HTMLElement>('button')!.click();
    expect(open).toHaveBeenCalledWith(STORE_URLS.android, '_blank', 'noopener,noreferrer');
  });

  it.each([['android', false], ['web', true]])('on %s, leaving the route is allowed: %s', (platform, allowed) => {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform as string);
    const route = routes.find(r => r.path === 'update-required')!;
    const guard = route.canDeactivate![0] as () => boolean;
    expect(TestBed.runInInjectionContext(() => guard())).toBe(allowed);
  });
});
