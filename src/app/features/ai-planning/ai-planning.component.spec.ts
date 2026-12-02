import { TestBed, fakeAsync, tick, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { ApiService } from '../../core/api/api.service';
import { SavedPlansService } from '../../core/saved-plans/saved-plans.service';
import { ToastService } from '../../core/ui/toast.service';
import { AiPlanningComponent, visibleHighlights, MAX_VISIBLE_HIGHLIGHTS, MAX_PREFERENCES_CHARS, MAX_PLAN_TITLE_CHARS } from './ai-planning.component';
import { AuthService } from '../../core/auth/auth.service';
import { backdropImages } from '../../core/game/runner-backdrop.util';
import { TripService } from '../trip/trip.service';
import { Trip } from '../../core/models/trip.model';
import { TripSuggestion, PlanTripResponse } from '../../core/models/ai.model';
import { attractionName } from '../../core/utils/attraction-name.util';
import { LocaleService } from '../../core/i18n/locale.service';

/** Successful AI calls refresh the header balance (GET /karma); flush it, then fail on anything else. */
function verifyHttp(http: HttpTestingController): void {
  http.match(r => r.url.endsWith('/karma')).forEach(r => r.flush({ karma: 0 }));
  http.verify();
}


// AiPlanningComponent renders <app-nav>, whose DeviceService reads window.matchMedia.
(window as any).matchMedia = (window as any).matchMedia ?? (() => ({
  matches: false, media: '', addEventListener: () => {}, removeEventListener: () => {},
}));

const OPTION: TripSuggestion = { id: 1, title: 'Opción A', summary: 'Resumen', highlights: ['h1'] };

const TRIP: Trip = {
  title: 'Viaje de prueba',
  stops: [{
    stopId: 's1', cityId: 'paris', checkIn: '01/06/2026', checkOut: '05/06/2026',
    selectedAttractions: [],
  }],
  transits: [],
};

describe('AiPlanningComponent — auto-opened plan presentation', () => {
  let component: AiPlanningComponent;
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    // Create the component (and its injected SavedPlansService) BEFORE logging in —
    // SavedPlansService's constructor fires a real GET /trips if a user is already
    // logged in at construction time, which would otherwise leave an unexpected
    // request outstanding for http.verify() to trip over.
    component = TestBed.createComponent(AiPlanningComponent).componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
  });

  afterEach(() => verifyHttp(http));

  describe('plan ready (F3)', () => {
    afterEach(() => jest.useRealTimers());

    it('does not auto-open the slideshow after the celebration, and the pill bounces', () => {
      jest.useFakeTimers();
      (component as any).triggerPlanReadyCelebration();
      jest.advanceTimersByTime(5000);
      expect(component.planSlideshowOpen()).toBe(false);
      expect(component.presentationAttention()).toBe(true);
    });

    it('stops bouncing after the first open, and re-arms for the next plan', () => {
      jest.useFakeTimers();
      (component as any).triggerPlanReadyCelebration();
      jest.advanceTimersByTime(5000);
      component.openPresentation();
      expect(component.planSlideshowOpen()).toBe(true);
      expect(component.presentationAttention()).toBe(false);
      (component as any).triggerPlanReadyCelebration();
      jest.advanceTimersByTime(5000);
      expect(component.presentationAttention()).toBe(true);
    });
  });

  it('shows a 2.6s celebration, then bounces the presentation pill instead of auto-opening it', fakeAsync(() => {
    component.selectedOption.set(OPTION);
    expect(component.planSlideshowOpen()).toBe(false);
    expect(component.celebratingPlanReady()).toBe(false);

    component.executePlan();
    http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST').flush({ requestId: 'req-1' });
    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-1/status')).flush({ status: 'completed', result: TRIP });

    expect(component.step()).toBe('result');
    expect(component.celebratingPlanReady()).toBe(true);
    expect(component.planSlideshowOpen()).toBe(false);
    expect(component.currentAiPlanRequestId()).toBe('req-1');

    tick(2600);
    expect(component.celebratingPlanReady()).toBe(false);
    expect(component.planSlideshowOpen()).toBe(false);
    expect(component.presentationAttention()).toBe(true);
  }));

  it('hides the presentation pill when the generated plan has no slide items', () => {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    fixture.componentInstance.generatedTrip.set({ ...TRIP, stops: [], transits: [] } as any);
    fixture.componentInstance.step.set('result');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('tb-plan-presentation-pill')).toBeNull();
    http.match(() => true).forEach(r => r.flush(null)); // nav/notification polls fired by rendering
  });

  it('renders the presentation pill as its own banner above the result header', () => {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    fixture.componentInstance.generatedTrip.set({
      ...TRIP,
      stops: [{ ...TRIP.stops[0], selectedAttractions: [{ entryId: 'e1', attractionId: 'paris_0', date: '01/06/2026', startTime: '10:00' }] }],
    } as any);
    fixture.componentInstance.step.set('result');
    fixture.detectChanges();
    const pill: HTMLElement = fixture.nativeElement.querySelector('tb-plan-presentation-pill');
    expect(pill).not.toBeNull();
    expect(pill.closest('.ai-plan-result-header')).toBeNull();
    expect(pill.nextElementSibling?.classList).toContain('ai-plan-result-header');
    http.match(() => true).forEach(r => r.flush(null));
  });

  it('closing the presentation returns to the static result view without discarding the plan', fakeAsync(() => {
    component.selectedOption.set(OPTION);
    component.executePlan();
    http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST').flush({ requestId: 'req-2' });
    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-2/status')).flush({ status: 'completed', result: TRIP });
    tick(2600);

    component.openPresentation();
    component.planSlideshowOpen.set(false);

    expect(component.planSlideshowOpen()).toBe(false);
    expect(component.step()).toBe('result');
    expect(component.generatedTrip()).toEqual(TRIP);
  }));
});

describe('AiPlanningComponent — save() marks the plan as loaded', () => {
  let component: AiPlanningComponent;
  let auth: AuthService;
  let trip: TripService;
  let http: HttpTestingController;

  const TRIP: Trip = {
    title: 'Viaje de prueba',
    stops: [
      { stopId: 's1', cityId: 'paris', checkIn: '01/06/2026', checkOut: '05/06/2026', selectedAttractions: [] },
      { stopId: 's2', cityId: 'london', checkIn: '06/06/2026', checkOut: '10/06/2026', selectedAttractions: [] },
    ],
    transits: [],
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    trip = TestBed.inject(TripService);
    http = TestBed.inject(HttpTestingController);
    // Create the component (and its injected SavedPlansService) BEFORE logging in —
    // SavedPlansService's constructor fires a real GET /trips if a user is already
    // logged in at construction time, which would otherwise leave an unexpected
    // request outstanding for http.verify() to trip over.
    component = TestBed.createComponent(AiPlanningComponent).componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    component.generatedTrip.set(TRIP);
  });

  // A successful explicit save fires the fire-and-forget cost estimate (F74); answer it so verify() stays strict.
  afterEach(() => { http.match(r => r.url.endsWith('/estimate')).forEach(r => r.flush({})); verifyHttp(http); });

  it('leaves no city selected and records the server-assigned trip id after saving', () => {
    let saved = false;
    component.planSaved.subscribe(() => { saved = true; });

    component.save();

    const req = http.expectOne(r => r.url.endsWith('/trips') && r.method === 'POST');
    req.flush({ id: 'trip-42', ...TRIP });

    expect(trip.activeStop()).toBeNull(); // saved AI plan opens unselected → full plan (2026-10-25)
    expect(trip.loadedPlanId()).toBe('trip-42');
    expect(saved).toBe(true);
  });

  it('save passes costSettings with origin = the user homePlace (follows a profile update after construction)', () => {
    const home = { geonameId: 3869, name: 'Santiago', countryCode: 'CL', iata: 'SCL' };
    // Log in again with a homePlace AFTER the component was built, as a silent refresh would.
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, homePlace: home });
    const savedPlans = (component as any).savedPlans;
    const upsert = jest.spyOn(savedPlans, 'upsert').mockReturnValue(of('trip-42'));

    component.save();

    expect(upsert).toHaveBeenCalledWith(
      'ana@test.com', null, TRIP.title, TRIP.stops, TRIP.transits,
      expect.objectContaining({ costSettings: expect.objectContaining({ origin: home, adults: 1, children: 0, comfort: 'mid' }) }),
    );
  });

  it('keeps the adults/comfort the user picked when the user object is replaced with the same homePlace', () => {
    const home = { geonameId: 3869, name: 'Santiago', countryCode: 'CL', iata: 'SCL' };
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, homePlace: home });
    component.costSettings.set({ ...component.costSettings(), adults: 3, comfort: 'luxury' });

    // Silent refresh / re-login: a new user object, same home place.
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, homePlace: { ...home } });

    expect(component.costSettings()).toEqual(expect.objectContaining({ origin: home, adults: 3, comfort: 'luxury' }));
  });

  it('deletes the backing ai_plan_requests row after a successful save when currentAiPlanRequestId is set', () => {
    component.currentAiPlanRequestId.set('req-99');

    component.save();

    const tripReq = http.expectOne(r => r.url.endsWith('/trips') && r.method === 'POST');
    tripReq.flush({ id: 'trip-42', ...TRIP });

    const delReq = http.expectOne(r => r.url.includes('/ai/plan/req-99') && r.method === 'DELETE');
    delReq.flush(null);

    expect(component.currentAiPlanRequestId()).toBeNull();
  });

  it('does not call DELETE when currentAiPlanRequestId is null', () => {
    expect(component.currentAiPlanRequestId()).toBeNull();

    component.save();

    const tripReq = http.expectOne(r => r.url.endsWith('/trips') && r.method === 'POST');
    tripReq.flush({ id: 'trip-42', ...TRIP });

    http.match(r => r.url.endsWith('/estimate')).forEach(r => r.flush({}));
    verifyHttp(http);   // fails if any unexpected (e.g. DELETE) request was made
  });

  it('sets saving to true while the request is in flight, guarding against a double-click', () => {
    expect(component.saving()).toBe(false);

    component.save();
    expect(component.saving()).toBe(true);

    // A second click while saving must not fire a second POST /trips.
    component.save();

    const tripReq = http.expectOne(r => r.url.endsWith('/trips') && r.method === 'POST');
    tripReq.flush({ id: 'trip-42', ...TRIP });
  });

  it('resets saving to false when the save request errors, so the button re-enables', () => {
    component.save();
    expect(component.saving()).toBe(true);

    const tripReq = http.expectOne(r => r.url.endsWith('/trips') && r.method === 'POST');
    tripReq.flush({ error: 'Insufficient karma: need 1, have 0' }, { status: 402, statusText: 'Payment Required' });

    expect(component.saving()).toBe(false);
  });
});

describe('AiPlanningComponent — 7s taking-long dog', () => {
  let component: AiPlanningComponent;
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    // Create the component (and its injected SavedPlansService) BEFORE logging in —
    // SavedPlansService's constructor fires a real GET /trips if a user is already
    // logged in at construction time, which would otherwise leave an unexpected
    // request outstanding for http.verify() to trip over.
    component = TestBed.createComponent(AiPlanningComponent).componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
  });

  it('shows planTakingLong after 7s while the plan request is still pending', fakeAsync(() => {
    const planTrip$ = new Subject<PlanTripResponse>();
    (component as any).api.planTrip = jest.fn().mockReturnValue(planTrip$.asObservable());
    component.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [] });

    component.executePlan();
    expect(component.planTakingLong()).toBe(false);

    tick(6999);
    expect(component.planTakingLong()).toBe(false);
    tick(1);
    expect(component.planTakingLong()).toBe(true);

    planTrip$.next({ title: 'Plan', stops: [], transits: [] });
    planTrip$.complete();
    tick(0);
    expect(component.planTakingLong()).toBe(false);   // cleared once it resolves
  }));

  it('notifyMeInstead unsubscribes, hides the dog, stops loading, and shows the hand-off confirmation', fakeAsync(() => {
    const planTrip$ = new Subject<PlanTripResponse>();
    (component as any).api.planTrip = jest.fn().mockReturnValue(planTrip$.asObservable());
    component.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [] });

    component.executePlan();
    tick(7000);
    expect(component.planTakingLong()).toBe(true);

    component.notifyMeInstead();

    expect(component.planTakingLong()).toBe(false);
    expect(component.loading()).toBe(false);
    expect(component.notifyConfirmVisible()).toBe(true);

    // Late resolution after the user opted out must not resurrect loading state
    planTrip$.next({ title: 'Plan', stops: [], transits: [] });
    tick(0);
    expect(component.loading()).toBe(false);
  }));

  it('confirmNotify hides the hand-off card and emits viewFeaturedTrips', fakeAsync(() => {
    const planTrip$ = new Subject<PlanTripResponse>();
    (component as any).api.planTrip = jest.fn().mockReturnValue(planTrip$.asObservable());
    component.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [] });
    component.executePlan();
    tick(7000);
    component.notifyMeInstead();

    let emitted = false;
    component.viewFeaturedTrips.subscribe(() => { emitted = true; });

    component.confirmNotify();

    expect(component.notifyConfirmVisible()).toBe(false);
    expect(emitted).toBe(true);
  }));

  describe('Miel Runner while waiting (F73)', () => {
    const startPlan = (): Subject<PlanTripResponse> => {
      const planTrip$ = new Subject<PlanTripResponse>();
      (component as any).api.planTrip = jest.fn().mockReturnValue(planTrip$.asObservable());
      component.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [] });
      component.executePlan();
      return planTrip$;
    };

    it('the waiting button now opens the game instead of only dismissing the bubble', () => {
      component.planTakingLong.set(true);
      component.waitForPlan();
      expect(component.planTakingLong()).toBe(false);
      expect(component.gameOpen()).toBe(true);
    });

    it('a plan that finishes while playing shows the banner, not the celebration', fakeAsync(() => {
      const planTrip$ = startPlan();
      component.gameOpen.set(true);
      planTrip$.next({ title: 'Plan', stops: [], transits: [] });
      tick(0);
      expect(component.planReadyWhileGaming()).toBe(true);
      expect(component.celebratingPlanReady()).toBe(false);
      expect(component.gameOpen()).toBe(true);
    }));

    it('"Ver plan" closes the game, then celebrates', fakeAsync(() => {
      component.gameOpen.set(true);
      component.planReadyWhileGaming.set(true);
      component.viewReadyPlan();
      expect(component.gameOpen()).toBe(false);
      expect(component.planReadyWhileGaming()).toBe(false);
      expect(component.celebratingPlanReady()).toBe(true);
      tick(5000);
    }));

    it('a failed plan closes the game', fakeAsync(() => {
      const planTrip$ = startPlan();
      component.gameOpen.set(true);
      planTrip$.error({ status: 500, error: { error: 'boom' } });
      tick(0);
      expect(component.gameOpen()).toBe(false);
      expect(component.planReadyWhileGaming()).toBe(false);
    }));

    it('without the game, a finished plan celebrates as before', fakeAsync(() => {
      const planTrip$ = startPlan();
      planTrip$.next({ title: 'Plan', stops: [], transits: [] });
      tick(0);
      expect(component.celebratingPlanReady()).toBe(true);
      expect(component.planReadyWhileGaming()).toBe(false);
      tick(5000);
    }));

    it('the game backdrop shows the planned cities (Task 12)', () => {
      component.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [], cityIds: ['paris'] });
      expect(component.gameBackdrop()).toEqual(backdropImages(['paris']));
      component.selectedOption.set(null);
      expect(component.gameBackdrop()).toEqual(backdropImages([]));
    });

    it('reset() closes the game and the banner', () => {
      component.gameOpen.set(true);
      component.planReadyWhileGaming.set(true);
      component.reset();
      expect(component.gameOpen()).toBe(false);
      expect(component.planReadyWhileGaming()).toBe(false);
    });
  });
});

describe('AiPlanningComponent — initialResult (revisiting a past "Planes IA Pendientes" plan)', () => {
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
  });

  it('jumps straight to Step 3 with the slideshow open (after the celebration) and records requestId when initialResult is set', fakeAsync(() => {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    fixture.componentRef.setInput('initialResult', { result: TRIP, requestId: 'req-77' });
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component.step()).toBe('result');
    expect(component.generatedTrip()).toEqual(TRIP);
    expect(component.celebratingPlanReady()).toBe(true);
    expect(component.currentAiPlanRequestId()).toBe('req-77');

    tick(2600);
    expect(component.planSlideshowOpen()).toBe(false);
    expect(component.presentationAttention()).toBe(true);
  }));

  it('seeds the Step 1 form fields from requestParams when initialResult is set', () => {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    fixture.componentRef.setInput('initialResult', {
      result: TRIP,
      requestId: 'req-77',
      requestParams: { selectedOption: OPTION, preferences: 'playa y museos', duration: 7, budget: '500-1000 USD', startDate: '01/06/2026' },
    });
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component.preferences()).toBe('playa y museos');
    expect(component.duration()).toBe(7);
    expect(component.budget()).toBe('500-1000 USD');
    expect(component.startDate()).toBe('01/06/2026');
  });

  it('stays on Step 1 when no initialResult is provided', () => {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    fixture.detectChanges();

    expect(fixture.componentInstance.step()).toBe('preferences');
  });

  it('restart() sticks on Step 1, still filled from requestParams, even though initialResult is still set', fakeAsync(() => {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    fixture.componentRef.setInput('initialResult', {
      result: TRIP,
      requestId: 'req-77',
      requestParams: { selectedOption: OPTION, preferences: 'playa y museos', duration: 7, budget: '500-1000 USD', startDate: '01/06/2026' },
    });
    fixture.detectChanges();
    tick(2600);

    const component = fixture.componentInstance;
    expect(component.step()).toBe('result');

    component.restart();
    fixture.detectChanges();

    // Regression: clearing generatedTrip() used to re-trigger the initialResult
    // effect (it read generatedTrip() as a dependency) and immediately snap the
    // view back to Step 3 + the fullscreen slideshow, as if restart() had no effect.
    expect(component.step()).toBe('preferences');
    expect(component.generatedTrip()).toBeNull();
    expect(component.planSlideshowOpen()).toBe(false);
    // restart() doesn't touch the form fields — since requestParams seeded them
    // when initialResult first landed, they're still filled in on Step 1.
    expect(component.preferences()).toBe('playa y museos');
    expect(component.duration()).toBe(7);
    expect(component.budget()).toBe('500-1000 USD');
    expect(component.startDate()).toBe('01/06/2026');
  }));
});

describe('AiPlanningComponent — never deletes ai_plan_requests rows except via save()', () => {
  let component: AiPlanningComponent;
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    component = TestBed.createComponent(AiPlanningComponent).componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
  });

  afterEach(() => verifyHttp(http));

  it('does not delete the previously-tracked row when executePlan() completes again — just starts tracking the new one', fakeAsync(() => {
    component.currentAiPlanRequestId.set('req-old');
    component.selectedOption.set(OPTION);

    component.executePlan();
    http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST').flush({ requestId: 'req-new' });
    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-new/status')).flush({ status: 'completed', result: TRIP });
    tick(2600);

    expect(component.currentAiPlanRequestId()).toBe('req-new');
    verifyHttp(http);   // fails if a DELETE (or any other unexpected request) was made — the "req-old" row must survive
  }));

  it('does not call DELETE on the first successful generation when nothing was previously tracked', fakeAsync(() => {
    component.selectedOption.set(OPTION);

    component.executePlan();
    http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST').flush({ requestId: 'req-1' });
    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-1/status')).flush({ status: 'completed', result: TRIP });
    tick(2600);

    verifyHttp(http);   // fails if a DELETE (or any other unexpected request) was made
  }));

  it('does not delete the tracked row when reset() is called — it just stops tracking it', () => {
    component.currentAiPlanRequestId.set('req-abandoned');

    component.reset();

    expect(component.currentAiPlanRequestId()).toBeNull();
    verifyHttp(http);   // fails if a DELETE (or any other unexpected request) was made — the row must survive in Planes IA Pendientes
  });

  it('does not call DELETE from reset() when currentAiPlanRequestId is null', () => {
    expect(component.currentAiPlanRequestId()).toBeNull();

    component.reset();

    verifyHttp(http);   // fails if any unexpected (e.g. DELETE) request was made
  });
});

describe('AiPlanningComponent — restart() (↩ Volver a empezar) keeps the Step 1 form filled', () => {
  let component: AiPlanningComponent;
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    component = TestBed.createComponent(AiPlanningComponent).componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
  });

  afterEach(() => verifyHttp(http));

  it('returns to Step 1 without clearing the form fields', fakeAsync(() => {
    component.preferences.set('playa y museos');
    component.duration.set(7);
    component.budget.set('500-1000 USD');
    component.startDate.set('01/06/2026');
    component.selectedCategories.set(['poi']);
    component.selectedOption.set(OPTION);

    component.executePlan();
    http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST').flush({ requestId: 'req-1' });
    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-1/status')).flush({ status: 'completed', result: TRIP });
    tick(2600);

    expect(component.step()).toBe('result');
    component.openPresentation();
    expect(component.planSlideshowOpen()).toBe(true);

    component.restart();

    expect(component.step()).toBe('preferences');
    // The fullscreen slideshow overlay opened via the presentation pill must also
    // close — otherwise it stays reparented on top and visually hides Step 1
    // even though `step` already switched back to 'preferences'.
    expect(component.planSlideshowOpen()).toBe(false);
    expect(component.preferences()).toBe('playa y museos');
    expect(component.duration()).toBe(7);
    expect(component.budget()).toBe('500-1000 USD');
    expect(component.startDate()).toBe('01/06/2026');
    expect(component.selectedCategories()).toEqual(['poi']);
  }));

  it('clears the generated plan and session/change tracking, but keeps tracking the abandoned row unless saved', fakeAsync(() => {
    component.preferences.set('playa y museos');
    component.selectedOption.set(OPTION);

    component.executePlan();
    http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST').flush({ requestId: 'req-2' });
    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-2/status')).flush({ status: 'completed', result: TRIP });

    component.restart();

    expect(component.generatedTrip()).toBeNull();
    expect(component.currentAiPlanRequestId()).toBeNull();
    expect(component.suggestions()).toBeNull();
    expect(component.selectedOption()).toBeNull();
    verifyHttp(http);   // no DELETE fired — the abandoned row survives in Planes IA Pendientes
  }));

  it('reset() (unlike restart()) blanks the form fields back to empty', () => {
    component.preferences.set('playa y museos');
    component.duration.set(7);
    component.budget.set('500-1000 USD');
    component.startDate.set('01/06/2026');
    component.selectedCategories.set(['poi']);

    component.reset();

    expect(component.preferences()).toBe('');
    expect(component.duration()).toBeUndefined();
    expect(component.budget()).toBe('');
    expect(component.startDate()).toBe('');
    expect(component.selectedCategories()).toEqual([]);
  });
});

describe('AiPlanningComponent — executeSuggest() preselects the first option', () => {
  let component: AiPlanningComponent;
  let auth: AuthService;
  let http: HttpTestingController;

  const OPTIONS = {
    options: [
      { id: 1, title: 'Opción A', summary: 'Resumen A', highlights: ['a1'] },
      { id: 2, title: 'Opción B', summary: 'Resumen B', highlights: ['b1'] },
    ],
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    component = TestBed.createComponent(AiPlanningComponent).componentInstance;
    component.setFlow('advanced'); // these cases exercise the free-text step 1 (Avanzado opens on Texto libre)
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
  });

  afterEach(() => verifyHttp(http));

  it('selects options[0] as soon as suggestions arrive, so "Generar plan completo" is enabled without a click', fakeAsync(() => {
    component.preferences.set('playa y museos');

    component.suggest();
    // suggestTrips() resolves AttractionCatalogService.getCityIndex() (a Promise)
    // before posting, so the request isn't in flight until a microtask flush.
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);

    expect(component.step()).toBe('options');
    expect(component.selectedOption()).toEqual(OPTIONS.options[0]);
  }));

  it('a fresh re-suggest overrides any previously selected (e.g. second) option back to the new first option', fakeAsync(() => {
    component.preferences.set('playa y museos');
    component.suggest();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);

    // User picked the second option, then regenerates.
    component.selectedOption.set(OPTIONS.options[1]);
    component.executeSuggest('fresh');
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);

    expect(component.selectedOption()).toEqual(OPTIONS.options[0]);
  }));
});

describe('AiPlanningComponent — "Guardar plan" attention beacon', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<AiPlanningComponent>>;
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    fixture = TestBed.createComponent(AiPlanningComponent);
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    fixture.componentRef.setInput('initialResult', { result: TRIP, requestId: 'req-77' });
    fixture.detectChanges();
  });

  function saveBtn(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.ai-plan-actions .btn-primary') as HTMLButtonElement;
  }

  it('applies the bounce/glow class to "Guardar plan" once the result step renders', () => {
    expect(saveBtn().classList.contains('ai-save-cta')).toBe(true);
  });

  it('drops the bounce/glow class while a save is in flight, so a disabled button never animates', () => {
    fixture.componentInstance.saving.set(true);
    fixture.detectChanges();

    expect(saveBtn().classList.contains('ai-save-cta')).toBe(false);
    expect(saveBtn().disabled).toBe(true);
  });
});

describe('AiPlanningComponent — editable plan name on Step 2 (feedback #13)', () => {
  let component: AiPlanningComponent;
  let fixture: ComponentFixture<AiPlanningComponent>;
  let auth: AuthService;

  const OPTION_A: TripSuggestion = { id: 1, title: 'Aventura en París', summary: 'Resumen A', highlights: ['h1'] };
  const OPTION_B: TripSuggestion = { id: 2, title: 'Escapada relajada', summary: 'Resumen B', highlights: ['h2'] };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    fixture = TestBed.createComponent(AiPlanningComponent);
    component = fixture.componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    component.suggestions.set({ options: [OPTION_A, OPTION_B] });
    component.selectedOption.set(OPTION_A);
    component.step.set('options');
    fixture.detectChanges();
  });

  it('renders an input above ai-plan-actions, pre-filled with the selected option\'s title', () => {
    const actions = fixture.nativeElement.querySelector('.ai-plan-actions');
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.ai-plan-name-edit input');
    expect(input).not.toBeNull();
    expect(input.value).toBe('Aventura en París');
    // "above" — the edit block must precede .ai-plan-actions in document order
    // eslint-disable-next-line no-bitwise
    expect(input.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("updates selectedOption()'s title when the input changes", () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.ai-plan-name-edit input');
    input.value = 'Mi viaje personalizado';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(component.selectedOption()?.title).toBe('Mi viaje personalizado');
  });
});

describe('visibleHighlights() — AI highlight pills', () => {
  it('shows at most MAX_VISIBLE_HIGHLIGHTS (4) pills even when the model returns more', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(MAX_VISIBLE_HIGHLIGHTS).toBe(4);
    expect(visibleHighlights(many)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('drops blank and duplicate highlights so the pill row never renders an empty or repeated pill', () => {
    expect(visibleHighlights(['París', '  ', 'París', 'Roma'])).toEqual(['París', 'Roma']);
  });

  it('tolerates a missing highlights array (older stored plans)', () => {
    expect(visibleHighlights(undefined)).toEqual([]);
  });
});

describe('AiPlanningComponent — session restoring state (Feature 68)', () => {
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
  });

  it('shows a neutral loading state, not the login gate, while a session is being restored (refresh on /ai-planning)', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(false);
    jest.spyOn(auth, 'sessionMayExist').mockReturnValue(true);
    const fixture = TestBed.createComponent(AiPlanningComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ai-plan-restoring')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('Inicia sesión para continuar');
  });

  it('still shows the login gate for a visitor with no session', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(false);
    jest.spyOn(auth, 'sessionMayExist').mockReturnValue(false);
    const fixture = TestBed.createComponent(AiPlanningComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Inicia sesión para continuar');
  });
});

describe('AiPlanningComponent — input length limits (mirror backend zod caps)', () => {
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
  });

  function renderStep1(): ComponentFixture<AiPlanningComponent> {
    const fixture = TestBed.createComponent(AiPlanningComponent);
    fixture.componentInstance.setFlow('advanced'); // the textarea only exists in Avanzado's free-text mode
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    fixture.detectChanges();
    return fixture;
  }

  it('matches the backend caps: preferences 2000, renamed plan title 60', () => {
    expect(MAX_PREFERENCES_CHARS).toBe(2000);
    expect(MAX_PLAN_TITLE_CHARS).toBe(60);
  });

  it('the preferences textarea has maxlength=2000, is labelled, and is described by the counter', () => {
    const el: HTMLElement = renderStep1().nativeElement;
    const ta = el.querySelector('textarea.ai-plan-textarea') as HTMLTextAreaElement;
    expect(ta.getAttribute('maxlength')).toBe('2000');
    expect(el.querySelector(`label[for="${ta.id}"]`)).not.toBeNull();
    const counter = el.querySelector(`#${ta.getAttribute('aria-describedby')}`) as HTMLElement;
    expect(counter.textContent!.replace(/\s+/g, ' ').trim()).toBe('0 / 2000');
  });

  it('the counter tracks typing and turns to its warning style at ≥90% of the limit', () => {
    const fixture = renderStep1();
    const c = fixture.componentInstance;
    const counter = () => fixture.nativeElement.querySelector('.ai-plan-count') as HTMLElement;

    c.preferences.set('a'.repeat(1799));
    fixture.detectChanges();
    expect(counter().textContent).toContain('1799 / 2000');
    expect(counter().classList).not.toContain('ai-plan-count-warn');

    c.preferences.set('a'.repeat(1800));
    fixture.detectChanges();
    expect(counter().classList).toContain('ai-plan-count-warn');
  });

  it('updateSelectedOptionTitle() never stores more than 60 chars', () => {
    const c = TestBed.createComponent(AiPlanningComponent).componentInstance;
    c.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [] });
    c.updateSelectedOptionTitle('x'.repeat(90));
    expect(c.selectedOption()!.title.length).toBe(60);
  });
});

describe('AiPlanningComponent — F1: Free-change note on Step 2', () => {
  let component: AiPlanningComponent;
  let fixture: ComponentFixture<AiPlanningComponent>;
  let auth: AuthService;

  const OPTION_A: TripSuggestion = { id: 1, title: 'Opción A', summary: 'Resumen A', highlights: [] };

  function renderStep2({ isLoggedIn = true, freeChangesUsed = 0 } = {}) {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    fixture = TestBed.createComponent(AiPlanningComponent);
    component = fixture.componentInstance;

    if (isLoggedIn) {
      auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    }

    component.suggestions.set({ options: [OPTION_A] });
    component.selectedOption.set(OPTION_A);
    component.freeChangesUsed.set(freeChangesUsed);
    component.step.set('options');
    fixture.detectChanges();
  }

  it('shows "2/3*" in the regenerate button and the "* Cambios gratis restantes" note', () => {
    renderStep2({ freeChangesUsed: 1 });
    expect(fixture.nativeElement.querySelector('.ai-regen-badge').textContent.trim()).toBe('2/3*');
    expect(fixture.nativeElement.querySelector('.ai-regen-note').textContent).toContain('* Cambios gratis restantes');
  });

  it('shows "-1 token" in the button and no note when no free changes remain', () => {
    renderStep2({ freeChangesUsed: 3 });
    expect(fixture.nativeElement.querySelector('.ai-regen-badge').textContent.trim()).toBe('-1 token');
    expect(fixture.nativeElement.querySelector('.ai-regen-note')).toBeNull();
  });

  it('hides badge and note when logged out', () => {
    renderStep2({ isLoggedIn: false, freeChangesUsed: 1 });
    expect(fixture.nativeElement.querySelector('.ai-regen-badge')).toBeNull();
    expect(fixture.nativeElement.querySelector('.ai-regen-note')).toBeNull();
  });

  it('groups step-2 actions: Ajustar + Volver left; regenerate, note, plan right', () => {
    renderStep2({ freeChangesUsed: 1 });
    const groups = fixture.nativeElement.querySelectorAll('.ai-plan-actions--split > .ai-actions-group');
    expect(groups.length).toBe(2);
    const text = (el: Element) => (el.textContent ?? '').trim();
    const [left, right] = Array.from(groups) as Element[];
    expect(Array.from(left.children).map(text)).toEqual(['✏️ Ajustar opciones', '← Volver']);
    const rightKids = Array.from(right.children);
    expect(text(rightKids[0])).toContain('Generar nuevas opciones');
    expect(rightKids[1].classList).toContain('ai-regen-note');
    expect(text(rightKids[2])).toContain('Generar plan completo');
  });
});

describe('AiPlanningComponent — F79 cities / free-text mode in step 1', () => {
  let fixture: ComponentFixture<AiPlanningComponent>;
  let component: AiPlanningComponent;
  let auth: AuthService;
  let http: HttpTestingController;

  const OPTIONS = { options: [{ id: 1, title: 'Opción A', summary: 'Resumen A', highlights: ['a1'], cityIds: ['paris'] }] };

  function create(): void {
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AiPlanningComponent);
    component = fixture.componentInstance;
    auth.setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, firstPlanAvailable: false });
    component.setFlow('advanced'); // F84: these cases exercise Avanzado's cities mode
    component.setMode('cities');
  }

  // Rendering pulls in <app-nav> (notifications poll), so no blanket http.verify() here.
  beforeEach(() => localStorage.clear());

  it('cities mode with 4 cities and 3 days shows the note and disables the button', () => {
    create();
    component.cities.set(['paris', 'rome', 'madrid', 'lisbon']);
    component.duration.set(3);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.ai-plan-days-note')!.textContent).toContain('Con 4 ciudades necesitas al menos 4 días');
    expect((el.querySelector('.ai-plan-submit') as HTMLButtonElement).disabled).toBe(true);
    expect(el.querySelector('textarea')).toBeNull();
    component.duration.set(4);
    fixture.detectChanges();
    expect(el.querySelector('.ai-plan-days-note')).toBeNull();
    expect((el.querySelector('.ai-plan-submit') as HTMLButtonElement).disabled).toBe(false);
  });

  it('switching mode keeps both inputs', () => {
    create();
    component.cities.set(['paris']);
    component.setMode('text');
    component.preferences.set('museos');
    component.setMode('cities');
    expect(component.cities()).toEqual(['paris']);
    expect(component.preferences()).toBe('museos');
  });

  it('suggest in cities mode calls api.suggestTrips with cityIds and an interests-only preferences string', fakeAsync(() => {
    create();
    component.preferences.set('texto que no se envía');
    component.cities.set(['rome', 'paris']);
    component.duration.set(5);
    component.toggleCategory('foodie');
    component.suggest();
    tick(0);
    const req = http.expectOne(r => r.url.includes('/ai/suggest'));
    expect(req.request.body.cityIds).toEqual(['rome', 'paris']);
    expect(req.request.body.preferences).toMatch(/^Tipos de experiencia preferidos: /);
    expect(req.request.body.preferences).not.toContain('texto que no se envía');
    req.flush(OPTIONS);
    expect(component.suggestBaseline()!.cityIds).toEqual(['paris', 'rome']);
    expect(component.suggestBaseline()!.preferences).toBe('');
  }));

  it('switching mode after a baseline exists shows the major_change preview', fakeAsync(() => {
    create();
    component.cities.set(['paris']);
    component.duration.set(3);
    component.suggest();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);
    expect(component.planChangeAnalysis().preview).toBe('free');
    component.setMode('text');
    component.preferences.set('museos');
    expect(component.planChangeAnalysis().preview).toBe('major_change');
  }));

  it('days input caps at 60', () => {
    create();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type="number"]').getAttribute('max')).toBe('60');
  });

  it('61 days shows a localized note and disables the button (cities and text mode)', () => {
    create();
    component.cities.set(['paris', 'rome']);
    component.duration.set(61);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.ai-plan-days-note')!.textContent).toContain('Puedes planear hasta 60 días');
    expect((el.querySelector('.ai-plan-submit') as HTMLButtonElement).disabled).toBe(true);
    component.setMode('text');
    component.preferences.set('museos');
    expect(component.canSuggest()).toBe(false);
    component.duration.set(60);
    expect(component.canSuggest()).toBe(true);
  });

  it('cities mode without chips omits preferences from the plan request', () => {
    create();
    const planTrip = jest.fn().mockReturnValue(new Subject().asObservable());
    (component as any).api.planTrip = planTrip;
    component.cities.set(['paris', 'rome']);
    component.duration.set(5);
    component.selectedOption.set({ id: 1, title: 't', summary: 's', highlights: [] });
    component.executePlan();
    expect(planTrip.mock.calls[0][0].preferences).toBeUndefined();
    expect(planTrip.mock.calls[0][0].cityIds).toEqual(['paris', 'rome']);
  });

  function suggestOnce(): void {
    component.cities.set(['paris', 'rome']);
    component.duration.set(5);
    component.suggest();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);
  }

  it('re-suggesting with unchanged inputs is free: no 8-Token note, no confirmation', fakeAsync(() => {
    create();
    suggestOnce();
    expect(component.suggestCharged()).toBe(false);
    component.suggest();
    expect(component.suggestConfirmPending()).toBeNull();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);
  }));

  it('re-suggesting with changed inputs states the 8-Token price and asks first', fakeAsync(() => {
    create();
    suggestOnce();
    component.step.set('preferences');
    component.duration.set(6);
    fixture.detectChanges();
    expect(component.suggestCharged()).toBe(true);
    expect(fixture.nativeElement.querySelector('.ai-suggest-cost-note').textContent).toContain('8 Tokens');
    component.suggest();
    expect(component.suggestConfirmPending()).toEqual({ reason: 'new_batch' });
    http.expectNone(r => r.url.includes('/ai/suggest'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ai-confirm-charge-card').textContent).toContain('cuesta 8 Tokens');
    component.confirmSuggest();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);
    expect(component.suggestCharged()).toBe(false);
  }));

  it('the new-batch confirmation is scrolled into view and focused when it opens (mobile: it renders above the viewport)', fakeAsync(() => {
    create();
    suggestOnce();
    component.step.set('preferences');
    component.duration.set(6);
    const scroll = jest.fn();
    Element.prototype.scrollIntoView = scroll;
    component.suggest();
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.ai-confirm-charge-card') as HTMLElement;
    expect(card.getAttribute('role')).toBe('alertdialog');
    expect(scroll).toHaveBeenCalledWith({ block: 'center' });
    expect(document.activeElement).toBe(card);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }));

  it('a failed suggest shows a localized message, never the server text', fakeAsync(() => {
    create();
    component.cities.set(['paris']);
    component.duration.set(3);
    component.suggest();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush({ error: 'Internal server error' }, { status: 500, statusText: 'Server Error' });
    expect(component.error()).toBe('No pudimos generar las opciones. Inténtalo de nuevo.');
  }));

  it('a mode switch shows a change percentage over the threshold, matching the verdict', fakeAsync(() => {
    create();
    component.cities.set(['paris']);
    component.duration.set(3);
    component.suggest();
    tick(0);
    http.expectOne(r => r.url.includes('/ai/suggest')).flush(OPTIONS);
    component.setMode('text');
    component.preferences.set('museos');
    expect(component.planChangeAnalysis().ratio).toBe(100);
  }));
});

describe('AiPlanningComponent — F79 free first run', () => {
  let fixture: ComponentFixture<AiPlanningComponent>;
  let component: AiPlanningComponent;
  let auth: AuthService;
  let api: ApiService;
  const RESULT = { title: 'Viaje a Paris', stops: [TRIP.stops[0]], transits: [], tripId: 'trip-1' };

  function create(firstPlanAvailable: boolean | undefined, cityIds: string[] = []): HTMLElement {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    api = TestBed.inject(ApiService);
    fixture = TestBed.createComponent(AiPlanningComponent);
    component = fixture.componentInstance;
    auth.setTokens('t', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, firstPlanAvailable });
    fixture.componentRef.setInput('initialCityIds', cityIds);
    fixture.detectChanges();
    return fixture.nativeElement;
  }
  function ready(): void {
    component.cities.set(['paris']);
    component.duration.set(3);
  }

  it('undefined flag is not first-run (no banner, regular card)', () => {
    const el = create(undefined);
    expect(component.firstRun()).toBe(false);
    expect(el.querySelector('.ai-first-banner')).toBeNull();
    expect(el.querySelector('[role="switch"]')).not.toBeNull();
  });

  it('first-run card hides textarea, budget, the change stats and the Token price', () => {
    const el = create(true);
    expect(el.querySelector('.ai-first-banner')).not.toBeNull();
    expect(el.querySelector('textarea')).toBeNull();
    expect(el.querySelector('input[placeholder="Ej: 500-1000 USD"]')).toBeNull();
    expect(el.querySelector('.ai-change-stats')).toBeNull();
    expect(el.querySelector('.ai-plan-karma-note')).toBeNull();
    expect(el.querySelector('.ai-plan-steps')).toBeNull();
  });

  it('a city-guide sign-up (?city=) starts today for 3 days, so "Crear mi plan gratis" is enabled at once', () => {
    const el = create(true, ['paris']);
    const d = new Date();
    const today = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    expect(component.cities()).toEqual(['paris']);
    expect(component.duration()).toBe(3);
    expect(component.startDate()).toBe(today);
    expect((el.querySelector('.ai-first-submit') as HTMLButtonElement).disabled).toBe(false);
  });

  it('the city prefill still applies when the gift flag arrives after init (session marker without the flag)', () => {
    const el = create(undefined, ['paris']);
    expect(component.firstRun()).toBe(false);
    expect(component.duration()).toBeUndefined();
    auth.setFirstPlanAvailable(true);
    fixture.detectChanges();
    expect(component.duration()).toBe(3);
    expect(component.startDate()).not.toBe('');
    expect((el.querySelector('.ai-first-submit') as HTMLButtonElement).disabled).toBe(false);
    expect((el.querySelector('.ai-first-card app-date-picker input, app-date-picker input') as HTMLInputElement).value).toBe(component.startDate());
  });

  it('a plain first run (no ?city=) leaves days and date empty', () => {
    create(true);
    expect(component.duration()).toBeUndefined();
    expect(component.startDate()).toBe('');
  });

  it('the ready-made plans link carries the star', () => {
    expect(create(true).querySelector('.ai-first-link')!.textContent).toContain('⭐ Ver planes listos para copiar');
  });

  it('button disabled until a city and days are set', () => {
    const el = create(true);
    const btn = () => el.querySelector('.ai-first-submit') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    component.cities.set(['paris']);
    fixture.detectChanges();
    expect(btn().disabled).toBe(true);
    component.duration.set(2);
    fixture.detectChanges();
    expect(btn().disabled).toBe(false);
  });

  it('startFirstPlan registers the saved plan, marks it loaded and clears the flag', () => {
    create(true);
    ready();
    const spy = jest.spyOn(api, 'firstPlan').mockReturnValue(of(RESULT));
    const register = jest.spyOn(TestBed.inject(SavedPlansService), 'register');
    component.startFirstPlan();
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ cities: [{ id: 'paris', name: 'Paris' }], duration: 3 }));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ id: 'trip-1', name: 'Viaje a Paris' }));
    expect(TestBed.inject(TripService).loadedPlanId()).toBe('trip-1');
    expect(auth.firstPlanAvailable()).toBe(false);
    expect(component.firstPlanTripId()).toBe('trip-1');
    expect(component.step()).toBe('result');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ai-first-saved').textContent).toContain('Guardado en tu cuenta');
  });

  it('a failed first run restores the flag and shows the error', () => {
    create(true);
    ready();
    jest.spyOn(api, 'firstPlan').mockReturnValue(throwError(() => ({ status: 500, error: { error: 'boom' } })));
    auth.setFirstPlanAvailable(false);
    component.startFirstPlan();
    expect(auth.firstPlanAvailable()).toBe(true);
    expect(component.error()).toBe('No pudimos crear tu plan. Inténtalo de nuevo.');
    expect(component.firstPlanLoading()).toBe(false);
  });

  it('409 clears the flag and shows the toast', () => {
    create(true);
    ready();
    jest.spyOn(api, 'firstPlan').mockReturnValue(throwError(() => ({ status: 409, error: { error: 'first_plan_used' } })));
    component.startFirstPlan();
    expect(auth.firstPlanAvailable()).toBe(false);
    expect(TestBed.inject(ToastService).message()).toContain('Tu primer plan ya está guardado');
  });
});

describe('AiPlanningComponent — F84 Simple / Avanzado', () => {
  let fixture: ComponentFixture<AiPlanningComponent>;
  let component: AiPlanningComponent;
  let auth: AuthService;
  let api: ApiService;
  let el: HTMLElement;

  const PLAN_RESULT = (type: 'new_session' | 'free_change' | 'charged_change', used = 0): PlanTripResponse => ({
    title: 'Viaje a Rome, Florence', stops: [TRIP.stops[0]], transits: [], requestId: 'req-s',
    changeInfo: { type, freeChangesUsed: used, freeChangesRemaining: 3 - used },
  });

  function create(opts: { firstPlanAvailable?: boolean; initial?: any } = {}): void {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    api = TestBed.inject(ApiService);
    fixture = TestBed.createComponent(AiPlanningComponent);
    component = fixture.componentInstance;
    if (opts.initial) fixture.componentRef.setInput('initialResult', opts.initial);
    auth.setTokens('t', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, firstPlanAvailable: opts.firstPlanAvailable ?? false });
    fixture.detectChanges();
    el = fixture.nativeElement;
  }
  const sw = () => el.querySelector('[role="switch"]') as HTMLButtonElement | null;
  const submit = () => el.querySelector('.ai-plan-submit') as HTMLButtonElement;
  function pick(): void {
    component.cities.set(['rome', 'florence']);
    component.duration.set(5);
    component.startDate.set('01/07/2026');
    fixture.detectChanges();
  }
  /** Runs one simple plan to the result step with the given server verdict. */
  function runSimple(result: PlanTripResponse): jest.SpyInstance {
    const spy = jest.spyOn(api, 'planTrip');
    spy.mockClear().mockReturnValue(of(result));
    component.planSimple();
    fixture.detectChanges();
    return spy;
  }

  it('logged-in user without the gift lands on Simple: switch role=switch aria-checked=false, no textarea/budget/chips, step 2 aria-disabled with "Solo en modo avanzado"', () => {
    create();
    expect(component.aiFlow()).toBe('simple');
    expect(sw()).not.toBeNull();
    expect(sw()!.getAttribute('aria-checked')).toBe('false');
    expect(sw()!.textContent).toContain('Modo avanzado');
    expect(el.querySelector('textarea')).toBeNull();
    expect(el.querySelector('input[placeholder="Ej: 500-1000 USD"]')).toBeNull();
    expect(el.querySelector('.att-filter-chip')).toBeNull();
    expect(el.querySelector('.ai-change-stats')).toBeNull();
    expect(el.querySelector('app-city-multi-picker')).not.toBeNull();
    expect(el.querySelector('.ai-plan-card-title')!.textContent).toContain('¿A dónde quieres ir?');
    const step2 = el.querySelectorAll('.ai-plan-step')[1] as HTMLElement;
    expect(step2.classList).toContain('disabled');
    expect(step2.getAttribute('aria-disabled')).toBe('true');
    expect(step2.textContent).toContain('Solo en modo avanzado');
    expect(submit().textContent).toContain('Crear mi plan · 9 Tokens');
  });

  it('gift user sees the first-run card and no switch', () => {
    create({ firstPlanAvailable: true });
    expect(el.querySelector('.ai-first-banner')).not.toBeNull();
    expect(sw()).toBeNull();
  });

  it('turning the switch on shows Avanzado with Texto libre selected and keeps the picked cities', () => {
    create();
    pick();
    sw()!.click();
    fixture.detectChanges();
    expect(component.aiFlow()).toBe('advanced');
    expect(component.aiMode()).toBe('text');
    expect(sw()!.getAttribute('aria-checked')).toBe('true');
    expect(el.querySelector('textarea')).not.toBeNull();
    expect(el.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain('Texto libre');
    expect((el.querySelectorAll('.ai-plan-step')[1] as HTMLElement).classList).not.toContain('disabled');
    component.setMode('cities');
    expect(component.cities()).toEqual(['rome', 'florence']);
  });

  it('Crear mi plan POSTs flow simple with cities, duration, startDate and no selectedOption; button enabled only with ≥1 city and days ≥ cities', () => {
    create();
    expect(submit().disabled).toBe(true);
    component.cities.set(['rome', 'florence']);
    component.duration.set(1);
    fixture.detectChanges();
    expect(submit().disabled).toBe(true);
    pick();
    expect(submit().disabled).toBe(false);
    const spy = jest.spyOn(api, 'planTrip').mockReturnValue(new Subject<PlanTripResponse>());
    submit().click();
    expect(spy).toHaveBeenCalledTimes(1);
    const req = spy.mock.calls[0][0];
    expect(req.flow).toBe('simple');
    expect(req.cities).toEqual([{ id: 'rome', name: expect.any(String) }, { id: 'florence', name: expect.any(String) }]);
    expect(req.duration).toBe(5);
    expect(req.startDate).toBe('01/07/2026');
    expect(req.planSessionId).toEqual(expect.any(String));
    expect(req.selectedOption).toBeUndefined();
    expect(req.preferences).toBeUndefined();
  });

  it('after a plan, 5→6 days shows "gratis" and runs without a confirm; swapping 1 of 2 cities shows 9 Tokens and opens the confirm card', () => {
    create();
    pick();
    runSimple(PLAN_RESULT('new_session'));
    component.adjustOptions();
    component.duration.set(6);
    fixture.detectChanges();
    expect(submit().textContent).toContain('Volver a crear mi plan · gratis');
    expect(el.querySelector('.ai-simple-free-note')!.textContent).toContain('Cambios gratis 3/3');
    const spy = runSimple(PLAN_RESULT('free_change', 1));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(component.planConfirmPending()).toBeNull();

    component.adjustOptions();
    component.cities.set(['rome', 'venice']);
    fixture.detectChanges();
    expect(submit().textContent).toContain('Volver a crear mi plan · 9 Tokens');
    spy.mockClear();
    component.planSimple();
    fixture.detectChanges();
    expect(spy).not.toHaveBeenCalled();
    expect(component.planConfirmPending()).not.toBeNull();
    expect(el.querySelector('.ai-confirm-charge-card')!.textContent).toContain('9 Tokens');
  });

  it('switch is disabled once planSessionId is set and re-enabled by restart()', () => {
    create();
    pick();
    runSimple(PLAN_RESULT('new_session'));
    component.adjustOptions();
    fixture.detectChanges();
    expect(component.flowLocked()).toBe(true);
    expect(sw()!.getAttribute('aria-disabled')).toBe('true');
    expect(el.textContent).toContain('Para cambiar de modo, empieza de nuevo.');
    sw()!.click();
    expect(component.aiFlow()).toBe('simple');
    component.restart();
    fixture.detectChanges();
    expect(component.flowLocked()).toBe(false);
    expect(component.aiFlow()).toBe('simple');
    expect(component.cities()).toEqual(['rome', 'florence']);
    expect(sw()!.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('step 3 in Simple has Ajustar, which returns to the form with the same planSessionId', () => {
    create();
    pick();
    runSimple(PLAN_RESULT('new_session'));
    const session = component.planSessionId();
    const adjust = [...el.querySelectorAll('button')].find(b => b.textContent!.includes('✏️ Ajustar')) as HTMLButtonElement;
    expect(adjust).toBeDefined();
    adjust.click();
    expect(component.step()).toBe('preferences');
    expect(component.planSessionId()).toBe(session);
  });

  it('a revisited plan with requestParams.flow simple opens in Simple with its cities', () => {
    create({ initial: {
      result: TRIP, requestId: 'r-1',
      requestParams: { selectedOption: OPTION, flow: 'simple', cities: [{ id: 'rome', name: 'Rome' }], cityIds: ['rome'], duration: 3 },
    } });
    expect(component.step()).toBe('result');
    expect(component.aiFlow()).toBe('simple');
    expect(component.cities()).toEqual(['rome']);
  });

  it('a revisited advanced plan (no flow) opens in Avanzado', () => {
    create({ initial: { result: TRIP, requestId: 'r-2', requestParams: { selectedOption: OPTION, preferences: 'museos' } } });
    expect(component.aiFlow()).toBe('advanced');
    expect(component.aiMode()).toBe('text');
  });

  it('no localStorage tb_ai_mode read or write', () => {
    const get = jest.spyOn(Storage.prototype, 'getItem');
    const set = jest.spyOn(Storage.prototype, 'setItem');
    create();
    component.setFlow('advanced');
    component.setMode('cities');
    expect(get.mock.calls.some(c => c[0] === 'tb_ai_mode')).toBe(false);
    expect(set.mock.calls.some(c => c[0] === 'tb_ai_mode')).toBe(false);
    get.mockRestore();
    set.mockRestore();
  });
});

describe('AiPlanningComponent — F84 last typed inputs', () => {
  let fixture: ComponentFixture<AiPlanningComponent>;
  let component: AiPlanningComponent;
  let auth: AuthService;
  let api: ApiService;
  const KEY = 'tb_ai_last_inputs:ana@test.com';

  function create(opts: { firstPlanAvailable?: boolean; initial?: any } = {}): void {
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    api = TestBed.inject(ApiService);
    fixture = TestBed.createComponent(AiPlanningComponent);
    component = fixture.componentInstance;
    if (opts.initial) fixture.componentRef.setInput('initialResult', opts.initial);
    auth.setTokens('t', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null, firstPlanAvailable: opts.firstPlanAvailable ?? false });
    fixture.detectChanges();
  }
  const future = () => {
    const d = new Date(); d.setDate(d.getDate() + 10);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  };

  beforeEach(() => localStorage.clear());

  it('prefills from stored inputs on open (no initialResult, no gift) while staying on Simple', () => {
    const date = future();
    localStorage.setItem(KEY, JSON.stringify({ cities: ['rome', 'florence'], duration: 5, startDate: date, preferences: 'museos', budget: '900', categories: ['foodie'] }));
    create();
    expect(component.aiFlow()).toBe('simple');
    expect(component.cities()).toEqual(['rome', 'florence']);
    expect(component.duration()).toBe(5);
    expect(component.startDate()).toBe(date);
    expect(component.preferences()).toBe('museos');
    expect(component.budget()).toBe('900');
    expect(component.selectedCategories()).toEqual(['foodie']);
  });

  it('does not prefill for a gift user or a revisited plan', () => {
    localStorage.setItem(KEY, JSON.stringify({ cities: ['rome'], duration: 5 }));
    create({ firstPlanAvailable: true });
    expect(component.cities()).toEqual([]);
    TestBed.resetTestingModule();
    create({ initial: { result: TRIP, requestId: 'r', requestParams: { selectedOption: OPTION, duration: 2 } } });
    expect(component.duration()).toBe(2);
    expect(component.cities()).toEqual([]);
  });

  it('writes after a successful simple kickoff', () => {
    create();
    component.cities.set(['rome']);
    component.duration.set(3);
    jest.spyOn(api, 'planTrip').mockReturnValue(new Subject<PlanTripResponse>());
    component.planSimple();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(expect.objectContaining({ cities: ['rome'], duration: 3 }));
  });

  it('writes after a successful suggest, not after a failed one', () => {
    create();
    component.setFlow('advanced');
    component.preferences.set('playa');
    component.duration.set(4);
    component.budget.set('500');
    const spy = jest.spyOn(api, 'suggestTrips').mockReturnValue(throwError(() => ({ status: 500 })));
    component.suggest();
    expect(localStorage.getItem(KEY)).toBeNull();
    spy.mockReturnValue(of({ options: [OPTION, OPTION] } as any));
    component.planSessionId.set(null);
    component.suggest();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(expect.objectContaining({ preferences: 'playa', duration: 4, budget: '500' }));
  });
});

describe('AiPlanningComponent — F85 AI results rows (day dividers, attraction preview)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<AiPlanningComponent>;
  const realMatchMedia = window.matchMedia;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [AiPlanningComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AiPlanningComponent);
    TestBed.inject(AuthService).setTokens('fake-token', { name: 'Ana', email: 'ana@test.com', countryOfResidence: null });
    // Inserted out of order: day 2 first.
    fixture.componentInstance.generatedTrip.set({
      ...TRIP,
      stops: [{ ...TRIP.stops[0], selectedAttractions: [
        { entryId: 'e2', attractionId: 'paris_1', date: '02/06/2026', startTime: '09:00' },
        { entryId: 'e1', attractionId: 'paris_0', date: '01/06/2026', startTime: '10:00' },
      ] }],
    } as any);
    fixture.componentInstance.step.set('result');
    fixture.detectChanges();
  });

  afterEach(() => {
    window.matchMedia = realMatchMedia;
    jest.useRealTimers();
    http.match(() => true).forEach(r => r.flush(null));
  });

  const el = (): HTMLElement => fixture.nativeElement;
  const attRows = (): HTMLElement[] =>
    Array.from(el().querySelectorAll<HTMLElement>('.itin-item:not(.itin-item-lodging)'));

  it('renders one day divider between two days', () => {
    expect(el().querySelectorAll('.itin-day-divider').length).toBe(1);
    const first = attRows()[0].querySelector('.itin-item-label')!.textContent!.trim();
    const day1 = (fixture.componentInstance as any).attFor('paris', 'paris_0');
    expect(first).toBe(attractionName(day1, TestBed.inject(LocaleService).current()));
  });

  it('opens the attraction preview on hover and closes on leave', () => {
    jest.useFakeTimers();
    attRows()[0].dispatchEvent(new MouseEvent('mouseenter'));
    jest.advanceTimersByTime(150);
    fixture.detectChanges();
    expect(el().querySelector('app-attraction-preview-popover')).not.toBeNull();

    attRows()[0].dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(el().querySelector('app-attraction-preview-popover')).toBeNull();
  });

  it('opens the preview on tap on touch devices', () => {
    window.matchMedia = ((q: string) => ({
      matches: q === '(hover: none)', media: q, addEventListener: () => {}, removeEventListener: () => {},
    })) as any;
    const label = attRows()[0].querySelector<HTMLElement>('.itin-item-label')!;
    label.click();
    fixture.detectChanges();
    expect(el().querySelector('app-attraction-preview-popover')).not.toBeNull();

    label.click();
    fixture.detectChanges();
    expect(el().querySelector('app-attraction-preview-popover')).toBeNull();
  });
});
