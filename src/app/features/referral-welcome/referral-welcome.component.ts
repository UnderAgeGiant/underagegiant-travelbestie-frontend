import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, inject, input, signal } from '@angular/core';
import { ApiService } from '../../core/api/api.service';
import { ReferralService } from '../../core/referral/referral.service';
import { AuthModalService } from '../../core/auth/auth-modal.service';
import { PLANE_ICON_PATH } from '../about/about-paths';

const STREAMER_COLORS = ['var(--lav-d)', 'var(--peach-d)', 'var(--mint-d)', 'var(--butter)', 'var(--lav)'];

// Exported for the spec: the reduced-motion block must only hide the confetti, never stop the
// countdown bar (its animationend is what closes the popup). The pause rule is :hover or a
// keyboard-focused button, never :focus-within, because the dialog itself takes focus on open.
export const RW_STYLES = `
  .rw-backdrop { z-index: 450; }
  .rw-streamers { position: fixed; inset: 0; pointer-events: none; z-index: 0; overflow: hidden; }
  .rw-streamer { position: absolute; top: -20px; width: 8px; height: 22px; border-radius: 3px;
    animation: rw-fall 2.4s cubic-bezier(.2,.6,.4,1) both; }
  @keyframes rw-fall { to { transform: translateY(110vh) rotate(var(--rw-rot)); opacity: 0; } }
  .modal.rw-card { position: relative; z-index: 1; max-width: 440px; background: var(--brand-wash); outline: none; }
  .rw { position: relative; padding: 20px 26px 0; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
  .rw-path { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .rw-plane { position: absolute; left: 93.6%; top: 25.3%; width: 26px; height: 26px; fill: var(--brand-orange); pointer-events: none;
    transform: translate(-50%, -50%) rotate(-21deg); filter: drop-shadow(0 2px 3px oklch(55% .16 50/.25)); }
  .rw-x { position: absolute; top: 12px; right: 12px; z-index: 2; width: 32px; height: 32px; border-radius: 50%;
    color: var(--t3); font-size: 14px; background: oklch(100% 0 0/.6); }
  .rw-x:hover { color: var(--t1); }
  .rw-brand { position: relative; display: flex; align-items: center; gap: 10px; }
  .rw-word { font-family: 'Cormorant Garamond', serif; font-size: 34px; font-weight: 500; line-height: 1;
    background: linear-gradient(90deg, var(--brand-violet), var(--brand-orange));
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
  .rw-halo { position: relative; width: 176px; height: 176px; border-radius: 50%; padding: 10px;
    background: oklch(100% 0 0/.55); box-shadow: 0 10px 30px oklch(55% .16 290/.15); }
  .rw-halo div { width: 100%; height: 100%; border-radius: 50%; background: var(--brand-disc); display: grid; place-items: center; overflow: hidden; }
  .rw-halo img { width: 118%; height: 118%; object-fit: contain; }
  .rw-title { position: relative; margin: 2px 0 0; font-family: 'Cormorant Garamond', serif; font-size: 24px; font-weight: 500; line-height: 1.2; color: var(--t1); }
  .rw-title b { color: var(--lav-d); font-weight: 600; }
  .rw-title em { display: block; color: var(--peach-d); font-style: italic; }
  .rw .btn-pill { position: relative; margin: 4px 0 20px; }
  .rw-timer { position: relative; align-self: stretch; margin: 0 -26px; height: 4px; background: oklch(100% 0 0/.7); }
  .rw-timer span { display: block; height: 100%; width: 100%; background: linear-gradient(90deg, var(--brand-violet), var(--brand-orange));
    animation: rw-drain 3s linear forwards; }
  @keyframes rw-drain { from { width: 100%; } to { width: 0; } }
  .rw-card:hover .rw-timer span, .rw-card:has(button:focus-visible) .rw-timer span { animation-play-state: paused; }
  @media (max-width: 768px) { .rw { padding-bottom: env(safe-area-inset-bottom, 0px); } }
  @media (prefers-reduced-motion: reduce) { .rw-streamers { display: none; } }
`;

/** F85: welcome popup for a visitor who arrived on an invite link. Closes itself after a 3 s countdown. */
@Component({
  selector: 'tb-referral-welcome',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    <div class="modal-backdrop rw-backdrop" (click)="onBackdrop($event)">
      <div class="rw-streamers" aria-hidden="true">
        @for (s of streamers; track $index) {
          <span class="rw-streamer" [style.left.%]="s.left" [style.background]="s.color"
                [style.animation-delay.ms]="s.delay" [style.--rw-rot]="s.rot + 'deg'"></span>
        }
      </div>
      <div class="modal rw-card" role="dialog" aria-modal="true" aria-labelledby="rw-title" tabindex="-1">
        <div class="rw">
          <svg class="rw-path" viewBox="0 0 440 400" preserveAspectRatio="none" aria-hidden="true">
            <path d="M14 215 C 70 205, 140 150, 220 160 S 350 125, 404 104" fill="none" stroke="oklch(75% .08 290)"
                  stroke-width="2" stroke-dasharray="1 7" stroke-linecap="round" />
            <circle cx="14" cy="215" r="5" fill="var(--brand-orange)" />
          </svg>
          <svg class="rw-plane" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="planeIconPath" /></svg>
          <button class="rw-x" type="button" (click)="close()" aria-label="Cerrar" i18n-aria-label="@@referralWelcome.close">✕</button>
          <div class="rw-brand"><img src="/favicon.svg" alt="" width="40" height="40"><span class="rw-word">Tripilove</span></div>
          <div class="rw-halo"><div><img src="/snack-hearts-black-dog.png" alt=""></div></div>
          @if (handle(); as h) {
            <h2 id="rw-title" class="rw-title" i18n="@@referralWelcome.invitedBy"><b>{{ h }}</b> te invitó a unirte a Tripilove,<em>el planificador de viajes con IA</em></h2>
          } @else {
            <h2 id="rw-title" class="rw-title" i18n="@@referralWelcome.invited">Te invitaron a unirte a Tripilove,<em>el planificador de viajes con IA</em></h2>
          }
          <button class="btn-pill btn-primary" type="button" (click)="signUp()" i18n="@@referralWelcome.cta">Crear mi cuenta</button>
          <div class="rw-timer" aria-hidden="true"><span (animationend)="close()"></span></div>
        </div>
      </div>
    </div>
  `,
  styles: [RW_STYLES],
})
export class ReferralWelcomeComponent {
  readonly code = input.required<string>();

  private readonly api = inject(ApiService);
  private readonly referral = inject(ReferralService);
  private readonly authModal = inject(AuthModalService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly planeIconPath = PLANE_ICON_PATH;
  /** '@username', or the first name; null shows the generic title (still loading, unknown code or error). */
  protected readonly handle = signal<string | null>(null);
  protected readonly streamers = Array.from({ length: 28 }, (_, i) => ({
    left: Math.random() * 100, color: STREAMER_COLORS[i % STREAMER_COLORS.length],
    delay: Math.random() * 400, rot: 200 + Math.random() * 520,
  }));

  constructor() {
    afterNextRender(() => {
      this.host.nativeElement.querySelector<HTMLElement>('[role="dialog"]')?.focus();
      // Not awaited: the countdown runs from the first frame and never restarts.
      this.api.getInviter(this.code()).subscribe({
        next: i => this.handle.set(i.username ? '@' + i.username : i.firstName),
        error: () => {},
      });
    });
  }

  close(): void { this.referral.dismissWelcome(); }

  signUp(): void {
    this.referral.dismissWelcome();
    this.authModal.openRegister();
  }

  onBackdrop(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.close();
  }
}
