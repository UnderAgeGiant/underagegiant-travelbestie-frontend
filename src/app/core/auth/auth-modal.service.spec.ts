import { AuthModalService } from './auth-modal.service';

describe('AuthModalService', () => {
  it('openRegister opens on the register mode; openLogin switches back to login', () => {
    const svc = new AuthModalService();
    expect(svc.mode()).toBe('login');
    svc.openRegister();
    expect(svc.isOpen()).toBe(true);
    expect(svc.mode()).toBe('register');
    svc.openLogin();
    expect(svc.mode()).toBe('login');
  });
});
