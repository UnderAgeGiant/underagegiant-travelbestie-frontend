import { Component, ElementRef, inject, signal, computed, effect, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Capacitor } from '@capacitor/core';
import { publicOrigin } from '../../../core/share/share-url.util';
import { AuthModalService } from '../../../core/auth/auth-modal.service';
import { TripService } from '../../trip/trip.service';
import { KarmaService } from '../../../core/karma/karma.service';
import { SavedPlansService } from '../../../core/saved-plans/saved-plans.service';
import { FavoritesService } from '../../../core/favorites/favorites.service';
import { CompanionSuggestionService } from '../../../core/ai/companion-suggestion.service';
import { FirstPlanService } from '../../../core/first-plan/first-plan.service';
import { ApiService } from '../../../core/api/api.service';
import { ReferralService } from '../../../core/referral/referral.service';
import type { Inviter } from '../../../core/models/referral.model';
import { environment } from '../../../../environments/environment';
import { computePasswordStrength, passwordStrengthColor, isPasswordStrengthBarActive } from '../../../core/utils/password-strength.util';

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** Loads Cloudflare Turnstile on first use (not from index.html, so pages that never open the modal skip ~24 KB).
 *  One <script> however often it is called; the DOM element is the cache. Resolves once `window.turnstile` exists. */
export function loadTurnstileScript(): Promise<void> {
  if ((window as any).turnstile) return Promise.resolve();
  let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`);
  if (!script) {
    script = document.createElement('script');
    script.src = TURNSTILE_SRC;
    script.async = true;
    document.head.appendChild(script);
  }
  const el = script;
  return new Promise((resolve, reject) => {
    el.addEventListener('load', () => resolve(), { once: true });
    // Drop a failed tag so the next open retries instead of waiting on a dead element forever.
    el.addEventListener('error', () => { el.remove(); reject(new Error('turnstile load failed')); }, { once: true });
  });
}

@Component({
  selector: 'app-auth-modal',
  imports: [RouterLink],
  template: `
    @if (firstPlan.cloningShared()) {
      <!-- F79: the shared plan the visitor tapped "Clonar" on is being copied free; not dismissable while it runs. -->
      <div class="modal-backdrop fp-cloning-backdrop">
        <div class="modal fp-cloning" role="dialog" aria-modal="true" aria-labelledby="fpCloningTitle" aria-describedby="fpCloningLine">
          <img class="fp-cloning-dog" src="/Dog-waiting-1.png" alt="" width="56" height="102" />
          <div class="modal-title" id="fpCloningTitle" i18n="@@firstplan.cloningTitle">Estamos copiando este plan para ti ✨</div>
          <p id="fpCloningLine" aria-live="polite" i18n="@@firstplan.cloningLine">En un momento lo tendrás en tu cuenta, listo para editar.</p>
          <span class="fp-cloning-spinner" aria-hidden="true"></span>
        </div>
      </div>
    }
    @if (registerSuccessOpen()) {
      <div class="register-success" style="position:fixed;inset:0;z-index:1000;background:rgba(15,10,30,0.72);display:flex;align-items:center;justify-content:center;padding:16px">
        <div style="background:#fff;border-radius:24px;max-width:380px;width:100%;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,0.28)">
          <div style="background:linear-gradient(135deg,var(--mint),var(--sky));padding:40px 32px 32px;text-align:center">
            <div style="font-size:52px;margin-bottom:14px">🎉</div>
            <div style="font-family:'Cormorant Garamond',Georgia,serif;font-size:32px;font-weight:500;color:#fff;line-height:1.15;letter-spacing:-0.5px">
              ¡Bienvenido,<br><em>{{ registerSuccessName() }}</em>!
            </div>
          </div>
          <div style="padding:28px 32px 32px;text-align:center">
            <p style="font-size:14px;color:var(--t2);line-height:1.7;margin:0 0 24px">
              Tu cuenta ha sido creada exitosamente. ¡Ya puedes empezar a planear tus aventuras y compartirlas con tus amigos!
            </p>
            <button class="btn-pill btn-primary" data-back-close
                    style="width:100%;justify-content:center;font-size:14px"
                    (click)="dismissRegisterSuccess()">
              ¡Empezar a planear! ✈️
            </button>
          </div>
        </div>
      </div>
    }

    @if (authModal.isOpen()) {
      <div class="modal-backdrop">
        <div class="modal">
          <div class="modal-head" style="position:relative"
               [style.background]="loginMode() === 'register'
                 ? 'linear-gradient(135deg,var(--mint),var(--sky))'
                 : 'linear-gradient(135deg,var(--lav),var(--peach))'">
            <button type="button"
                    style="position:absolute;top:10px;right:12px;background:rgba(255,255,255,0.15);border:none;color:#fff;font-size:16px;line-height:1;padding:5px 8px;border-radius:8px;cursor:pointer;transition:background .12s"
                    i18n-aria-label="@@buyKarma.closeAriaLabel" aria-label="Cerrar"
                    (click)="cancel()">✕</button>
            @if (loginMode() === 'reset') {
              <div class="modal-title" i18n="@@nav.resetTitle">Recuperar contraseña 🔑</div>
              <div class="modal-sub" i18n="@@nav.resetSubtitle">Te enviaremos un código a tu correo</div>
            } @else if (loginMode() === 'login') {
              <div class="modal-title" i18n="@@nav.loginTitle">¡Bienvenido de vuelta! 👋</div>
              <div class="modal-sub" i18n="@@nav.loginSubtitle">Inicia sesión para guardar tus viajes</div>
            } @else {
              <div class="modal-title" i18n="@@nav.registerTitle">Crear cuenta ✨</div>
              <div class="modal-sub" i18n="@@nav.registerSubtitle">Únete y planifica viajes con tus amigos</div>
            }
          </div>
          <div class="modal-body">
            @if (loginMode() === 'login') {
              <div class="form-group">
                <label class="form-label" i18n="@@nav.emailLabel">Correo electrónico</label>
                <input class="form-input" type="email"
                       i18n-placeholder="@@nav.emailPlaceholder" placeholder="tú@correo.com"
                       [value]="loginEmail()"
                       (input)="loginEmail.set($any($event.target).value)" />
              </div>
              <div class="form-group" style="margin-bottom:0">
                <label class="form-label" i18n="@@nav.passwordLabel">Contraseña</label>
                <div style="position:relative">
                  <input class="form-input" style="padding-right:72px"
                         [type]="showPassword() ? 'text' : 'password'" placeholder="••••••••"
                         [value]="loginPassword()"
                         (input)="loginPassword.set($any($event.target).value)" />
                  <button type="button"
                          style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;font-size:11px;font-weight:600;color:var(--lav-d);cursor:pointer;padding:4px 2px;line-height:1"
                          (click)="showPassword.set(!showPassword())">
                    {{ showPassword() ? 'Ocultar' : 'Ver' }}
                  </button>
                </div>
              </div>
            }
            @if (loginMode() === 'register') {
              @if (!otpStep()) {
                @if (inviter(); as inv) {
                  <div class="ref-invited-by">
                    <div class="ref-av" aria-hidden="true">{{ (inv.username || inv.firstName).charAt(0).toUpperCase() }}</div>
                    @if (inv.username) {
                      <div i18n="@@referral.invitedBy"><b>&#64;{{ inv.username }}</b> te invitó a Tripilove</div>
                    } @else {
                      <div i18n="@@referral.invitedByName"><b>{{ inv.firstName }}</b> te invitó a Tripilove</div>
                    }
                  </div>
                }
                <div class="form-group">
                  <label class="form-label" i18n="@@nav.nameLabel">Tu nombre</label>
                  <input class="form-input"
                         i18n-placeholder="@@nav.namePlaceholder" placeholder="Sofía García"
                         [value]="loginName()"
                         (input)="loginName.set($any($event.target).value)" />
                </div>
                <div class="form-group">
                  <label class="form-label" i18n="@@nav.emailLabel">Correo electrónico</label>
                  <input class="form-input" type="email"
                         i18n-placeholder="@@nav.emailPlaceholder" placeholder="tú@correo.com"
                         [value]="loginEmail()"
                         (input)="loginEmail.set($any($event.target).value)" />
                </div>
                <div class="form-group">
                  <label class="form-label" i18n="@@nav.passwordLabel">Contraseña</label>
                  <div style="position:relative">
                    <input class="form-input" style="padding-right:72px"
                           [type]="showPassword() ? 'text' : 'password'" placeholder="••••••••"
                           [value]="loginPassword()"
                           (input)="loginPassword.set($any($event.target).value)" />
                    <button type="button"
                            style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;font-size:11px;font-weight:600;color:var(--lav-d);cursor:pointer;padding:4px 2px;line-height:1"
                            (click)="showPassword.set(!showPassword())">
                      {{ showPassword() ? 'Ocultar' : 'Ver' }}
                    </button>
                  </div>
                  @if (loginPassword()) {
                    <div style="margin-top:7px">
                      <div style="display:flex;gap:3px;margin-bottom:4px">
                        @for (i of [0, 1, 2]; track i) {
                          <div style="flex:1;height:3px;border-radius:99px;transition:background .25s"
                               [style.background]="strengthBarActive(i) ? strengthColor() : 'oklch(92% 0.02 280)'"></div>
                        }
                      </div>
                      <span style="font-size:11px;font-weight:600;transition:color .25s"
                            [style.color]="strengthColor()">{{ strengthLabel() }}</span>
                    </div>
                  }
                </div>
                <div class="form-group" style="margin-bottom:0">
                  <label class="form-label" i18n="@@nav.confirmPasswordLabel">Confirmar contraseña</label>
                  <div style="position:relative">
                    <input class="form-input" style="padding-right:72px"
                           [type]="showConfirmPassword() ? 'text' : 'password'" placeholder="••••••••"
                           [value]="loginConfirmPassword()"
                           (input)="loginConfirmPassword.set($any($event.target).value)"
                           [style.border-color]="loginConfirmPassword() && !passwordsMatch() ? 'oklch(55% 0.22 25)' : ''" />
                    <button type="button"
                            style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;font-size:11px;font-weight:600;color:var(--lav-d);cursor:pointer;padding:4px 2px;line-height:1"
                            (click)="showConfirmPassword.set(!showConfirmPassword())">
                      {{ showConfirmPassword() ? 'Ocultar' : 'Ver' }}
                    </button>
                  </div>
                  @if (loginConfirmPassword() && !passwordsMatch()) {
                    <div style="font-size:11px;color:oklch(55% 0.22 25);margin-top:4px"
                         i18n="@@nav.confirmPasswordMismatch">Las contraseñas no coinciden</div>
                  }
                </div>
                <div class="form-group" style="margin-bottom:0;margin-top:2px">
                  <label style="display:flex;align-items:flex-start;gap:8px;font-size:12px;color:var(--t2);cursor:pointer;line-height:1.5">
                    <input type="checkbox" style="margin-top:2px;flex-shrink:0;cursor:pointer"
                           [checked]="acceptTerms()"
                           (change)="acceptTerms.set($any($event.target).checked)" />
                    <span i18n="@@nav.acceptTermsLabel">
                      Acepto los <a routerLink="/terms" target="_blank" (click)="openLegal($event, '/terms')">Términos de servicio</a> y la <a routerLink="/privacy" target="_blank" (click)="openLegal($event, '/privacy')">Política de privacidad</a>.
                    </span>
                  </label>
                </div>
              } @else {
                <div style="text-align:center;padding:8px 0 4px">
                  <div style="font-size:28px">📧</div>
                  <div style="font-size:13px;font-weight:600;color:var(--t1);margin-top:6px"
                       i18n="@@nav.otpSentTitle">Revisa tu correo</div>
                  <div style="font-size:12px;color:var(--t3);margin-top:3px">
                    <ng-container i18n="@@nav.otpSentTo">Código enviado a </ng-container>
                    <strong>{{ loginEmail() }}</strong>
                  </div>
                </div>
                <div class="form-group" style="margin-bottom:0">
                  <label class="form-label" i18n="@@nav.otpLabel">Código de verificación</label>
                  <input class="form-input"
                         type="text" inputmode="numeric" maxlength="6"
                         i18n-placeholder="@@nav.otpPlaceholder" placeholder="000000"
                         [value]="otpCode()"
                         (input)="onOtpInput($event)" />
                </div>
                <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:11px">
                  <span style="color:var(--lav-d);cursor:pointer" (click)="goBackFromOtp()"
                        i18n="@@nav.otpBack">← Cambiar email</span>
                  <!-- F88: a resend needs a fresh Turnstile token (single-use), so it waits for the code-step widget. -->
                  <button type="button" data-testid="otp-resend" (click)="resendOtp()"
                          [disabled]="otpLoading() || !captchaToken()"
                          [style.opacity]="(otpLoading() || !captchaToken()) ? '0.5' : '1'"
                          style="background:none;border:none;padding:0;font:inherit;color:var(--lav-d);cursor:pointer"
                          i18n="@@nav.otpResend">
                    {{ otpLoading() ? 'Enviando…' : 'Reenviar código' }}
                  </button>
                </div>
              }
            }
            @if (loginMode() === 'reset') {
              @if (resetStep() === 'request') {
                <div class="form-group" style="margin-bottom:0">
                  <label class="form-label" i18n="@@nav.emailLabel">Correo electrónico</label>
                  <input class="form-input" type="email"
                         i18n-placeholder="@@nav.emailPlaceholder" placeholder="tú@correo.com"
                         [value]="resetEmail()"
                         (input)="resetEmail.set($any($event.target).value)" />
                </div>
              } @else if (resetStep() === 'verify') {
                <div style="text-align:center;padding:8px 0 4px">
                  <div style="font-size:28px">📧</div>
                  <div style="font-size:12px;color:var(--t3);margin-top:6px">
                    <ng-container i18n="@@nav.resetSentMsg">Si el correo existe, te enviamos un código a </ng-container>
                    <strong>{{ resetEmail() }}</strong>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label" i18n="@@nav.resetOtpLabel">Código de verificación</label>
                  <input class="form-input" type="text" inputmode="numeric" maxlength="6"
                         i18n-placeholder="@@nav.otpPlaceholder" placeholder="000000"
                         [value]="resetOtp()"
                         (input)="onResetOtpInput($event)" />
                </div>
                <div class="form-group" style="margin-bottom:0">
                  <label class="form-label" i18n="@@nav.resetNewPasswordLabel">Nueva contraseña</label>
                  <div style="position:relative">
                    <input class="form-input" style="padding-right:72px"
                           [type]="showPassword() ? 'text' : 'password'" placeholder="••••••••"
                           [value]="loginPassword()"
                           (input)="loginPassword.set($any($event.target).value)" />
                    <button type="button"
                            style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:none;border:none;font-size:11px;font-weight:600;color:var(--lav-d);cursor:pointer;padding:4px 2px;line-height:1"
                            (click)="showPassword.set(!showPassword())">
                      {{ showPassword() ? 'Ocultar' : 'Ver' }}
                    </button>
                  </div>
                  @if (loginPassword()) {
                    <div style="margin-top:7px">
                      <div style="display:flex;gap:3px;margin-bottom:4px">
                        @for (i of [0, 1, 2]; track i) {
                          <div style="flex:1;height:3px;border-radius:99px;transition:background .25s"
                               [style.background]="strengthBarActive(i) ? strengthColor() : 'oklch(92% 0.02 280)'"></div>
                        }
                      </div>
                      <span style="font-size:11px;font-weight:600;transition:color .25s"
                            [style.color]="strengthColor()">{{ strengthLabel() }}</span>
                    </div>
                  }
                </div>
              } @else {
                <div style="text-align:center;padding:16px 0 8px">
                  <div style="font-size:40px">✅</div>
                  <div style="font-size:14px;font-weight:600;color:var(--t1);margin-top:8px"
                       i18n="@@nav.resetDoneTitle">¡Contraseña actualizada!</div>
                  <div style="font-size:12px;color:var(--t3);margin-top:4px"
                       i18n="@@nav.resetDoneMsg">Ya puedes iniciar sesión con tu nueva contraseña.</div>
                </div>
              }
            }
          </div>
          <div class="modal-foot" style="flex-direction:column;gap:8px">
            <div style="display:flex;justify-content:center;padding-bottom:4px">
              @if (loginMode() !== 'reset') {
                <div id="tb-turnstile"></div>
                @if (turnstileLoadFailed()) {
                  <p class="auth-turnstile-error" role="alert" style="margin:0;font-size:11px;color:oklch(50% 0.18 25);text-align:center;padding:4px 8px;background:oklch(97% 0.03 25);border-radius:8px" i18n="@@auth.turnstileLoadError">No pudimos cargar la verificación. Desactiva el bloqueador de anuncios o recarga la página.</p>
                }
              }
            </div>
            <div style="display:flex;gap:8px;width:100%">
              <button class="btn-pill btn-outline" (click)="cancel()" style="flex:1" i18n="@@nav.cancelBtn">Cancelar</button>
              @if (loginMode() === 'reset') {
                @if (resetStep() === 'request') {
                  <button class="btn-pill btn-primary" (click)="requestReset()"
                          [disabled]="resetLoading() || !resetEmail().trim()"
                          [style.opacity]="(resetLoading() || !resetEmail().trim()) ? '0.5' : '1'"
                          style="flex:2" i18n="@@nav.resetRequestBtn">
                    {{ resetLoading() ? 'Enviando…' : 'Enviar código →' }}
                  </button>
                } @else if (resetStep() === 'verify') {
                  <button class="btn-pill btn-primary" (click)="submitReset()"
                          [disabled]="resetLoading() || resetOtp().length < 6 || loginPassword().length < 6"
                          [style.opacity]="(resetLoading() || resetOtp().length < 6 || loginPassword().length < 6) ? '0.5' : '1'"
                          style="flex:2" i18n="@@nav.resetSubmit">
                    {{ resetLoading() ? 'Guardando…' : 'Cambiar contraseña →' }}
                  </button>
                } @else {
                  <button class="btn-pill btn-primary" (click)="backToLoginFromReset()"
                          style="flex:2" i18n="@@nav.resetBackToLogin">Iniciar sesión →</button>
                }
              } @else if (loginMode() === 'login') {
                <button class="btn-pill btn-primary" (click)="doAuth()"
                        [disabled]="!captchaToken() || loginLoading()"
                        [style.opacity]="(!captchaToken() || loginLoading()) ? '0.5' : '1'"
                        style="flex:2">
                  @if (loginLoading()) {
                    <span class="btn-spinner"></span> <ng-container i18n="@@nav.signInLoading">Iniciando…</ng-container>
                  } @else {
                    <ng-container i18n="@@nav.signInSubmit">Iniciar sesión →</ng-container>
                  }
                </button>
              } @else if (!otpStep()) {
                <button class="btn-pill btn-primary" (click)="sendOtp()"
                        [disabled]="otpLoading() || !captchaToken() || !loginName().trim() || !isEmailValid() || !loginPassword().trim() || !loginConfirmPassword().trim() || !passwordsMatch() || !acceptTerms()"
                        [style.opacity]="(otpLoading() || !captchaToken() || !loginName().trim() || !isEmailValid() || !loginPassword().trim() || !loginConfirmPassword().trim() || !passwordsMatch() || !acceptTerms()) ? '0.5' : '1'"
                        style="flex:2" i18n="@@nav.sendOtpBtn">
                  {{ otpLoading() ? 'Enviando…' : 'Enviar código →' }}
                </button>
              } @else {
                <button class="btn-pill btn-primary" (click)="doAuth()"
                        [disabled]="otpCode().length < 6 || registerLoading()"
                        [style.opacity]="otpCode().length >= 6 && !registerLoading() ? '1' : '0.5'"
                        style="flex:2" i18n="@@nav.registerSubmit">
                  {{ registerLoading() ? 'Verificando…' : 'Crear cuenta →' }}
                </button>
              }
            </div>
            @if (loginErrorCode() || loginError()) {
              <div style="font-size:11px;color:oklch(50% 0.18 25);text-align:center;padding:4px 8px;background:oklch(97% 0.03 25);border-radius:8px">
                @if (loginErrorCode() === 'CAPTCHA_UNAVAILABLE') {
                  ⚠ <ng-container i18n="@@auth.captchaUnavailable">No pudimos verificar la seguridad. Inténtalo en unos minutos.</ng-container>
                } @else if (loginErrorCode() === 'CAPTCHA_FAILED' || loginErrorCode() === 'CAPTCHA_REQUIRED') {
                  ⚠ <ng-container i18n="@@auth.captchaFailed">La verificación de seguridad falló. Inténtalo de nuevo.</ng-container>
                } @else {
                @switch (authErrorContext()) {
                  @case ('login') {
                    @if (loginErrorCode() === 'USER_NOT_FOUND') {
                      ⚠ <ng-container i18n="@@nav.loginErrNotFound">No encontramos una cuenta con ese correo electrónico.</ng-container>
                    } @else if (loginErrorCode() === 'WRONG_PASSWORD') {
                      ⚠ <ng-container i18n="@@nav.loginErrWrongPassword">Contraseña incorrecta. Intenta de nuevo.</ng-container>
                    } @else {
                      ⚠ <ng-container i18n="@@nav.loginErrGeneric">Correo o contraseña incorrectos.</ng-container>
                    }
                  }
                  @case ('send-otp') {
                    @if (loginErrorCode() === 'RATE_LIMITED') {
                      ⚠ <ng-container i18n="@@nav.errRateLimited">Demasiados intentos. Espera unos minutos e inténtalo de nuevo.</ng-container>
                    } @else {
                      ⚠ <ng-container i18n="@@nav.sendOtpErr">No pudimos enviar el código. Es posible que ese correo ya tenga una cuenta.</ng-container>
                    }
                  }
                  @case ('register') {
                    @if (loginErrorCode() === 'RATE_LIMITED') {
                      ⚠ <ng-container i18n="@@nav.errRateLimited">Demasiados intentos. Espera unos minutos e inténtalo de nuevo.</ng-container>
                    } @else {
                      ⚠ <ng-container i18n="@@nav.registerOtpErr">Código incorrecto o vencido. Te enviamos uno nuevo, revisa tu correo.</ng-container>
                    }
                  }
                  @default {
                    ⚠ {{ loginError() }}
                  }
                }
                }
              </div>
            }
            @if (loginMode() === 'login' && failedLoginAttempts() >= 3) {
              <div style="text-align:center;padding-top:2px">
                <span style="cursor:pointer;font-size:12px;color:var(--lav-d);font-weight:600"
                      (click)="openReset()" i18n="@@nav.forgotPassword">¿Olvidaste tu contraseña?</span>
              </div>
            }
            @if (loginMode() === 'reset') {
              @if (resetStep() !== 'done') {
                <div class="auth-toggle">
                  <span style="cursor:pointer" (click)="backToLoginFromReset()" i18n="@@nav.resetBackLink">← Volver a iniciar sesión</span>
                </div>
              }
            } @else if (loginMode() === 'login') {
              <div class="auth-toggle">
                <span style="cursor:pointer" (click)="switchToRegister()" i18n="@@nav.authToggleLogin">¿Sin cuenta? <span>⭐ Regístrate gratis</span></span>
              </div>
            } @else {
              <div class="auth-toggle">
                <span style="cursor:pointer" (click)="switchToLogin()" i18n="@@nav.authToggleRegister">¿Ya tienes una? <span>Inicia sesión</span></span>
              </div>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class AuthModalComponent {
  readonly auth      = inject(AuthService);
  readonly authModal = inject(AuthModalService);
  private readonly trip       = inject(TripService);
  private readonly karma      = inject(KarmaService);
  private readonly savedPlans = inject(SavedPlansService);
  private readonly favorites  = inject(FavoritesService);
  private readonly companionSuggest = inject(CompanionSuggestionService);
  protected readonly firstPlan  = inject(FirstPlanService);
  private readonly api        = inject(ApiService);
  private readonly referral   = inject(ReferralService);
  /** F81: who invited this visitor (looked up once, when the register form first opens with a pending code). */
  readonly inviter = signal<Inviter | null>(null);
  private inviterRequested = false;

  // auth form signals
  loginMode     = signal<'login' | 'register' | 'reset'>('login');
  loginName     = signal('');
  loginEmail    = signal('');
  loginPassword        = signal('');
  loginConfirmPassword = signal('');
  loginError           = signal('');
  loginErrorCode       = signal<string>('');
  authErrorContext     = signal<'login' | 'send-otp' | 'register' | ''>('');
  showPassword        = signal(false);
  showConfirmPassword = signal(false);

  // register-success overlay
  registerSuccessOpen = signal(false);
  registerSuccessName = signal('');

  // captcha / otp
  captchaToken = signal('');
  /** The Turnstile script failed to load (ad blocker, network): shown inline; reopening the modal retries. */
  readonly turnstileLoadFailed = signal(false);
  acceptTerms  = signal(false);
  otpStep        = signal(false);
  otpCode        = signal('');
  otpLoading     = signal(false);
  registerLoading = signal(false);
  loginLoading    = signal(false);

  // password recovery
  failedLoginAttempts = signal(0);
  resetStep    = signal<'request' | 'verify' | 'done'>('request');
  resetEmail   = signal('');
  resetOtp     = signal('');
  resetLoading = signal(false);

  private readonly turnstileWidgetId = signal<string | null>(null);
  private initAttempts = 0;
  private readonly host = inject(ElementRef);

  readonly isEmailValid   = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.loginEmail().trim()));
  readonly passwordsMatch = computed(() =>
    !this.loginConfirmPassword() || this.loginPassword() === this.loginConfirmPassword()
  );

  readonly passwordStrength = computed(() => computePasswordStrength(this.loginPassword()));

  readonly strengthColor = computed(() => passwordStrengthColor(this.passwordStrength()));

  strengthBarActive(index: number): boolean {
    return isPasswordStrengthBarActive(this.passwordStrength(), index);
  }

  strengthLabel(): string {
    switch (this.passwordStrength()) {
      case 'vulnerable': return 'Vulnerable';
      case 'light':      return 'Moderada';
      case 'strong':     return 'Fuerte';
      default:           return '';
    }
  }

  constructor() {
    effect(() => {
      if (this.authModal.isOpen() && this.loginMode() === 'register') untracked(() => this.loadInviter());
    });
    effect(() => {
      if (this.authModal.isOpen()) {
        if (this.authModal.mode() === 'register') untracked(() => this.switchToRegister());
        this.initAttempts = 0;
        // Render after the script loads; renderTurnstile() no-ops if the modal closed meanwhile or a widget already exists.
        this.turnstileLoadFailed.set(false);
        loadTurnstileScript().then(() => setTimeout(() => this.renderTurnstile(), 0), () => this.turnstileLoadFailed.set(true));
      } else {
        this.destroyTurnstile();
        this.otpStep.set(false);
        this.otpCode.set('');
        this.loginPassword.set('');
        this.loginConfirmPassword.set('');
        this.acceptTerms.set(false);
        this.showPassword.set(false);
        this.showConfirmPassword.set(false);
        this.registerLoading.set(false);
        this.loginLoading.set(false);
        this.loginError.set('');
        this.loginErrorCode.set('');
        this.authErrorContext.set('');
        this.failedLoginAttempts.set(0);
        this.loginMode.set('login');
        this.resetStep.set('request');
        this.resetOtp.set('');
      }
    }, { allowSignalWrites: true });
  }

  private renderTurnstile(): void {
    // Own host only: a destroyed instance's pending retry must not render into another instance's modal.
    const container = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('#tb-turnstile');
    const ts = (window as any).turnstile;
    if (!container) return;
    if (!ts) {
      if (this.initAttempts < 15) {
        this.initAttempts++;
        setTimeout(() => this.renderTurnstile(), 200);
      }
      return;
    }
    if (this.turnstileWidgetId() !== null) return;
    const id: string = ts.render(container, {
      sitekey: environment.turnstileSiteKey,
      callback: (token: string) => this.captchaToken.set(token),
      'error-callback': () => this.captchaToken.set(''),
      'expired-callback': () => this.captchaToken.set(''),
      theme: 'light',
    });
    this.turnstileWidgetId.set(id);
  }

  private destroyTurnstile(): void {
    const id = this.turnstileWidgetId();
    const ts = (window as any).turnstile;
    if (id !== null && ts) ts.remove(id);
    this.turnstileWidgetId.set(null);
    this.captchaToken.set('');
  }

  // ts.reset(id) doesn't reliably re-arm a widget that just errored/expired — a known
  // Cloudflare Turnstile limitation. A full destroy + fresh render always produces an
  // interactive widget, instead of sometimes leaving a stuck/blank one whose callback can
  // never fire again — which is what silently kept "Enviar código →" disabled forever after
  // a failed login → switch-to-register (2026-09-08 feedback #2). destroyTurnstile() already
  // clears captchaToken(), and renderTurnstile()'s own initAttempts-guarded polling handles
  // the case where window.turnstile isn't ready yet.
  private resetTurnstile(): void {
    this.destroyTurnstile();
    setTimeout(() => this.renderTurnstile(), 0);
  }

  /** Turnstile tokens are single-use (F88): hand the current one to a request and re-arm the widget at once. */
  private takeCaptchaToken(): string {
    const token = this.captchaToken();
    this.resetTurnstile();
    return token;
  }

  private loadInviter(): void {
    const pending = this.referral.pending();
    if (this.inviterRequested || !pending) return;
    this.inviterRequested = true;
    // 404 (unknown code) or any error: no line, sign-up unchanged.
    this.api.getInviter(pending.code).subscribe({ next: i => this.inviter.set(i), error: () => {} });
  }

  switchToRegister(): void {
    this.loginMode.set('register');
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.otpStep.set(false);
    this.otpCode.set('');
    this.loginConfirmPassword.set('');
    this.acceptTerms.set(false);
    this.showPassword.set(false);
    this.showConfirmPassword.set(false);
    this.failedLoginAttempts.set(0);
  }

  switchToLogin(): void {
    this.loginMode.set('login');
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.otpStep.set(false);
    this.otpCode.set('');
    this.loginConfirmPassword.set('');
    this.showPassword.set(false);
    this.showConfirmPassword.set(false);
    this.failedLoginAttempts.set(0);
  }

  goBackFromOtp(): void {
    this.otpStep.set(false);
    this.otpCode.set('');
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    setTimeout(() => this.renderTurnstile(), 0);
  }

  openReset(): void {
    this.loginMode.set('reset');
    this.resetStep.set('request');
    this.resetEmail.set(this.loginEmail());
    this.resetOtp.set('');
    this.loginPassword.set('');
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.destroyTurnstile();
  }

  requestReset(): void {
    const email = this.resetEmail().trim();
    if (!email) { this.loginError.set('Ingresa tu correo electrónico.'); return; }
    this.resetLoading.set(true);
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.auth.requestPasswordReset(email).subscribe({
      next: () => { this.resetLoading.set(false); this.resetStep.set('verify'); },
      error: (err: unknown) => {
        this.resetLoading.set(false);
        this.loginErrorCode.set((err as any)?.code ?? 'UNKNOWN');
        this.authErrorContext.set('send-otp');
      },
    });
  }

  submitReset(): void {
    if (this.resetOtp().length < 6) { this.loginError.set('Ingresa el código de 6 dígitos.'); return; }
    if (this.loginPassword().length < 6) { this.loginError.set('La contraseña debe tener al menos 6 caracteres.'); return; }
    this.resetLoading.set(true);
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.auth.resetPassword(this.resetEmail().trim(), this.resetOtp(), this.loginPassword()).subscribe({
      next: () => { this.resetLoading.set(false); this.resetStep.set('done'); },
      error: (err: unknown) => {
        this.resetLoading.set(false);
        this.resetOtp.set('');
        this.loginErrorCode.set((err as any)?.code ?? 'UNKNOWN');
        this.authErrorContext.set('register');
      },
    });
  }

  backToLoginFromReset(): void {
    this.loginMode.set('login');
    this.loginEmail.set(this.resetEmail().trim());
    this.loginPassword.set('');
    this.resetOtp.set('');
    this.failedLoginAttempts.set(0);
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    setTimeout(() => this.renderTurnstile(), 0);
  }

  onResetOtpInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    // Same Angular controlled-input gotcha as onOtpInput above — see its comment.
    input.value = digits;
    this.resetOtp.set(digits);
  }

  sendOtp(): void {
    if (!this.captchaToken()) {
      this.loginError.set('Por favor completa la verificación de seguridad');
      return;
    }
    this.otpLoading.set(true);
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.auth.requestOtp(this.loginEmail(), this.takeCaptchaToken()).subscribe({
      next: () => {
        this.otpStep.set(true);
        this.otpLoading.set(false);
      },
      error: (err: unknown) => {
        this.loginErrorCode.set((err as any)?.code ?? 'UNKNOWN');
        this.authErrorContext.set('send-otp');
        this.otpLoading.set(false);
      },
    });
  }

  resendOtp(): void {
    if (!this.captchaToken() || this.otpLoading()) return;
    this.otpLoading.set(true);
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    this.auth.requestOtp(this.loginEmail(), this.takeCaptchaToken()).subscribe({
      next: () => {
        this.otpLoading.set(false);
      },
      error: (err: unknown) => {
        this.loginErrorCode.set((err as any)?.code ?? 'UNKNOWN');
        this.authErrorContext.set('send-otp');
        this.otpLoading.set(false);
      },
    });
  }

  onOtpInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 6);
    // Angular's [value] binding only re-applies the DOM property when the *bound* value differs
    // from the previous render. Typing a rejected character into an otherwise-empty field leaves
    // the filtered result unchanged ('' -> ''), so Angular skips the DOM update and the character
    // stays visibly stuck in the input even though the model is already clean. Writing back to
    // the live element directly closes that gap.
    input.value = digits;
    this.otpCode.set(digits);
    if (digits.length === 6) {
      this.doAuth();
    }
  }

  /** ✕ / Cancelar: a visitor who gives up on signing in drops the F79 sign-up intent, so a later login elsewhere never acts on it. */
  /** Web: the link's own new tab. The app has no tabs, so the page would replace the form: open the site in the browser. */
  openLegal(event: MouseEvent, path: string): void {
    event.stopPropagation(); // the link sits inside the checkbox's label
    if (!Capacitor.isNativePlatform()) return;
    event.preventDefault();
    window.open(publicOrigin() + path, '_blank', 'noopener,noreferrer');
  }

  cancel(): void {
    this.authModal.close();
    this.firstPlan.takeSignupIntent();
  }

  dismissRegisterSuccess(): void {
    this.registerSuccessOpen.set(false);
    this.firstPlan.afterLogin(); // F79: carry the sign-up intent / open the free first run
  }

  doAuth(): void {
    this.loginError.set('');
    this.loginErrorCode.set('');
    this.authErrorContext.set('');
    if (!this.otpStep() && !this.captchaToken()) {
      this.loginError.set('Por favor completa la verificación de seguridad');
      return;
    }
    if (this.loginMode() === 'login') {
      this.loginLoading.set(true);
      this.auth.login(this.loginEmail(), this.loginPassword(), this.takeCaptchaToken()).subscribe({
        next: res => {
          this.loginLoading.set(false);
          this.failedLoginAttempts.set(0);
          this.trip.loadForUserPreservingAnonymous(res.user.email);
          this.karma.loadForUser(res.user.email);
          // Explicit login always refreshes saved plans, even if this account was
          // already loaded once this session — a silent session expiry can leave
          // the load-once guard set from a stale session, and the user may be
          // signing back into the same account.
          this.savedPlans.loadForUser(res.user.email, true);
          this.favorites.loadFavorites();
          this.companionSuggest.refreshBoostStatus();
          this.loginEmail.set('');
          this.loginPassword.set('');
          this.loginConfirmPassword.set('');
          this.authModal.executePostLogin();
          this.firstPlan.afterLogin();
        },
        error: (err: unknown) => {
          this.loginLoading.set(false);
          this.failedLoginAttempts.update(n => n + 1);
          this.loginErrorCode.set((err as any)?.code ?? 'UNKNOWN');
          this.authErrorContext.set('login');
        },
      });
    } else {
      this.registerLoading.set(true);
      this.auth.register(this.loginName(), this.loginEmail(), this.loginPassword(), this.otpCode()).subscribe({
        next: res => {
          this.registerLoading.set(false);
          this.trip.loadForUserPreservingAnonymous(res.user.email);
          this.karma.loadForUser(res.user.email);
          // Explicit login/register always refreshes saved plans — see the
          // login success handler above for why the load-once guard can't be
          // trusted here.
          this.savedPlans.loadForUser(res.user.email, true);
          this.favorites.loadFavorites();
          this.companionSuggest.refreshBoostStatus();
          this.registerSuccessName.set(res.user.name);
          this.loginName.set('');
          this.loginEmail.set('');
          this.loginPassword.set('');
          this.loginConfirmPassword.set('');
          this.otpCode.set('');
          this.otpStep.set(false);
          this.authModal.executePostLogin();
          // F90: a returning user sees only <tb-welcome-back-modal> (AuthService.returningUserWelcome).
          if (res.returningUser) this.firstPlan.afterLogin();
          else this.registerSuccessOpen.set(true);
        },
        error: (err: unknown) => {
          this.registerLoading.set(false);
          this.loginErrorCode.set((err as any)?.code ?? 'UNKNOWN');
          this.authErrorContext.set('register');
        },
      });
    }
  }
}
