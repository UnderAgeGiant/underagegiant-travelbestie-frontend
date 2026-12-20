import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { DeleteAccountComponent } from './delete-account.component';
import { AuthService } from '../../../core/auth/auth.service';
import { NavFacadeService } from '../../nav/nav-facade.service';
import { ToastService } from '../../../core/ui/toast.service';

function setup(auth: Partial<Record<'requestDeleteOtp' | 'deleteAccount', jest.Mock>>) {
  const nav = { doLogout: jest.fn() };
  const toast = { show: jest.fn() };
  TestBed.configureTestingModule({
    imports: [DeleteAccountComponent],
    providers: [
      { provide: AuthService, useValue: { currentUser: signal({ name: 'Ana', email: 'ana@mail.com' }), ...auth } },
      { provide: NavFacadeService, useValue: nav },
      { provide: ToastService, useValue: toast },
    ],
  });
  const f = TestBed.createComponent(DeleteAccountComponent);
  f.detectChanges();
  const el: HTMLElement = f.nativeElement;
  const q = (sel: string) => el.querySelector(sel) as HTMLElement | null;
  const type = (sel: string, v: string) => {
    const i = q(sel) as HTMLInputElement; i.value = v; i.dispatchEvent(new Event('input')); f.detectChanges();
  };
  const click = (sel: string) => { q(sel)!.click(); f.detectChanges(); };
  return { f, el, q, type, click, nav, toast };
}

describe('DeleteAccountComponent', () => {
  it('step 1 → requestDeleteOtp(pw) → step 2 shows the email; success deletes, toasts and logs out', () => {
    const requestDeleteOtp = jest.fn().mockReturnValue(of({ message: 'ok' }));
    const deleteAccount = jest.fn().mockReturnValue(of(undefined));
    const t = setup({ requestDeleteOtp, deleteAccount });
    t.click('[data-testid="delete-account-toggle"]');
    expect((t.q('[data-testid="delete-account-continue"]') as HTMLButtonElement).disabled).toBe(true);
    t.type('[data-testid="delete-account-password"]', 'pw');
    t.click('[data-testid="delete-account-continue"]');
    expect(requestDeleteOtp).toHaveBeenCalledWith('pw');
    expect(t.el.textContent).toContain('ana@mail.com');
    t.type('[data-testid="delete-account-otp"]', '12a3456');
    expect((t.q('[data-testid="delete-account-otp"]') as HTMLInputElement).value).toBe('123456');
    t.click('[data-testid="delete-account-confirm"]');
    expect(deleteAccount).toHaveBeenCalledWith('pw', '123456');
    expect(t.toast.show).toHaveBeenCalledWith('Tu cuenta fue eliminada.');
    expect(t.nav.doLogout).toHaveBeenCalled();
  });

  it('shows server errors inline (wrong password, wrong code) and resends with the stored password', () => {
    const requestDeleteOtp = jest.fn()
      .mockReturnValueOnce(throwError(() => new Error('La contraseña actual es incorrecta.')))
      .mockReturnValue(of({ message: 'ok' }));
    const deleteAccount = jest.fn().mockReturnValue(throwError(() => new Error('Código incorrecto. Se ha enviado un nuevo código a tu correo.')));
    const t = setup({ requestDeleteOtp, deleteAccount });
    t.click('[data-testid="delete-account-toggle"]');
    t.type('[data-testid="delete-account-password"]', 'bad');
    t.click('[data-testid="delete-account-continue"]');
    expect(t.q('[data-testid="delete-account-error"]')?.textContent).toContain('La contraseña actual es incorrecta.');
    t.type('[data-testid="delete-account-password"]', 'pw');
    t.click('[data-testid="delete-account-continue"]');
    t.type('[data-testid="delete-account-otp"]', '000000');
    t.click('[data-testid="delete-account-confirm"]');
    expect(t.q('[data-testid="delete-account-error"]')?.textContent).toContain('Código incorrecto.');
    t.click('[data-testid="delete-account-resend"]');
    expect(requestDeleteOtp).toHaveBeenLastCalledWith('pw');
    expect(t.nav.doLogout).not.toHaveBeenCalled();
  });

  it('the header toggle is disabled while a request is in flight (review: collapse mid-request reopened step 2 with no password)', () => {
    const t = setup({ requestDeleteOtp: jest.fn().mockReturnValue(new Subject()), deleteAccount: jest.fn() });
    t.click('[data-testid="delete-account-toggle"]');
    t.type('[data-testid="delete-account-password"]', 'pw');
    t.click('[data-testid="delete-account-continue"]');
    expect((t.q('[data-testid="delete-account-toggle"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Cancelar collapses the row and clears the password', () => {
    const t = setup({ requestDeleteOtp: jest.fn().mockReturnValue(of({ message: 'ok' })), deleteAccount: jest.fn() });
    t.click('[data-testid="delete-account-toggle"]');
    t.type('[data-testid="delete-account-password"]', 'pw');
    t.click('[data-testid="delete-account-continue"]');
    t.click('[data-testid="delete-account-cancel"]');
    expect(t.q('[data-testid="delete-account-otp"]')).toBeNull();
    expect(t.q('[data-testid="delete-account-password"]')).toBeNull();
    t.click('[data-testid="delete-account-toggle"]');
    expect((t.q('[data-testid="delete-account-password"]') as HTMLInputElement).value).toBe('');
  });
});
