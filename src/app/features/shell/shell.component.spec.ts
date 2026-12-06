import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { ShellComponent } from './shell.component';
import { TripService } from '../trip/trip.service';
import { HighlightTourService } from '../../shared/highlight-tour/highlight-tour.service';
import { AuthService } from '../../core/auth/auth.service';
import { By } from '@angular/platform-browser';
import { signal } from '@angular/core';
import { LandingFeedService } from '../landing/feed/landing-feed.service';
import { ReferralService } from '../../core/referral/referral.service';
import { AuthModalService } from '../../core/auth/auth-modal.service';

describe('ShellComponent', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  function setup(stopsLen: number, mode: 'landing' | 'editor' = stopsLen > 0 ? 'editor' : 'landing', beforeCreate?: () => void) {
    (window as any).matchMedia = (window as any).matchMedia ?? (() => ({
      matches: false, media: '', addEventListener: () => {}, removeEventListener: () => {},
    }));
    (global as any).IntersectionObserver = (global as any).IntersectionObserver ?? class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { mode }, queryParamMap: convertToParamMap({}), fragment: null } } },
      ],
    });
    beforeCreate?.();
    const fixture = TestBed.createComponent(ShellComponent);
    if (stopsLen > 0) {
      const trip = TestBed.inject(TripService);
      trip.restoreStops(
        Array.from({ length: stopsLen }, (_, i) => ({
          stopId: `stop-${i}`, cityId: 'paris', checkIn: '01/07/2026', checkOut: '05/07/2026', selectedAttractions: [],
        })),
        null,
        [],
      );
    }
    fixture.detectChanges();
    return fixture;
  }

  it('renders the landing scroll container when there are no stops', () => {
    const el = setup(0).nativeElement as HTMLElement;
    expect(el.querySelector('.landing-scroll')).toBeTruthy();
    expect(el.querySelector('.layout')).toBeFalsy();
  });

  it('scrollToFeed() scrolls the S6 feed section into view', () => {
    const fixture = setup(0);
    const host = fixture.nativeElement.querySelector('tb-landing-feed') as HTMLElement;
    expect(host).not.toBeNull();
    host.scrollIntoView = jest.fn();
    fixture.componentInstance.scrollToFeed();
    expect(host.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('places the feed after the full About section (S6)', () => {
    const fixture = setup(0);
    const scroll = fixture.nativeElement.querySelector('.landing-scroll') as HTMLElement;
    const last = scroll.lastElementChild as HTMLElement;
    expect(last.tagName.toLowerCase()).toBe('tb-landing-feed');
  });

  it('wraps the landing content in exactly one <main> landmark', () => {
    const el = setup(0).nativeElement as HTMLElement;
    expect(el.querySelectorAll('main').length).toBe(1);
    expect(el.querySelector('main')!.classList).toContain('landing-scroll');
  });

  it('does not render the scroll hint (dead control removed, feedback #1)', () => {
    const el = setup(0).nativeElement as HTMLElement;
    expect(el.querySelector('.scroll-hint')).toBeNull();
  });

  it('renders the app layout when stops exist', () => {
    const el = setup(2).nativeElement as HTMLElement;
    expect(el.querySelector('.layout')).toBeTruthy();
    expect(el.querySelector('.landing-scroll')).toBeFalsy();
  });

  it('renders the landing at / even when a trip is in progress (browser Back from /plan)', () => {
    const fixture = setup(2, 'landing');
    expect(fixture.nativeElement.querySelector('.landing-scroll')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.layout')).toBeNull();
  });

  it('leaves /plan for / (replaceUrl) when the editor has no stops', () => {
    const fixture = setup(0, 'editor', () => {
      jest.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    });
    const nav = jest.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    TestBed.inject(TripService).restoreStops([], null, []);
    fixture.detectChanges();
    expect(nav).toHaveBeenCalledWith('/', { replaceUrl: true });
  });

  it('a stop click on the landing opens the editor', () => {
    const fixture = setup(1, 'landing');
    const openEditor = jest.spyOn((fixture.componentInstance as any).facade, 'openEditor').mockImplementation(() => {});
    fixture.debugElement.query(By.css('app-stop-list')).triggerEventHandler('stopSelected');
    expect(openEditor).toHaveBeenCalled();
  });

  // Regression test — see docs/superpowers/plans/2026-08-16-highlights-module.md
  // ("Post-Implementation Changes" §6 follow-up). HighlightTourService.start() is called
  // directly from inside this component's own effect() (the landing_welcome trigger). Its
  // internal `_activeType()` guard read used to leak in as a dependency of THAT effect —
  // Angular attributes every signal read during an effect's synchronous execution to that
  // effect, regardless of which function performed the read. Dismissing the tour cleared
  // `_activeType`, which (having leaked in as a dependency) re-triggered this effect, which
  // called start() again — and since a dismissal never marks the tour "seen" locally (only
  // an explicit "¡Entendido!" does), the tour reopened immediately after being closed, with
  // no way to actually dismiss it. Fixed by wrapping HighlightTourService.start()'s body in
  // untracked().
  it('does not reopen the landing_welcome tour after it is dismissed via close()', () => {
    const fixture = setup(0);
    const http = TestBed.inject(HttpTestingController);
    const tour = TestBed.inject(HighlightTourService);

    http.expectOne(r => r.url.includes('/highlights/landing_welcome/status')).flush({ seen: false });
    fixture.detectChanges(); // flushes the effect's scheduled re-run after _activeType is set

    expect(tour.activeType()).toBe('landing_welcome');

    tour.close(); // same call the ✕ button/Escape make
    http.expectOne(r => r.url.includes('/highlights/landing_welcome/dismiss')).flush(null);
    fixture.detectChanges(); // would silently reopen the tour pre-fix

    expect(tour.activeType()).toBeNull();
  });


  // AiPlanningComponent's post-"Notificarme" hand-off ("Ok" button) → scroll the
  // landing page's S2 featured-plans section into view.
  it('scrollToFeatured scrolls the S2 featured section into view in landing mode', () => {
    const fixture = setup(0);
    const el = fixture.nativeElement.querySelector('tb-featured-slideshow') as HTMLElement;
    const scrollSpy = jest.fn();
    el.scrollIntoView = scrollSpy;

    fixture.componentInstance.scrollToFeatured();

    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('scrollToFeatured is a no-op in app mode (no landing scroll section to scroll)', () => {
    const fixture = setup(2);
    expect(() => fixture.componentInstance.scrollToFeatured()).not.toThrow();
  });

  // S5's closing CTA (About Us content appended to the landing scroll, feedback #4) should
  // scroll back to the top of the page — the routed /about page's own CTA still navigates
  // home via goHome(), untouched; only the landing-section wiring changes here.
  it('scrollToTop scrolls the S1 section into view in landing mode', () => {
    const fixture = setup(0);
    const el = fixture.nativeElement.querySelector('.s1-shell') as HTMLElement;
    const scrollSpy = jest.fn();
    el.scrollIntoView = scrollSpy;

    fixture.componentInstance.scrollToTop();

    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('scrollToTop is a no-op in app mode (no landing scroll section to scroll)', () => {
    const fixture = setup(2);
    expect(() => fixture.componentInstance.scrollToTop()).not.toThrow();
  });

  it('wires the S5 About Us closing CTA to scrollToTop, not showAddModal', () => {
    const fixture = setup(0);
    const component = fixture.componentInstance;
    const scrollSpy = jest.spyOn(component, 'scrollToTop').mockImplementation(() => {});

    const aboutContent = fixture.debugElement.query((de) => de.name === 'app-about-content');
    aboutContent.triggerEventHandler('startPlanning', undefined);

    expect(scrollSpy).toHaveBeenCalled();
    expect(component.showAddModal()).toBe(false);
  });


  // Feedback F1 (2026-09-20 user feedback, "after-infinite-feed") — the full About Us
  // section now renders BEFORE the footer, not after, so scrolling the homepage reaches
  // About before the footer instead of the footer being the last thing before it.
  it('renders the full About Us content before the footer (feedback F1)', () => {
    const el = setup(0).nativeElement as HTMLElement;
    const sections = el.querySelectorAll('.landing-scroll > *');
    // S1, S2, S5, S4 plus the S6 infinite feed host (<tb-landing-feed>) appended last.
    // (S3, tb-landing-about, was pulled out of the landing scroll 2026-09-22 — component kept, just unmounted.)
    expect(sections.length).toBe(5);
    expect(el.querySelector('.landing-about-full + tb-app-footer, .landing-about-full ~ tb-app-footer')).not.toBeNull();
    expect(el.querySelector('.landing-about-full app-about-content')).not.toBeNull();
  });

  it('scrolls to the S2 featured section when opened at /#featured (AI "Notificarme" hand-off)', async () => {
    (window as any).matchMedia = (window as any).matchMedia ?? (() => ({ matches: false, media: '', addEventListener: () => {}, removeEventListener: () => {} }));
    (global as any).IntersectionObserver = (global as any).IntersectionObserver ?? class { observe() {} unobserve() {} disconnect() {} };
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { data: {}, queryParamMap: convertToParamMap({}), fragment: 'featured' } } },
      ],
    });
    const fixture = TestBed.createComponent(ShellComponent);
    const spy = jest.spyOn(fixture.componentInstance, 'scrollToFeatured');
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));  // allow afterNextRender to run
    expect(spy).toHaveBeenCalled();
  }, 10000);

  // Task 10 — "Planificar mi viaje a <ciudad>" from a city guide page navigates here with ?addCity=<cityId>.
  describe('?addCity= planner pre-fill (from a city guide page)', () => {
    function setupWithQueryParam(addCity: string | null) {
      (window as any).matchMedia = (window as any).matchMedia ?? (() => ({
        matches: false, media: '', addEventListener: () => {}, removeEventListener: () => {},
      }));
      (global as any).IntersectionObserver = (global as any).IntersectionObserver ?? class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
      TestBed.configureTestingModule({
        imports: [ShellComponent],
        providers: [
          provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(addCity ? { addCity } : {}) } } },
        ],
      });
      const fixture = TestBed.createComponent(ShellComponent);
      fixture.detectChanges();
      return fixture;
    }

    it('opens the add-stop modal pre-filled when the id is a known city', () => {
      const component = setupWithQueryParam('madrid').componentInstance;
      expect(component.showAddModal()).toBe(true);
      expect(component.presetCityId()).toBe('madrid');
    });

    it('does nothing for an unknown city id', () => {
      const component = setupWithQueryParam('atlantis').componentInstance;
      expect(component.showAddModal()).toBe(false);
      expect(component.presetCityId()).toBeNull();
    });

    it('does nothing when the param is absent', () => {
      const component = setupWithQueryParam(null).componentInstance;
      expect(component.showAddModal()).toBe(false);
      expect(component.presetCityId()).toBeNull();
    });
  });

  describe('logged-in landing (Feature 70)', () => {
    const loggedIn = () => jest.spyOn(TestBed.inject(AuthService), 'isLoggedIn' as any).mockReturnValue(true);

    it('shows the ranking between the slideshow and the feed', () => {
      const el = setup(0, 'landing', loggedIn).nativeElement as HTMLElement;
      const tags = Array.from(el.querySelector('.landing-scroll')!.children).map(c => c.tagName.toLowerCase());
      const r = tags.indexOf('tb-landing-ranking');
      expect(r).toBeGreaterThan(tags.indexOf('tb-featured-slideshow'));
      expect(r).toBeLessThan(tags.indexOf('tb-landing-feed'));
    });

    it('hides About Us (S5) and the footer (S4)', () => {
      const el = setup(0, 'landing', loggedIn).nativeElement as HTMLElement;
      expect(el.querySelector('.landing-about-full')).toBeNull();
      expect(el.querySelector('tb-app-footer')).toBeNull();
    });
  });

  describe('feed divider (T3)', () => {
    const prep = (loggedIn: boolean, hasItems: boolean) => () => {
      jest.spyOn(TestBed.inject(AuthService), 'isLoggedIn' as any).mockReturnValue(loggedIn);
      Object.defineProperty(TestBed.inject(LandingFeedService), 'hasItems', { value: signal(hasItems) });
    };
    const divider = (loggedIn: boolean, hasItems: boolean) =>
      (setup(0, 'landing', prep(loggedIn, hasItems)).nativeElement as HTMLElement).querySelector('.feed-divider');

    it('shows the titled divider when logged in and the feed has items', () => {
      expect(divider(true, true)?.textContent).toContain('✈️ Inspírate con los viajes creados por nuestra comunidad');
    });
    it('hides it when the feed has no items', () => expect(divider(true, false)).toBeNull());
    it('hides it when logged out', () => expect(divider(false, true)).toBeNull());
  });

  it('logged out: no ranking; About Us and footer unchanged', () => {
    const el = setup(0).nativeElement as HTMLElement;
    expect(el.querySelector('tb-landing-ranking')).toBeNull();
    expect(el.querySelector('.landing-about-full app-about-content')).not.toBeNull();
    expect(el.querySelector('tb-app-footer')).not.toBeNull();
  });

  it('waits for the referral welcome before starting the landing tour', () => {
    let start!: jest.SpyInstance;
    const fixture = setup(0, 'landing', () => {
      TestBed.inject(ReferralService).captureFromUrl(new URL('https://x.test/?ref=ana7k2xq'));
      start = jest.spyOn(TestBed.inject(HighlightTourService), 'start').mockImplementation(() => {});
    });
    expect(start).not.toHaveBeenCalled();

    TestBed.inject(ReferralService).dismissWelcome();
    fixture.detectChanges();
    expect(start).toHaveBeenCalledWith('landing_welcome', expect.anything());
  });

  it('does not start the landing tour over the register modal opened by the welcome CTA', () => {
    let start!: jest.SpyInstance;
    const fixture = setup(0, 'landing', () => {
      TestBed.inject(ReferralService).captureFromUrl(new URL('https://x.test/?ref=ana7k2xq'));
      start = jest.spyOn(TestBed.inject(HighlightTourService), 'start').mockImplementation(() => {});
    });

    // Same order as ReferralWelcomeComponent.signUp().
    TestBed.inject(ReferralService).dismissWelcome();
    TestBed.inject(AuthModalService).openRegister();
    fixture.detectChanges();
    expect(start).not.toHaveBeenCalled();

    TestBed.inject(AuthModalService).close(); // visitor backs out without signing up
    fixture.detectChanges();
    expect(start).toHaveBeenCalledWith('landing_welcome', expect.anything());
  });
});

describe('ShellComponent — editor full plan (2026-10-25)', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  function setup(mobile: boolean) {
    (window as any).matchMedia = () => ({ matches: mobile, media: '', addEventListener: () => {}, removeEventListener: () => {} });
    (global as any).IntersectionObserver = (global as any).IntersectionObserver ?? class { observe() {} unobserve() {} disconnect() {} };
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { mode: 'editor' }, queryParamMap: convertToParamMap({}), fragment: null } } },
      ],
    });
    const fixture = TestBed.createComponent(ShellComponent);
    const trip = TestBed.inject(TripService);
    trip.restoreStops([
      { stopId: 's0', cityId: 'paris', checkIn: '01/07/2026', checkOut: '05/07/2026', selectedAttractions: [] },
      { stopId: 's1', cityId: 'tokyo', checkIn: '05/07/2026', checkOut: '08/07/2026', selectedAttractions: [] },
    ], null, []);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const panel = () => el.querySelector('.right-panel')!;
    return { fixture, trip, panel };
  }

  it('desktop: shows tb-trip-full-plan and not app-destination when no city is selected', () => {
    const { trip, panel } = setup(false);
    expect(trip.activeStop()).toBeNull();
    expect(panel().querySelector('tb-trip-full-plan')).not.toBeNull();
    expect(panel().querySelector('app-destination')).toBeNull();
    expect(panel().querySelector('.tfp-title')).toBeNull();
  });

  it('desktop: shows app-destination and not the full plan when a city is selected', () => {
    const { fixture, trip, panel } = setup(false);
    trip.setActive('s0');
    fixture.detectChanges();
    expect(panel().querySelector('app-destination')).not.toBeNull();
    expect(panel().querySelector('tb-trip-full-plan')).toBeNull();
  });

  it('mobile: shows the full plan with the title whether or not a city is selected', () => {
    const { fixture, trip, panel } = setup(true);
    expect(panel().querySelector('tb-trip-full-plan .tfp-title')).not.toBeNull();
    trip.setActive('s0');
    fixture.detectChanges();
    expect(panel().querySelector('tb-trip-full-plan .tfp-title')).not.toBeNull();
  });

  it('citySelect from the full plan selects that stop', () => {
    const { fixture, trip, panel } = setup(false);
    (panel().querySelectorAll('button.tfp-city-link')[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(trip.activeId()).toBe('s1');
  });

  it('no longer renders the "Selecciona una parada" empty state', () => {
    const { panel } = setup(false);
    expect(panel().querySelector('.empty-stop')).toBeNull();
  });
});
