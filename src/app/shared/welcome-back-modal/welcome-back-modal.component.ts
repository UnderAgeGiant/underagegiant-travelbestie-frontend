import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';

/** F90: shown once after registering with the email of a deleted account (no welcome Token this time). */
@Component({
  selector: 'tb-welcome-back-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    @if (auth.returningUserWelcome()) {
      <div class="modal-backdrop wb-backdrop" (click)="onBackdrop($event)">
        <div class="modal wb" role="dialog" aria-modal="true" aria-labelledby="wb-title" aria-describedby="wb-body">
          <span class="wb-wave" aria-hidden="true">👋</span>
          <h2 id="wb-title" class="modal-title" i18n="@@welcomeBack.title">¡Bienvenido de vuelta!</h2>
          <p id="wb-body" i18n="@@welcomeBack.body">Qué bueno verte otra vez. Como ya tuviste una cuenta, esta vez no recibes los Token de bienvenida.</p>
          <button #start class="btn-pill btn-primary" type="button" (click)="close()" i18n="@@welcomeBack.start">Empezar</button>
        </div>
      </div>
    }
  `,
  styles: [`
    .wb-backdrop { z-index: 450; }
    .wb { max-width: 380px; padding: 28px 26px 24px; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }
    .wb-wave { font-size: 34px; line-height: 1; }
    .wb .modal-title { margin: 0; line-height: 1.15; }
    .wb p { margin: 0 0 8px; font-size: 14px; line-height: 1.6; color: var(--t2); }
    .wb .btn-pill:focus-visible { outline: 2px solid var(--lav-d); outline-offset: 2px; }
    @media (prefers-reduced-motion: reduce) { .wb-backdrop, .wb { animation: none; } }
  `],
})
export class WelcomeBackModalComponent {
  protected readonly auth = inject(AuthService);
  private readonly start = viewChild<ElementRef<HTMLButtonElement>>('start');

  constructor() {
    effect(() => this.start()?.nativeElement.focus());
  }

  close(): void {
    if (this.auth.returningUserWelcome()) this.auth.dismissReturningUserWelcome();
  }

  onBackdrop(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.close();
  }
}
