import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { NavShellComponent } from '../nav/nav-shell.component';
import { loadTurnstileScript } from '../nav/shared/auth-modal.component';
import { environment } from '../../../environments/environment';
import { DataDeletionRequestBody, DataDeletionService } from './data-deletion.service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-data-deletion',
  imports: [NavShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="legal-page">
      <app-nav (logoClick)="goHome()" />

      <div class="legal-content">
        <div class="legal-eyebrow" i18n="@@dataDeletion.eyebrow">Legal</div>
        <h1 class="legal-title" i18n="@@dataDeletion.title">Eliminación de datos</h1>
        <p class="legal-updated" i18n="@@dataDeletion.updated">Última actualización: 9 de diciembre de 2026</p>

        <section class="legal-section">
          <h2 i18n="@@dataDeletion.s1.title">1. Qué eliminamos</h2>
          <p i18n="@@dataDeletion.s1.body">Si nos pides eliminar tu cuenta, borramos tu cuenta y tu perfil, tus viajes, tus comentarios, tus favoritos y tu historial de Token.</p>
        </section>

        <section class="legal-section">
          <h2 i18n="@@dataDeletion.s2.title">2. Qué conservamos</h2>
          <p i18n="@@dataDeletion.s2.body">Conservamos solo la información que debemos guardar por obligación legal (por ejemplo, registros de transacciones de pago).</p>
        </section>

        <section class="legal-section">
          <h2 i18n="@@dataDeletion.s3.title">3. Datos de Instagram</h2>
          <p i18n="@@dataDeletion.s3.body">Si comentaste en nuestras publicaciones de Instagram o recibiste un mensaje automático nuestro, guardamos tu comentario, tu nombre de usuario de Instagram y el mensaje que te enviamos. También puedes pedirnos que los eliminemos desde esta página.</p>
        </section>

        <section class="legal-section">
          <h2 i18n="@@dataDeletion.s4.title">4. Cómo funciona</h2>
          <p i18n="@@dataDeletion.s4.body">Te responderemos desde nuestro correo a la dirección de tu cuenta para confirmar la solicitud. Después de tu confirmación, eliminamos tus datos en un plazo máximo de 30 días.</p>
        </section>

        <section class="legal-section">
          <h2 i18n="@@dataDeletion.form.title">Solicitar la eliminación</h2>
          @if (sent()) {
            <p role="status" i18n="@@dataDeletion.form.success">Recibimos tu solicitud. Te responderemos en un máximo de 30 días.</p>
          } @else {
            <form class="dd-form" (submit)="onSubmit($event)" novalidate>
              <div class="form-group">
                <label class="form-label" for="dd-email" i18n="@@dataDeletion.form.email">Correo electrónico</label>
                <input id="dd-email" class="form-input" name="email" type="email" autocomplete="email" maxlength="254" required
                  [value]="email()" (input)="email.set(value($event))" />
              </div>
              <div class="form-group">
                <label class="form-label" for="dd-username" i18n="@@dataDeletion.form.username">Usuario de Tripilove (opcional)</label>
                <input id="dd-username" class="form-input" name="username" type="text" autocomplete="username" maxlength="30"
                  [value]="username()" (input)="username.set(value($event))" />
              </div>
              <div class="form-group">
                <label class="form-label" for="dd-instagram" i18n="@@dataDeletion.form.instagram">Usuario de Instagram (opcional)</label>
                <input id="dd-instagram" class="form-input" name="instagramUsername" type="text" maxlength="30"
                  [value]="instagramUsername()" (input)="instagramUsername.set(value($event))" />
              </div>
              <fieldset class="form-group dd-scope">
                <legend class="form-label" i18n="@@dataDeletion.form.scope">Qué quieres eliminar</legend>
                <label class="dd-radio">
                  <input type="radio" name="scope" value="account" [checked]="scope() === 'account'" (change)="scope.set('account')" />
                  <span i18n="@@dataDeletion.form.scopeAccount">Toda mi cuenta</span>
                </label>
                <label class="dd-radio">
                  <input type="radio" name="scope" value="instagram" [checked]="scope() === 'instagram'" (change)="scope.set('instagram')" />
                  <span i18n="@@dataDeletion.form.scopeInstagram">Solo mis datos de Instagram</span>
                </label>
              </fieldset>
              <div class="form-group">
                <label class="form-label" for="dd-comments" i18n="@@dataDeletion.form.comments">Comentarios (opcional)</label>
                <textarea id="dd-comments" class="form-textarea" name="comments" maxlength="1000"
                  [value]="comments()" (input)="comments.set(value($event))"></textarea>
              </div>
              <div id="dd-turnstile"></div>
              @if (turnstileLoadFailed()) {
                <p class="dd-error" role="alert" i18n="@@auth.turnstileLoadError">No pudimos cargar la verificación. Desactiva el bloqueador de anuncios o recarga la página.</p>
              }
              @if (error()) {
                <p class="dd-error" role="alert">{{ error() }}</p>
              }
              <button type="submit" class="btn-pill btn-primary dd-submit" [disabled]="!canSubmit()">
                @if (sending()) {
                  <ng-container i18n="@@dataDeletion.form.sending">Enviando…</ng-container>
                } @else {
                  <ng-container i18n="@@dataDeletion.form.submit">Enviar solicitud</ng-container>
                }
              </button>
            </form>
          }
        </section>
      </div>
    </div>
  `,
})
export class DataDeletionComponent {
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef);
  private readonly service = inject(DataDeletionService);

  readonly email = signal('');
  readonly username = signal('');
  readonly instagramUsername = signal('');
  readonly scope = signal<'account' | 'instagram'>('account');
  readonly comments = signal('');
  readonly captchaToken = signal('');
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly error = signal('');
  readonly turnstileLoadFailed = signal(false);
  private widgetId: string | null = null;
  private destroyed = false;

  readonly canSubmit = computed(() => EMAIL_RE.test(this.email().trim()) && !!this.captchaToken() && !this.sending());

  constructor() {
    afterNextRender(() => {
      loadTurnstileScript().then(() => this.renderTurnstile(), () => this.turnstileLoadFailed.set(true));
    });
    inject(DestroyRef).onDestroy(() => { this.destroyed = true; this.destroyTurnstile(); });
  }

  goHome(): void {
    this.router.navigate(['/']);
  }

  value(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    this.submit();
  }

  submit(): void {
    if (!this.canSubmit()) return;
    const body: DataDeletionRequestBody = { email: this.email().trim(), scope: this.scope(), turnstileToken: this.captchaToken() };
    const username = this.username().trim();
    const instagramUsername = this.instagramUsername().trim();
    const comments = this.comments().trim();
    if (username) body.username = username;
    if (instagramUsername) body.instagramUsername = instagramUsername;
    if (comments) body.comments = comments;

    this.sending.set(true);
    this.error.set('');
    this.service.submit(body).subscribe({
      next: () => {
        this.sending.set(false);
        this.sent.set(true);
        this.destroyTurnstile();
      },
      error: (err: HttpErrorResponse) => {
        this.sending.set(false);
        this.error.set(err.error?.error || $localize`:@@dataDeletion.form.error:No pudimos enviar tu solicitud. Inténtalo más tarde.`);
        // Turnstile tokens are single-use: re-arm the widget the same way AuthModalComponent.resetTurnstile does.
        this.destroyTurnstile();
        setTimeout(() => this.renderTurnstile(), 0);
      },
    });
  }

  private renderTurnstile(): void {
    const container = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('#dd-turnstile');
    const ts = (window as any).turnstile;
    // A pending re-arm must not render after the page is gone (the widget would leak and keep calling back).
    if (this.destroyed || !container || !ts || this.widgetId !== null) return;
    this.widgetId = ts.render(container, {
      sitekey: environment.turnstileSiteKey,
      callback: (token: string) => this.captchaToken.set(token),
      'error-callback': () => this.captchaToken.set(''),
      'expired-callback': () => this.captchaToken.set(''),
      theme: 'light',
    });
  }

  private destroyTurnstile(): void {
    const ts = (window as any).turnstile;
    if (this.widgetId !== null && ts) ts.remove(this.widgetId);
    this.widgetId = null;
    this.captchaToken.set('');
  }
}
