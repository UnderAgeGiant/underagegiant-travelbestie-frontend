import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { InsufficientKarmaModalComponent } from './insufficient-karma-modal.component';

describe('InsufficientKarmaModalComponent', () => {
  afterEach(() => jest.restoreAllMocks());

  function render(platform: string): HTMLElement {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    const fixture = TestBed.createComponent(InsufficientKarmaModalComponent);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('app: the notice replaces the buy button', () => {
    const el = render('android');
    expect(el.textContent).toContain('Comprar Token no está disponible en la app, solo en web');
    expect(el.textContent).not.toContain('Comprar tokens');
    expect(el.querySelector('a')).toBeNull();
    expect(el.textContent).toContain('¿Prefieres ganar tokens gratis?');
  });

  it('web: keeps the buy button and shows no notice', () => {
    const el = render('web');
    expect(el.textContent).toContain('Comprar tokens');
    expect(el.textContent).not.toContain('no está disponible en la app');
  });
});
