import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { WelcomeBackModalComponent } from './welcome-back-modal.component';
import { AuthService } from '../../core/auth/auth.service';

function setup(shown: boolean) {
  const returningUserWelcome = signal(shown);
  const dismissReturningUserWelcome = jest.fn(() => returningUserWelcome.set(false));
  TestBed.configureTestingModule({
    imports: [WelcomeBackModalComponent],
    providers: [{ provide: AuthService, useValue: { returningUserWelcome, dismissReturningUserWelcome } }],
  });
  const f = TestBed.createComponent(WelcomeBackModalComponent);
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement, dismissReturningUserWelcome, returningUserWelcome };
}

describe('WelcomeBackModalComponent', () => {
  it('is hidden while the flag is false', () => {
    expect(setup(false).el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows the exact copy and "Empezar" dismisses it', () => {
    const { f, el, dismissReturningUserWelcome } = setup(true);
    expect(el.querySelector('h2')?.textContent?.trim()).toBe('¡Bienvenido de vuelta!');
    expect(el.querySelector('p')?.textContent?.trim())
      .toBe('Qué bueno verte otra vez. Como ya tuviste una cuenta, esta vez no recibes los Token de bienvenida.');
    const btn = el.querySelector('button') as HTMLButtonElement;
    expect(btn.textContent?.trim()).toBe('Empezar');
    expect(document.activeElement).toBe(btn);
    btn.click(); f.detectChanges();
    expect(dismissReturningUserWelcome).toHaveBeenCalled();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('Escape and a backdrop click dismiss it', () => {
    const { f, el, dismissReturningUserWelcome, returningUserWelcome } = setup(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dismissReturningUserWelcome).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));   // already closed: no second dismiss
    expect(dismissReturningUserWelcome).toHaveBeenCalledTimes(1);
    returningUserWelcome.set(true); f.detectChanges();
    (el.querySelector('.modal-backdrop') as HTMLElement).click();
    expect(dismissReturningUserWelcome).toHaveBeenCalledTimes(2);
  });
});
