import { TestBed, ComponentFixture } from '@angular/core/testing';
import { of, throwError, Observable } from 'rxjs';
import { ReferralWelcomeComponent, RW_STYLES } from './referral-welcome.component';
import { ApiService } from '../../core/api/api.service';
import { ReferralService } from '../../core/referral/referral.service';
import { AuthModalService } from '../../core/auth/auth-modal.service';

describe('ReferralWelcomeComponent', () => {
  let fixture: ComponentFixture<ReferralWelcomeComponent>;
  const referral = { dismissWelcome: jest.fn() };
  const authModal = { openRegister: jest.fn() };

  function render(inviter: Observable<unknown>): HTMLElement {
    referral.dismissWelcome.mockReset();
    authModal.openRegister.mockReset();
    TestBed.configureTestingModule({
      imports: [ReferralWelcomeComponent],
      providers: [
        { provide: ApiService, useValue: { getInviter: jest.fn(() => inviter) } },
        { provide: ReferralService, useValue: referral },
        { provide: AuthModalService, useValue: authModal },
      ],
    });
    fixture = TestBed.createComponent(ReferralWelcomeComponent);
    fixture.componentRef.setInput('code', 'ana7k2xq');
    fixture.detectChanges();
    fixture.detectChanges(); // the inviter lookup starts after the first render
    return fixture.nativeElement as HTMLElement;
  }
  const title = (el: HTMLElement) => el.querySelector('#rw-title')!.textContent!;

  it('names the inviter by @username', () => {
    const el = render(of({ username: 'ana', firstName: 'Ana' }));
    expect(TestBed.inject(ApiService).getInviter).toHaveBeenCalledWith('ana7k2xq');
    expect(title(el)).toContain('@ana te invitó a unirte a Tripilove');
    expect(title(el)).toContain('el planificador de viajes con IA');
  });

  it('falls back to the first name when there is no username', () => {
    const el = render(of({ username: null, firstName: 'Ana' }));
    expect(title(el)).toContain('Ana te invitó');
    expect(title(el)).not.toContain('@');
  });

  it('shows the generic title when the lookup fails', () => {
    const el = render(throwError(() => ({ status: 404 })));
    expect(title(el)).toContain('Te invitaron a unirte a Tripilove');
  });

  it('Crear mi cuenta dismisses and opens the register tab', () => {
    const el = render(of({ username: 'ana', firstName: 'Ana' }));
    el.querySelector<HTMLButtonElement>('.btn-primary')!.click();
    expect(referral.dismissWelcome).toHaveBeenCalledTimes(1);
    expect(authModal.openRegister).toHaveBeenCalledTimes(1);
  });

  describe('closes without opening auth', () => {
    it('on ✕', () => {
      const el = render(of({ username: 'ana', firstName: 'Ana' }));
      el.querySelector<HTMLButtonElement>('.rw-x')!.click();
      expect(referral.dismissWelcome).toHaveBeenCalled();
      expect(authModal.openRegister).not.toHaveBeenCalled();
    });

    it('on Escape', () => {
      render(of({ username: 'ana', firstName: 'Ana' }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(referral.dismissWelcome).toHaveBeenCalled();
      expect(authModal.openRegister).not.toHaveBeenCalled();
    });

    it('on backdrop click (not on a click inside the card)', () => {
      const el = render(of({ username: 'ana', firstName: 'Ana' }));
      el.querySelector<HTMLElement>('.rw-title')!.click();
      expect(referral.dismissWelcome).not.toHaveBeenCalled();
      el.querySelector<HTMLElement>('.modal-backdrop')!.click();
      expect(referral.dismissWelcome).toHaveBeenCalled();
      expect(authModal.openRegister).not.toHaveBeenCalled();
    });
  });

  it('closes when the countdown bar finishes (focus on the dialog does not pause it)', () => {
    const el = render(of({ username: 'ana', firstName: 'Ana' }));
    expect(document.activeElement).toBe(el.querySelector('[role="dialog"]'));
    el.querySelector('.rw-timer span')!.dispatchEvent(new Event('animationend'));
    expect(referral.dismissWelcome).toHaveBeenCalledTimes(1);
    expect(RW_STYLES).not.toContain('focus-within');
  });

  it('is an accessible dialog', () => {
    const el = render(of({ username: 'ana', firstName: 'Ana' }));
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector('#' + dialog.getAttribute('aria-labelledby'))?.tagName).toBe('H2');
    expect(document.activeElement).toBe(dialog);
  });

  it('keeps the bar animating under reduced motion', () => {
    const block = RW_STYLES.slice(RW_STYLES.indexOf('prefers-reduced-motion'));
    expect(block).toContain('.rw-streamers');
    expect(block).not.toContain('.rw-timer');
  });
});
