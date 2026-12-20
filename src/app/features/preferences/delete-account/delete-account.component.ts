import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { NavFacadeService } from '../../nav/nav-facade.service';
import { ToastService } from '../../../core/ui/toast.service';

/** F90: last row of the profile's account accordion. Password → emailed code → the account is gone (contract §1.10/§1.11). */
@Component({
  selector: 'tb-delete-account',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="pref-accordion-hd" type="button" data-testid="delete-account-toggle"
            [attr.aria-expanded]="step() !== 'closed'" [disabled]="requestLoading() || deleteLoading()" (click)="toggle()">
      <span style="font-size:17px" aria-hidden="true">🗑️</span>
      <div style="flex:1;text-align:left">
        <div class="pref-accordion-title delete-account-title" i18n="@@account.delete.title">Eliminar cuenta</div>
      </div>
      <span class="pref-accordion-chevron">{{ step() !== 'closed' ? '▴' : '▾' }}</span>
    </button>

    @if (step() === 'password') {
      <div class="pref-accordion-bd delete-account">
        <p class="delete-account-lead" i18n="@@account.delete.lead">Esto elimina tu cuenta para siempre.</p>
        <p class="delete-account-note">
          <strong i18n="@@account.delete.goneLabel">Se borran:</strong>
          <ng-container i18n="@@account.delete.gone">tus viajes, favoritos, seguidores, trofeos, puntajes y notificaciones.</ng-container>
        </p>
        <p class="delete-account-note">
          <strong i18n="@@account.delete.keptLabel">Se mantienen:</strong>
          <ng-container i18n="@@account.delete.kept">los viajes que otros copiaron, tus comentarios (como "Usuario eliminado") y los viajes compartidos con colaboradores, que pasan al primer colaborador.</ng-container>
        </p>
        <div class="form-group">
          <label class="form-label" for="delete-account-password" i18n="@@profile.currentPasswordLabel">Contraseña actual</label>
          <input class="form-input" id="delete-account-password" data-testid="delete-account-password"
                 type="password" autocomplete="current-password" placeholder="••••••••"
                 [value]="password()" (input)="onPasswordInput($event)" (keydown.enter)="requestCode()" />
          @if (error()) { <div class="delete-account-error" role="alert" data-testid="delete-account-error">{{ error() }}</div> }
        </div>
        <button class="btn-pill delete-account-btn" type="button" data-testid="delete-account-continue"
                [disabled]="!password() || requestLoading()" (click)="requestCode()">
          @if (requestLoading()) { <span class="btn-spinner"></span> }
          <ng-container i18n="@@account.delete.continue">Continuar</ng-container>
        </button>
      </div>
    }

    @if (step() === 'code') {
      <div class="pref-accordion-bd delete-account">
        <p class="delete-account-note delete-account-sent" i18n="@@account.delete.codeSentTo">Te enviamos un código a <strong>{{ email() }}</strong>.</p>
        <div class="form-group">
          <label class="form-label" for="delete-account-otp" i18n="@@nav.otpLabel">Código de verificación</label>
          <input class="form-input delete-account-otp" id="delete-account-otp" data-testid="delete-account-otp"
                 type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
                 i18n-placeholder="@@nav.otpPlaceholder" placeholder="000000"
                 [value]="otp()" (input)="onOtpInput($event)" (keydown.enter)="confirmDelete()" />
          @if (error()) { <div class="delete-account-error" role="alert" data-testid="delete-account-error">{{ error() }}</div> }
          @else if (resent()) { <div class="delete-account-hint" role="status" i18n="@@account.delete.resent">Te enviamos un código nuevo.</div> }
        </div>
        <div class="delete-account-actions">
          <button class="btn-pill delete-account-btn" type="button" data-testid="delete-account-confirm"
                  [disabled]="otp().length !== 6 || deleteLoading()" (click)="confirmDelete()">
            @if (deleteLoading()) { <span class="btn-spinner"></span> }
            <ng-container i18n="@@account.delete.confirm">Eliminar mi cuenta</ng-container>
          </button>
          <button class="delete-account-link" type="button" data-testid="delete-account-resend"
                  [disabled]="requestLoading() || deleteLoading()" (click)="resend()" i18n="@@account.delete.resend">Reenviar código</button>
          <button class="delete-account-link" type="button" data-testid="delete-account-cancel"
                  [disabled]="deleteLoading()" (click)="reset()" i18n="@@account.delete.cancel">Cancelar</button>
        </div>
      </div>
    }
  `,
})
export class DeleteAccountComponent {
  private readonly auth = inject(AuthService);
  private readonly nav = inject(NavFacadeService);
  private readonly toast = inject(ToastService);

  readonly step = signal<'closed' | 'password' | 'code'>('closed');
  /** Kept only until success or cancel: "Reenviar código" needs it again. */
  readonly password = signal('');
  readonly otp = signal('');
  readonly error = signal('');
  readonly resent = signal(false);
  readonly requestLoading = signal(false);
  readonly deleteLoading = signal(false);
  readonly email = computed(() => this.auth.currentUser()?.email ?? '');

  toggle(): void {
    if (this.step() === 'closed') this.step.set('password');
    else this.reset();
  }

  reset(): void {
    this.step.set('closed');
    this.password.set('');
    this.otp.set('');
    this.error.set('');
    this.resent.set(false);
  }

  onPasswordInput(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
  }

  /** Same filter as the auth modal: write the digits back to the DOM, or a rejected char stays visible. */
  onOtpInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    input.value = digits;
    this.otp.set(digits);
  }

  requestCode(): void {
    if (!this.password() || this.requestLoading()) return;
    this.send(() => { this.step.set('code'); this.otp.set(''); });
  }

  resend(): void {
    if (this.requestLoading()) return;
    this.send(() => { this.otp.set(''); this.resent.set(true); });
  }

  confirmDelete(): void {
    if (this.otp().length !== 6 || this.deleteLoading()) return;
    this.deleteLoading.set(true);
    this.error.set('');
    this.resent.set(false);
    this.auth.deleteAccount(this.password(), this.otp()).subscribe({
      next: () => {
        this.deleteLoading.set(false);
        this.reset();
        this.toast.show($localize`:@@account.delete.done:Tu cuenta fue eliminada.`);
        this.nav.doLogout();   // the rest of the logout cleanup + landing; the session is already cleared
      },
      error: (e: Error) => { this.deleteLoading.set(false); this.error.set(e.message); },
    });
  }

  private send(onSent: () => void): void {
    this.requestLoading.set(true);
    this.error.set('');
    this.resent.set(false);
    this.auth.requestDeleteOtp(this.password()).subscribe({
      next: () => { this.requestLoading.set(false); onSent(); },
      error: (e: Error) => { this.requestLoading.set(false); this.error.set(e.message); },
    });
  }
}
