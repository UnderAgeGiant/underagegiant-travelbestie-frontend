import { Component, afterNextRender, effect, inject, signal, viewChild, ElementRef, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { WORLD_CITIES } from '../../data/cities.data';
import { TripService } from '../trip/trip.service';
import { NavShellComponent } from '../nav/nav-shell.component';
import { NavFacadeService } from '../nav/nav-facade.service';
import { AuthService } from '../../core/auth/auth.service';
import { SavedPlan } from '../../core/saved-plans/saved-plans.service';
import { WelcomeComponent } from '../welcome/welcome.component';
import { StopListComponent } from '../trip/stop-list/stop-list.component';
import { DestinationComponent } from '../destination/destination.component';
import { AddStopModalComponent } from '../trip/add-stop-modal/add-stop-modal.component';
import { MobileAttractionsModalComponent } from '../destination/mobile-attractions-modal/mobile-attractions-modal.component';
import { PersonalActivityModalHostComponent } from '../destination/personal-activity/personal-activity-modal-host.component';
import { FeaturedSlideshowComponent } from '../landing/featured-slideshow.component';
import { LandingFeedComponent } from '../landing/feed/landing-feed.component';
import { LandingFeedService } from '../landing/feed/landing-feed.service';
import { LandingRankingComponent } from '../landing/ranking/landing-ranking.component';
import { AppFooterComponent } from '../landing/app-footer.component';
import { AboutContentComponent } from '../about/about-content.component';
import { DayTimelineComponent } from '../planning/day-timeline/day-timeline.component';
import { CompanionMascotComponent } from '../../shared/companion-mascot/companion-mascot.component';
import { TravelDocsReminderComponent } from '../../shared/travel-docs-reminder/travel-docs-reminder.component';
import { AutoSaveService } from '../../core/saved-plans/auto-save.service';
import { AutosaveReminderBannerComponent } from '../../shared/autosave-reminder-banner/autosave-reminder-banner.component';
import { HighlightTourComponent } from '../../shared/highlight-tour/highlight-tour.component';
import { HighlightTourService } from '../../shared/highlight-tour/highlight-tour.service';
import { shouldShowProfileIntro } from '../../shared/highlight-tour/profile-intro.util';
import { isGiftSession } from '../../core/first-plan/first-plan-session';
import { TripFullPlanComponent } from '../../shared/trip-full-plan/trip-full-plan.component';
import { DeviceService } from '../../core/device/device.service';
import { ReferralService } from '../../core/referral/referral.service';
import { AuthModalService } from '../../core/auth/auth-modal.service';

@Component({
    selector: 'tb-shell',
    imports: [
        PersonalActivityModalHostComponent,
        NavShellComponent,
        WelcomeComponent,
        StopListComponent,
        DestinationComponent,
        AddStopModalComponent,
        MobileAttractionsModalComponent,
        FeaturedSlideshowComponent,
        LandingRankingComponent,
        LandingFeedComponent,
        AppFooterComponent,
        AboutContentComponent,
        DayTimelineComponent,
        CompanionMascotComponent,
        TravelDocsReminderComponent,
        AutosaveReminderBannerComponent,
        HighlightTourComponent,
        TripFullPlanComponent,
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <app-nav />

    @if (mode === 'landing') {
      <!-- ── LANDING MODE: scroll-snap container ── -->
      <main class="landing-scroll">

        <!-- S1: full app shell (left panel + welcome) -->
        <section class="landing-snap-child s1-shell" #topSection>
          <app-stop-list (addDestination)="showAddModal.set(true)" (openPreferences)="facade.openPreferences()" (stopSelected)="facade.openEditor()" />
          <div class="right-panel">
            <app-welcome (addDestination)="showAddModal.set(true)"
                         (openAiPlanning)="facade.openAiPlanning()"
                         (loadLastEditedPlan)="loadLastEditedPlan($event)"
                         (scrollToFeed)="scrollToFeed()" />
          </div>
        </section>

        <!-- S2: cinematic slideshow (hidden when no featured trips) -->
        <tb-featured-slideshow #featuredSection />

        <!-- Rankings (Feature 70): logged-in only, before the infinite feed (anything after it is unreachable). -->
        @if (auth.isLoggedIn()) {
          <tb-landing-ranking />
        } @else {
          <!-- S5: full About Us page (feedback #4 — scrolling the homepage to the end shows
               the complete About Us content, not just the S3 teaser). Rendered BEFORE S4 the
               footer as of feedback F1 (2026-09-20) — section labels stay S1/S2/S4/S5/S6 for
               history even though S5 now precedes S4 in scroll order; see frontend CLAUDE.md.
               Hidden for logged-in users as of Feature 70; see frontend CLAUDE.md. -->
          <section class="landing-snap-child landing-about-full">
            <app-about-content (startPlanning)="scrollToTop()" />
          </section>

          <!-- S4: footer (logged-out only as of Feature 70; Terms/Privacy links get a new home in a later feature) -->
          <tb-app-footer (createPlan)="showAddModal.set(true)"
                          (viewMyTrips)="facade.openMyTrips()"
                          (exploreFeatured)="scrollToFeatured()" />
        }

        <!-- S6: infinite feed of other users' shared plans (hidden until logged in and the first page returns ≥1 plan) -->
        @if (auth.isLoggedIn() && landingFeed.hasItems()) {
          <div class="feed-divider">
            <h2 i18n="@@landing.feedDivider">✈️ Inspírate con los viajes creados por nuestra comunidad</h2>
          </div>
        }
        <tb-landing-feed #feedSection (backToTop)="scrollToTop()" />

      </main>
    } @else {
      <!-- ── APP MODE: normal layout ── -->
      <div class="layout">
        <app-stop-list [allowDeselect]="true" (addDestination)="showAddModal.set(true)" (openPreferences)="facade.openPreferences()" />
        <tb-day-timeline [showPlanSlideshow]="true" />
        <div class="right-panel">
          @if (trip.activeStop()) {
            <app-destination />
          }
          <!-- Full plan: desktop iff no city is selected; mobile always, at the bottom, titled (2026-10-25) -->
          @if (device.isMobile() || !trip.activeStop()) {
            <tb-trip-full-plan [stops]="trip.stops()" [transits]="trip.transits()" [showTitle]="device.isMobile()"
                               (citySelect)="onFullPlanCity($event)" />
          }
        </div>
      </div>
    }

    @if (showAddModal()) {
      <app-add-stop-modal [presetCityId]="presetCityId()" (close)="showAddModal.set(false); presetCityId.set(null)" />
    }

    <app-mobile-attractions-modal />
    <tb-personal-activity-modal-host />

    <app-companion-mascot />

    <app-travel-docs-reminder />

    <app-highlight-tour />

    @if (autoSave.reminderVisible()) {
      <app-autosave-reminder-banner (dismiss)="autoSave.dismissReminder()" />
    }
  `
})
export class ShellComponent {
  readonly trip  = inject(TripService);
  readonly autoSave = inject(AutoSaveService);
  readonly facade = inject(NavFacadeService);
  /** '' → landing, 'plan' → editor (Feature 68). Defaults to landing for tests/hosts without route data. */
  readonly mode: 'landing' | 'editor' = inject(ActivatedRoute).snapshot.data?.['mode'] ?? 'landing';
  protected readonly auth = inject(AuthService);
  protected readonly landingFeed = inject(LandingFeedService);
  protected readonly device = inject(DeviceService);
  private readonly highlightTour = inject(HighlightTourService);
  private readonly referral = inject(ReferralService);
  private readonly authModal = inject(AuthModalService);
  showAddModal   = signal(false);
  /** City id to pre-fill the add-stop modal with, from `?addCity=` — see the constructor. */
  presetCityId   = signal<string | null>(null);
  // read: ElementRef is required here — #featuredSection sits on a component tag
  // (<tb-featured-slideshow>), so without it the template ref resolves to the
  // FeaturedSlideshowComponent instance instead of its host DOM element.
  private readonly featuredSection = viewChild('featuredSection', { read: ElementRef<HTMLElement> });
  private readonly feedSection = viewChild('feedSection', { read: ElementRef<HTMLElement> });
  // #topSection sits directly on a native <section>, so no `read:` override is needed —
  // viewChild() already resolves a template ref on a plain DOM element to its ElementRef.
  private readonly topSection = viewChild('topSection', { read: ElementRef<HTMLElement> });

  constructor() {
    // First-touch onboarding: show the landing_welcome tour to an anonymous
    // (not-yet-logged-in) visitor looking at the empty-state landing page (S1,
    // trip.stops().length === 0) — its two targets are the "Iniciar sesión" login
    // button (only rendered while logged out) and the "Crear con IA" button in
    // <app-welcome>. HighlightTourService.start() is itself idempotent/safe to call
    // repeatedly — the cookie/Redis seen-check makes every call after the first a no-op.
    //
    // auth.sessionMayExist() gates the OTHER direction: a returning visitor who is
    // still genuinely logged in reads isLoggedIn() === false for a brief window on
    // every page load, before the boot-time silent refresh (AuthService constructor,
    // queueMicrotask) restores the in-memory access token — sessionMayExist() is
    // exactly "token not restored yet, but a session marker says one probably exists"
    // for that window. Without this check, a real existing user would flash through
    // as "anonymous" and could get shown the "create an account" tour by mistake.
    // Once the refresh resolves, isLoggedIn()/sessionMayExist() both read the same
    // _token signal, so this effect re-evaluates automatically and the gate closes.
    //
    // shouldStillShow closes the narrower remaining race: login completing while the
    // /highlights/landing_welcome/status round trip (started by this call) is still
    // in flight — see HighlightTourService.start()'s doc comment.
    effect(() => {
      // F85: an invite link's welcome popup goes first, and its "Crear mi cuenta" opens the auth
      // modal: the tour waits for both to close (its blocker would cover the register form).
      if (!this.auth.isLoggedIn() && !this.auth.sessionMayExist() && this.mode === 'landing'
          && !this.referral.welcomeCode() && !this.authModal.isOpen()) {
        this.highlightTour.start('landing_welcome', { shouldStillShow: () => !this.auth.isLoggedIn() });
      }
    });

    // Logged-in users without a public username get a one-time nudge (seen is permanent).
    effect(() => {
      // F79: not in the session that had the gift (it would cover the fresh first plan), only a later one.
      const waitForGift = () => this.auth.firstPlanAvailable() || isGiftSession();
      if (shouldShowProfileIntro(this.auth.isLoggedIn(), this.auth.currentUser()?.username, waitForGift())) {
        this.highlightTour.start('public_profile_intro', {
          shouldStillShow: () => shouldShowProfileIntro(this.auth.isLoggedIn(), this.auth.currentUser()?.username, waitForGift()),
        });
      }
    });

    const route = inject(ActivatedRoute);
    const router = inject(Router);

    // Removing the last stop in the editor (or opening /plan with nothing to edit) goes back to the
    // landing. replaceUrl so Back doesn't return to an empty editor.
    effect(() => {
      if (this.mode === 'editor' && this.trip.stops().length === 0) void router.navigateByUrl('/', { replaceUrl: true });
    });

    // "Planificar mi viaje a <ciudad>" from a city guide page (/ciudad/:slug) navigates here with
    // ?addCity=<cityId> — open the add-stop modal pre-filled with that city, then strip the param
    // so a reload/back-nav doesn't reopen it.
    const addCity = route.snapshot.queryParamMap.get('addCity');
    if (addCity && WORLD_CITIES.some(c => c.id === addCity)) {
      this.presetCityId.set(addCity);
      this.showAddModal.set(true);
      void router.navigate([], { queryParams: { addCity: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }

    // /ai-planning's "Ok" after "Notificarme" sends the user to /#featured to browse featured plans while they wait.
    // ponytail: scrolls once after first render; if featured trips arrive later the section may still be collapsed — add a retry when that bites.
    if (route.snapshot.fragment === 'featured') {
      afterNextRender(() => this.scrollToFeatured());
    }
  }

  /** A city name in the full plan selects that stop; on mobile the plan sits below, so scroll back up to the card. */
  onFullPlanCity(stopId: string): void {
    this.trip.setActive(stopId);
    if (this.device.isMobile()) {
      setTimeout(() => document.querySelector('.stop-item.active')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }

  /** S5's closing CTA (About Us content appended to the landing scroll, feedback #4) — scrolls
   *  back to S1 at the top of the page. The routed /about page's own CTA still calls goHome()
   *  instead, since there's no landing scroll to return to on that page. */
  scrollToTop(): void {
    this.topSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  scrollToFeatured(): void {
    this.featuredSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Welcome-page pill → S6 infinite feed. No-op in app mode (no landing scroll rendered). */
  scrollToFeed(): void {
    this.feedSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** "Último viaje que editaste" on the landing welcome screen (Task 7). */
  protected loadLastEditedPlan(plan: SavedPlan): void {
    this.facade.doLoadPlan(plan);
  }
}
