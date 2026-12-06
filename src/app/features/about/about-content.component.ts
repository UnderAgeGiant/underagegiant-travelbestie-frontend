import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { InViewDirective } from '../../shared/directives/in-view.directive';
import { belowFoldReady } from '../../core/utils/after-page-load.util';
import { ABOUT_TEAM, AboutTeamMember } from './about-team.data';
import { getInitials } from './about-initials.util';
import { FORWARD_PATH, PLANE_ICON_PATH, REVERSE_PATH } from './about-paths';

interface AboutConnector {
  path: string;
  offsetPath: string;
  color: string;
  endLeft: string;
}

const CONNECTORS: AboutConnector[] = [
  { path: FORWARD_PATH, offsetPath: `path('${FORWARD_PATH}')`, color: 'var(--lav-d)',   endLeft: 'calc(590px/640*100% - 11px)' },
  { path: REVERSE_PATH, offsetPath: `path('${REVERSE_PATH}')`, color: 'var(--peach-d)', endLeft: 'calc(60px/640*100% - 11px)' },
  { path: FORWARD_PATH, offsetPath: `path('${FORWARD_PATH}')`, color: 'var(--mint-d)',  endLeft: 'calc(590px/640*100% - 11px)' },
];

/**
 * The actual About Us content (hero + team "flight path" journey + closing CTA) — no
 * nav or profile overlay wrapper, so it can be reused both as the routed /about page's
 * body (AboutComponent) and as a landing-page section (ShellComponent, feedback #4).
 */
@Component({
  selector: 'app-about-content',
  imports: [InViewDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="about-hero">
      <div class="about-hero-eyebrow" i18n="@@about.hero.eyebrow">Sobre nosotros</div>
      <h1 class="about-hero-title" i18n="@@about.hero.title">Las <em>besties</em> detrás<br>del viaje</h1>
      <p class="about-hero-sub" i18n="@@about.hero.sub">Cuatro personas, una idea: planificar un viaje debería sentirse como una aventura, no como una planilla de cálculo.</p>
    </header>

    <section class="about-journey">
      <div class="about-journey-head">
        <div class="about-journey-label" i18n="@@about.journey.label">Nuestra historia, una parada a la vez</div>
        <p class="about-journey-sub" i18n="@@about.journey.sub">Sigue la ruta de vuelo — cada parada presenta a alguien que ayudó a construir Tripilove.</p>
      </div>

      @for (member of team; track member.id; let i = $index; let isOdd = $odd) {
        <div class="about-step" [class.reverse]="isOdd">
          <div class="about-step-media">
            <div class="about-step-photo-frame">
              @if (member.photo) {
                <!-- Below the first screen on the landing: wait for the hero image (or page load on /about); the frame's background shows until then. -->
                @if (pageLoaded()) {
                  <img [src]="member.photo" [alt]="member.name" class="about-step-photo" width="400" height="400" loading="lazy" decoding="async">
                }
              } @else {
                <div class="about-step-photo-placeholder" [attr.data-accent]="member.accent">{{ initials(member) }}</div>
              }
            </div>
            <div class="about-step-badge">{{ member.emoji }}</div>
          </div>
          <div class="about-step-body">
            <div class="about-step-role">{{ member.role }}</div>
            <div class="about-step-name">{{ member.name }}</div>
            <p class="about-step-text">{{ member.bio }}</p>
          </div>
        </div>

        @if (i < team.length - 1) {
          <div class="about-connector" tbInView>
            <svg class="about-path-bg" viewBox="0 0 640 120" preserveAspectRatio="none">
              <path pathLength="100" [attr.d]="connectors[i].path"></path>
            </svg>
            <svg class="about-plane" viewBox="0 0 24 24" [style.offset-path]="connectors[i].offsetPath" [style.color]="connectors[i].color">
              <path [attr.d]="planeIconPath" fill="currentColor"></path>
            </svg>
            <svg class="about-plane-end" viewBox="0 0 24 24" [style.left]="connectors[i].endLeft" [style.color]="connectors[i].color">
              <path [attr.d]="planeIconPath" fill="currentColor"></path>
            </svg>
          </div>
        }
      }
    </section>

    <section class="about-closing">
      <div class="about-closing-title" i18n="@@about.closing.title">¿Listo para planificar tu próximo viaje?</div>
      <p class="about-closing-sub" i18n="@@about.closing.sub">Únete a miles de besties que arman itinerarios juntos, un destino a la vez.</p>
      <button type="button" class="btn-pill btn-primary about-closing-cta" (click)="startPlanning.emit()" i18n="@@about.closing.cta">Comenzar a planificar ✈️</button>
    </section>

    <p class="about-credits" style="font-size:12px;color:var(--t2);text-align:center;margin:0 auto;padding:16px 16px 24px"
       i18n="@@about.credits.geonames">Ciudades: <a href="https://www.geonames.org" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0)</p>
  `,
})
export class AboutContentComponent {
  readonly startPlanning = output<void>();

  readonly team = ABOUT_TEAM;
  protected readonly pageLoaded = belowFoldReady();
  readonly connectors = CONNECTORS;
  readonly planeIconPath = PLANE_ICON_PATH;

  initials(member: AboutTeamMember): string {
    return getInitials(member.name);
  }
}
