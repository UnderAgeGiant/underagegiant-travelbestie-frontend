import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient, withXhr, HttpErrorResponse } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ApiService } from './api.service';
import { environment } from '../../../environments/environment';
import { PlanTripRequest } from '../models/ai.model';
import type { FeaturedTrip } from '../models/featured-trip.model';

describe('ApiService (useMocks=true)', () => {
  let service: ApiService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: 'ENV', useValue: { useMocks: true, apiUrl: 'http://localhost:3000' } },
      ],
    });
    service = TestBed.inject(ApiService);
  });

  it('getTrips returns mock array without hitting HTTP', done => {
    service.getTrips().subscribe(trips => {
      expect(Array.isArray(trips)).toBe(true);
      done();
    });
  });

  it('addComment returns mock comment with generated id', done => {
    const input = { attractionId: 'paris_0', name: 'Ana', text: 'Amazing!', rating: 5, color: '#fff', date: 'Apr 24' };
    service.addComment(input).subscribe(c => {
      expect(c.id).toBeDefined();
      expect(c.attractionId).toBe('paris_0');
      done();
    });
  });

  it('getKarma seeds a brand-new user with 10 karma in mock mode', done => {
    service.getKarma('brand-new-karma-user@test.com').subscribe(res => {
      expect(res.karma).toBe(10);
      expect(localStorage.getItem('tb_karma_brand-new-karma-user@test.com')).toBe('10');
      done();
    });
  });

  it('updateKarmaMock falls back to a base of 10 when no karma has been stored yet', () => {
    service.updateKarmaMock('another-new-user@test.com', -1);
    expect(localStorage.getItem('tb_karma_another-new-user@test.com')).toBe('9');
  });

  it('getKarmaEvents (mock mode) reads the local ledger and paginates it', done => {
    const email = 'mock-ledger@test.com';
    const events = [
      { eventId: 'e2', delta: 3, reason: 'karma_purchased', createdAt: '2026-09-10T00:00:02.000Z', target: null },
      { eventId: 'e1', delta: -1, reason: 'trip_created', createdAt: '2026-09-10T00:00:01.000Z', target: null },
    ];
    localStorage.setItem(`tb_karma_events_${email}`, JSON.stringify(events));

    service.getKarmaEvents(email, null, 1).subscribe(page => {
      expect(page.events).toHaveLength(1);
      expect(page.events[0].eventId).toBe('e2');
      expect(page.nextCursor).toBe('e2');
      done();
    });
  });

  it('getWeather (mock mode) returns one day per date in a fully past-horizon range, all marked historic', done => {
    // Build a range that starts more than 15 days from today (outside the
    // 16-day forecast horizon) so the whole range must classify as 'historic' —
    // computed relative to `new Date()` so this isn't date-flaky.
    const formatDMY = (date: Date) =>
      `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;

    const today = new Date();
    const checkInDate = new Date(today);
    checkInDate.setDate(checkInDate.getDate() + 20);
    const checkOutDate = new Date(checkInDate);
    checkOutDate.setDate(checkOutDate.getDate() + 3);

    const checkIn = formatDMY(checkInDate);
    const checkOut = formatDMY(checkOutDate);

    service.getWeather('paris', checkIn, checkOut).subscribe(res => {
      expect(res.days).not.toBeNull();
      const days = res.days!;
      expect(days.length).toBe(4); // inclusive of both endpoints, 4 calendar days apart -> +1
      for (const day of days) {
        expect(day.type).toBe('historic');
      }
      expect(days[0].date).toBe(checkIn);
      expect(days[days.length - 1].date).toBe(checkOut);
      done();
    });
  });

  it('createMpPreference (mock mode) resolves without hitting HTTP', done => {
    service.createMpPreference('karma_10').subscribe(res => {
      expect(res.preferenceId).toContain('karma_10');
      expect(res.initPoint).toBe('');
      done();
    });
  });

  it('getMpPurchaseStatus (mock mode) reports completed with the right karmaAdded', done => {
    service.createMpPreference('karma_25').subscribe(created => {
      service.getMpPurchaseStatus(created.preferenceId).subscribe(status => {
        expect(status.status).toBe('completed');
        expect(status.karmaAdded).toBe(25);
        done();
      });
    });
  });
});

describe('ApiService — planTrip (async kickoff + poll)', () => {
  let httpMock: HttpTestingController;
  let svc: ApiService;

  const req: PlanTripRequest = {
    selectedOption: { id: 1, title: 'Ruta Clásica por Europa', summary: 's', highlights: [] },
    preferences: 'viaje romántico',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpMock = TestBed.inject(HttpTestingController);
    svc = TestBed.inject(ApiService);
  });

  afterEach(() => httpMock.verify());

  it('reports the charge at kickoff, before the job finishes', fakeAsync(() => {
    const charged = jest.fn();
    svc.karmaCharged$.subscribe(charged);
    svc.planTrip(req).subscribe({ error: () => {} });
    httpMock.expectOne(`${environment.apiUrl}/ai/plan`).flush({ requestId: 'req-1' });
    expect(charged).toHaveBeenCalledTimes(1);
    tick(0);
    httpMock.expectOne(`${environment.apiUrl}/ai/plan/req-1/status`).flush({ status: 'failed', error: 'x' });
  }));

  it('kicks off, polls, and resolves with the plan once status flips to completed', fakeAsync(() => {
    let result: any;
    svc.planTrip(req).subscribe(r => (result = r));

    httpMock.expectOne(`${environment.apiUrl}/ai/plan`).flush({ requestId: 'req-1' });

    // First poll tick — still pending
    tick(0);
    httpMock.expectOne(`${environment.apiUrl}/ai/plan/req-1/status`).flush({ status: 'pending' });

    // Second poll tick, 15s later — completed
    tick(15000);
    httpMock.expectOne(`${environment.apiUrl}/ai/plan/req-1/status`).flush({
      status: 'completed',
      result: { title: 'Mi Plan Europa', stops: [], transits: [] },
      changeInfo: { type: 'new_session', freeChangesUsed: 0, freeChangesRemaining: 3 },
    });

    expect(result.title).toBe('Mi Plan Europa');
    expect(result.changeInfo).toMatchObject({ type: 'new_session' });
    expect(result.requestId).toBe('req-1');
  }));

  it('errors when status flips to failed', fakeAsync(() => {
    let error: any;
    svc.planTrip(req).subscribe({ error: e => (error = e) });

    httpMock.expectOne(`${environment.apiUrl}/ai/plan`).flush({ requestId: 'req-2' });
    tick(0);
    httpMock.expectOne(`${environment.apiUrl}/ai/plan/req-2/status`).flush({
      status: 'failed', error: 'DeepSeek unavailable',
    });

    expect(error.error.error).toBe('DeepSeek unavailable');
  }));
});

describe('ApiService (useMocks=false via spy)', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });

  afterEach(() => http.verify());

  it('getTrips calls GET /trips', () => {
    service.getTrips().subscribe();
    http.expectOne(r => r.url.includes('/trips') && r.method === 'GET').flush([]);
  });

  it('getKarmaEvents calls GET /karma/events with cursor and limit params', () => {
    service.getKarmaEvents('ana@test.com', 'some-cursor', 30).subscribe();
    const req = http.expectOne(r => r.url.includes('/karma/events'));
    expect(req.request.params.get('cursor')).toBe('some-cursor');
    expect(req.request.params.get('limit')).toBe('30');
    req.flush({ events: [], nextCursor: null });
  });

  it('getKarmaEvents omits the cursor param on the first page', () => {
    service.getKarmaEvents('ana@test.com', null, 20).subscribe();
    const req = http.expectOne(r => r.url.includes('/karma/events'));
    expect(req.request.params.has('cursor')).toBe(false);
    req.flush({ events: [], nextCursor: null });
  });

  it('saveTrip calls POST /trips', () => {
    service.saveTrip({ title: 'My Trip', stops: [] }).subscribe();
    const req = http.expectOne(r => r.url.includes('/trips') && r.method === 'POST');
    req.flush({ id: '1', title: 'My Trip', stops: [] });
  });

  it('saveTrip reports a possible charge so the header balance refreshes', () => {
    const charged = jest.fn();
    service.karmaCharged$.subscribe(charged);
    service.saveTrip({ title: 'My Trip', stops: [] }).subscribe();
    expect(charged).not.toHaveBeenCalled();
    http.expectOne(r => r.url.includes('/trips') && r.method === 'POST').flush({ id: '1', title: 'My Trip', stops: [] });
    expect(charged).toHaveBeenCalledTimes(1);
  });

  it('addComment calls POST /comments/:attractionId', () => {
    const comment = { attractionId: 'paris_0', name: 'Ana', text: 'Amazing!', rating: 5, color: '#fff', date: '2026-04-24' };
    service.addComment(comment).subscribe();
    const req = http.expectOne(r => r.url.includes('/comments/paris_0') && r.method === 'POST');
    req.flush({ id: 'c1', ...comment });
  });

  it('getHighlightStatus sends X-Anonymous-Id on GET /highlights/:type/status', () => {
    service.getHighlightStatus('landing_welcome').subscribe();
    const req = http.expectOne(r => r.url.includes('/highlights/landing_welcome/status') && r.method === 'GET');
    expect(req.request.headers.get('X-Anonymous-Id')).toMatch(/^[0-9a-f-]{36}$/i);
    req.flush({ seen: false });
  });

  it('markHighlightSeen sends the same X-Anonymous-Id on POST /highlights/:type/seen', () => {
    const first = service.getHighlightStatus('landing_welcome');
    first.subscribe();
    const statusReq = http.expectOne(r => r.url.includes('/status'));
    const anonId = statusReq.request.headers.get('X-Anonymous-Id');
    statusReq.flush({ seen: false });

    service.markHighlightSeen('landing_welcome').subscribe();
    const seenReq = http.expectOne(r => r.url.includes('/highlights/landing_welcome/seen') && r.method === 'POST');
    expect(seenReq.request.headers.get('X-Anonymous-Id')).toBe(anonId); // same id across calls, same browser
    seenReq.flush(null);
  });

  it('markHighlightDismissed sends X-Anonymous-Id on POST /highlights/:type/dismiss', () => {
    service.markHighlightDismissed('landing_welcome').subscribe();
    const req = http.expectOne(r => r.url.includes('/highlights/landing_welcome/dismiss') && r.method === 'POST');
    expect(req.request.headers.get('X-Anonymous-Id')).toMatch(/^[0-9a-f-]{36}$/i);
    req.flush(null);
  });

  it('deleteAiPlanHistoryItem calls DELETE /ai/plan/:requestId', () => {
    service.deleteAiPlanHistoryItem('req-1').subscribe();
    const req = http.expectOne(r => r.url.includes('/ai/plan/req-1') && r.method === 'DELETE');
    req.flush(null);
  });

  it('createMpPreference calls POST /karma/purchase/mp/create-preference', () => {
    service.createMpPreference('karma_10').subscribe();
    const req = http.expectOne(r => r.url.includes('/karma/purchase/mp/create-preference') && r.method === 'POST');
    expect(req.request.body).toEqual({ packageId: 'karma_10' });
    req.flush({ preferenceId: 'pref-1', initPoint: 'https://mp.example.com/checkout/pref-1' });
  });

  it('getMpPurchaseStatus calls GET /karma/purchase/mp/status/:purchaseRef', () => {
    service.getMpPurchaseStatus('mp_abc').subscribe();
    const req = http.expectOne(r => r.url.includes('/karma/purchase/mp/status/mp_abc') && r.method === 'GET');
    req.flush({ status: 'completed', karmaAdded: 10 });
  });
});

describe('ApiService.getStats() caching', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('tb:stats:cache');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });

  afterEach(() => { http.verify(); localStorage.removeItem('tb:stats:cache'); });

  it('returns cached stats without HTTP when cache is fresh', done => {
    const cached = { cities: 99, users: 999, plans: 9999 };
    localStorage.setItem('tb:stats:cache', JSON.stringify({ data: cached, ts: Date.now() }));
    service.getStats().subscribe(result => {
      expect(result).toEqual(cached);
      http.expectNone((service as any).base + '/stats');
      done();
    });
  });

  it('fetches from API and writes cache when cache is missing', done => {
    const fresh = { cities: 1, users: 2, plans: 3 };
    service.getStats().subscribe(result => {
      expect(result).toEqual(fresh);
      const stored = JSON.parse(localStorage.getItem('tb:stats:cache')!);
      expect(stored.data).toEqual(fresh);
      expect(typeof stored.ts).toBe('number');
      done();
    });
    http.expectOne(req => req.url.endsWith('/stats')).flush(fresh);
  });

  it('fetches from API when cache is older than 24 h', done => {
    const stale = { cities: 0, users: 0, plans: 0 };
    localStorage.setItem('tb:stats:cache', JSON.stringify({ data: stale, ts: Date.now() - 86_400_001 }));
    service.getStats().subscribe(result => {
      expect(result.cities).toBe(5);
      done();
    });
    http.expectOne(req => req.url.endsWith('/stats')).flush({ cities: 5, users: 50, plans: 500 });
  });
});

describe('ApiService AI planning — city-scoped payloads', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });

  afterEach(() => http.verify());

  it('suggestTrips sends a lightweight cityIndex alongside preferences', async () => {
    service.suggestTrips('historia y arte').subscribe();
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.includes('/ai/suggest') && r.method === 'POST');
    expect(Array.isArray(req.request.body.cityIndex)).toBe(true);
    expect(req.request.body.cityIndex.length).toBeGreaterThan(0);
    expect(req.request.body.cityIndex[0]).toEqual(expect.objectContaining({ id: expect.any(String), name: expect.any(String) }));
    req.flush({ options: [] });
  });

  it('a failed suggestTrips still reports a balance change (the server refunds the 8 Tokens)', async () => {
    const charged = jest.fn();
    service.karmaCharged$.subscribe(charged);
    service.suggestTrips('historia y arte').subscribe({ error: () => {} });
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne(r => r.url.includes('/ai/suggest')).flush({ error: 'Internal server error' }, { status: 500, statusText: 'Server Error' });
    expect(charged).toHaveBeenCalledTimes(1);
  });

  it('suggestTrips sends planSessionId when provided', async () => {
    service.suggestTrips('romantic trip', 10, '1000 USD', 'session-abc').subscribe();
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.includes('/ai/suggest') && r.method === 'POST');
    expect(req.request.body.planSessionId).toBe('session-abc');
    req.flush({ options: [] });
  });

  it('suggestTrips with cityIds sends only those cities in cityIndex', async () => {
    service.suggestTrips('Tipos de experiencia preferidos: Museos', 5, undefined, 's-1', ['rome', 'paris']).subscribe();
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.includes('/ai/suggest') && r.method === 'POST');
    expect(req.request.body.cityIds).toEqual(['rome', 'paris']);
    expect(req.request.body.cityIndex.map((c: { id: string }) => c.id).sort()).toEqual(['paris', 'rome']);
    req.flush({ options: [] });
  });

  it('firstPlan posts to /ai/first-plan then polls status and resolves tripId', async () => {
    let result: any;
    service.firstPlan({ cities: [{ id: 'paris', name: 'Paris' }], duration: 3, preferences: 'Museos' }).subscribe(r => (result = r));
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.endsWith('/ai/first-plan') && r.method === 'POST');
    expect(req.request.body.cities).toEqual([{ id: 'paris', name: 'Paris' }]);
    expect(Object.keys(req.request.body.cityCatalog)).toEqual(['paris']);
    req.flush({ requestId: 'fp-1' });
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne(r => r.url.includes('/ai/plan/fp-1/status')).flush({
      status: 'completed', result: { title: 'Viaje a Paris', stops: [], transits: [] }, tripId: 'trip-9',
    });
    expect(result.tripId).toBe('trip-9');
    expect(result.title).toBe('Viaje a Paris');
  });

  it('firstPlan errors with first_plan_not_saved when completed without a tripId', async () => {
    let error: any;
    service.firstPlan({ cities: [{ id: 'paris', name: 'Paris' }], duration: 3 }).subscribe({ error: e => (error = e) });
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne(r => r.url.endsWith('/ai/first-plan')).flush({ requestId: 'fp-2' });
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne(r => r.url.includes('/ai/plan/fp-2/status')).flush({ status: 'completed', result: { title: 'T', stops: [], transits: [] }, tripId: null });
    expect(error?.error?.error).toBe('first_plan_not_saved');
  });

  it('cloneSharedTrip(x, featured) hits /shared/x/clone?source=featured; shared sends no query', () => {
    service.cloneSharedTrip('x', 'featured').subscribe();
    http.expectOne(r => r.urlWithParams.endsWith('/shared/x/clone?source=featured') && r.method === 'POST').flush({});
    service.cloneSharedTrip('y', 'shared').subscribe();
    http.expectOne(r => r.urlWithParams.endsWith('/shared/y/clone')).flush({});
  });

  it('suggestTrips omits planSessionId when not provided', async () => {
    service.suggestTrips('romantic trip').subscribe();
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.includes('/ai/suggest') && r.method === 'POST');
    expect(req.request.body.planSessionId).toBeUndefined();
    req.flush({ options: [] });
  });

  // Not fakeAsync: getCityCatalog() resolves through a real dynamic import()
  // (see AttractionCatalogService), which fakeAsync's tick()/flushMicrotasks()
  // cannot drain — it needs a genuine event-loop turn, hence the real await
  // below (same pattern the pre-existing suggestTrips test above already uses
  // for the analogous getCityIndex() import).
  it('planTrip sends an attractions catalog filtered to the selected option\'s cityIds', async () => {
    service.planTrip({
      selectedOption: { id: 1, title: 'T', summary: 'S', highlights: [], cityIds: ['paris', 'rome'] },
      preferences: 'arte',
    }).subscribe();
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST');
    expect(Object.keys(req.request.body.cityCatalog).sort()).toEqual(['paris', 'rome']);
    req.flush({ requestId: 'req-x' });

    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne(r => r.url.includes('/ai/plan/req-x/status')).flush({
      status: 'completed',
      result: { title: 'T', stops: [], transits: [] },
    });
  });

  it('planTrip simple flow sends flow, cities and their catalog, and no selectedOption/preferences/budget/cityIds', async () => {
    service.planTrip({
      flow: 'simple', cities: [{ id: 'rome', name: 'Rome' }, { id: 'florence', name: 'Florence' }],
      duration: 5, startDate: '01/07/2026', planSessionId: 's-1',
    }).subscribe();
    await new Promise(resolve => setTimeout(resolve, 0));
    const req = http.expectOne(r => r.url.endsWith('/ai/plan') && r.method === 'POST');
    const body = req.request.body;
    expect(body.flow).toBe('simple');
    expect(body.cities).toEqual([{ id: 'rome', name: 'Rome' }, { id: 'florence', name: 'Florence' }]);
    expect(body.duration).toBe(5);
    expect(body.startDate).toBe('01/07/2026');
    expect(body.planSessionId).toBe('s-1');
    expect(Object.keys(body.cityCatalog).sort()).toEqual(['florence', 'rome']);
    for (const k of ['selectedOption', 'preferences', 'budget', 'cityIds']) expect(k in body).toBe(false);
    req.flush({ requestId: 'req-s' });
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne(r => r.url.includes('/ai/plan/req-s/status')).flush({
      status: 'completed', result: { title: 'Viaje a Rome, Florence', stops: [], transits: [] },
    });
  });

  it('planTrip sends no cityCatalog when the selected option has no cityIds', fakeAsync(() => {
    service.planTrip({
      selectedOption: { id: 1, title: 'T', summary: 'S', highlights: [] },
      preferences: 'arte',
    }).subscribe();
    tick(0);
    const req = http.expectOne(r => r.url.includes('/ai/plan') && r.method === 'POST');
    expect(req.request.body.cityCatalog).toBeUndefined();
    req.flush({ requestId: 'req-x' });

    tick(0);
    http.expectOne(r => r.url.includes('/ai/plan/req-x/status')).flush({
      status: 'completed',
      result: { title: 'T', stops: [], transits: [] },
    });
  }));
});

describe('ApiService.suggestCityAttractions() — real HTTP', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });

  afterEach(() => http.verify());

  it('posts cityId, dates, existing IDs and the city catalog to /ai/suggest-attractions, defaulting isFollowUp, existingSchedule and departureTimes', () => {
    service.suggestCityAttractions(
      'paris', '01/07/2026', '05/07/2026', ['paris_0'],
      [{ id: 'paris_0', name: 'Torre Eiffel' }, { id: 'paris_1', name: 'Louvre' }],
    ).subscribe();

    const req = http.expectOne(r => r.url.includes('/ai/suggest-attractions') && r.method === 'POST');
    expect(req.request.body).toEqual({
      cityId: 'paris',
      checkIn: '01/07/2026',
      checkOut: '05/07/2026',
      existingAttractionIds: ['paris_0'],
      cityCatalog: [{ id: 'paris_0', name: 'Torre Eiffel' }, { id: 'paris_1', name: 'Louvre' }],
      isFollowUp: false,
      existingSchedule: [],
      departureTimes: [],
    });
    req.flush({ suggestions: [] });
  });

  it('posts provided existingSchedule and departureTimes verbatim', () => {
    service.suggestCityAttractions(
      'paris', '01/07/2026', '05/07/2026', ['paris_0'],
      [{ id: 'paris_0', name: 'Torre Eiffel' }],
      true,
      [{ date: '02/07/2026', startTime: '10:00', endTime: '11:00' }],
      [{ date: '03/07/2026', time: '15:00' }],
    ).subscribe();

    const req = http.expectOne(r => r.url.includes('/ai/suggest-attractions') && r.method === 'POST');
    expect(req.request.body.existingSchedule).toEqual([{ date: '02/07/2026', startTime: '10:00', endTime: '11:00' }]);
    expect(req.request.body.departureTimes).toEqual([{ date: '03/07/2026', time: '15:00' }]);
    req.flush({ suggestions: [] });
  });

  it('posts isFollowUp: true when explicitly requested (free "search more" call)', () => {
    service.suggestCityAttractions(
      'paris', '01/07/2026', '05/07/2026', ['paris_0'],
      [{ id: 'paris_0', name: 'Torre Eiffel' }, { id: 'paris_1', name: 'Louvre' }],
      true,
    ).subscribe();

    const req = http.expectOne(r => r.url.includes('/ai/suggest-attractions') && r.method === 'POST');
    expect(req.request.body.isFollowUp).toBe(true);
    req.flush({ suggestions: [] });
  });

  it('suggestCityAttractions sends tripId in the POST body when provided', () => {
    service.suggestCityAttractions('paris', '01/01/2027', '05/01/2027', [], [], false, [], [], 'trip-abc').subscribe();
    const req = http.expectOne(r => r.url.includes('/ai/suggest-attractions'));
    expect(req.request.body.tripId).toBe('trip-abc');
    req.flush({ suggestions: [] });
  });

  it('suggestCityAttractions omits tripId from the POST body when not provided', () => {
    service.suggestCityAttractions('paris', '01/01/2027', '05/01/2027', [], [], false).subscribe();
    const req = http.expectOne(r => r.url.includes('/ai/suggest-attractions'));
    expect(req.request.body.tripId).toBeUndefined();
    req.flush({ suggestions: [] });
  });
});

describe('ApiService.suggestCityAttractions() — mock mode', () => {
  let service: ApiService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()), provideHttpClientTesting(),
        { provide: 'ENV', useValue: { useMocks: true, apiUrl: 'http://localhost:3000' } },
      ],
    });
    service = TestBed.inject(ApiService);
  });

  it('returns canned suggestions built from the given catalog, excluding existing IDs', done => {
    service.suggestCityAttractions(
      'paris', '01/07/2026', '05/07/2026', ['paris_0'],
      [{ id: 'paris_0', name: 'Torre Eiffel' }, { id: 'paris_1', name: 'Louvre' }, { id: 'paris_2', name: 'Notre-Dame' }],
    ).subscribe(res => {
      expect(res.suggestions.length).toBeGreaterThan(0);
      expect(res.suggestions.every(s => s.attractionId !== 'paris_0')).toBe(true);
      done();
    });
  });
});

describe('ApiService.suggestCompanion() — real HTTP', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });

  afterEach(() => http.verify());

  it('posts cityId, addedAttractionId, dates, and the city catalog to /ai/suggest-companion', () => {
    service.suggestCompanion(
      'paris', 'paris_0', '01/07/2026', '05/07/2026', ['paris_0'],
      [{ id: 'paris_0', name: 'Torre Eiffel' }, { id: 'paris_1', name: 'Louvre' }],
    ).subscribe();

    const req = http.expectOne(r => r.url.includes('/ai/suggest-companion') && r.method === 'POST');
    expect(req.request.body.cityId).toBe('paris');
    expect(req.request.body.addedAttractionId).toBe('paris_0');
    expect(req.request.body.checkIn).toBe('01/07/2026');
    expect(req.request.body.checkOut).toBe('05/07/2026');
    req.flush(null, { status: 204, statusText: 'No Content' });
  });
});

describe('ApiService.suggestCompanion() — mock mode', () => {
  let service: ApiService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()), provideHttpClientTesting(),
        { provide: 'ENV', useValue: { useMocks: true, apiUrl: 'http://localhost:3000' } },
      ],
    });
    service = TestBed.inject(ApiService);
  });

  it('never suggests the just-added attraction back to the caller', done => {
    let sawNonNull = false;
    let calls = 0;
    const tryOnce = () => {
      service.suggestCompanion(
        'paris', 'paris_0', '01/07/2026', '05/07/2026', ['paris_0'],
        [{ id: 'paris_0', name: 'Torre Eiffel' }, { id: 'paris_1', name: 'Louvre' }],
      ).subscribe(res => {
        if (res) { sawNonNull = true; expect(res.attractionId).not.toBe('paris_0'); }
        calls++;
        if (calls < 20) tryOnce(); else { expect(sawNonNull).toBe(true); done(); }
      });
    };
    tryOnce();
  });
});

describe('ApiService.boostCompanion() / getCompanionStatus() — real HTTP', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });

  afterEach(() => http.verify());

  it('POSTs to /companion/boost and passes through secondsRemaining', done => {
    service.boostCompanion().subscribe(res => {
      expect(res).toEqual({ boosted: true, secondsRemaining: 86400 });
      done();
    });
    const req = http.expectOne(r => r.url.includes('/companion/boost') && r.method === 'POST');
    req.flush({ boosted: true, secondsRemaining: 86400 });
  });

  it('GETs /companion/status and passes through secondsRemaining', done => {
    service.getCompanionStatus().subscribe(res => {
      expect(res).toEqual({ boosted: true, secondsRemaining: 43200 });
      done();
    });
    const req = http.expectOne(r => r.url.includes('/companion/status') && r.method === 'GET');
    req.flush({ boosted: true, secondsRemaining: 43200 });
  });
});

describe('ApiService.getWeather', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends cityId/checkIn/checkOut as query params and returns days + etag on 200', done => {
    service.getWeather('paris', '30/08/2026', '30/08/2026').subscribe(res => {
      expect(res.status).toBe(200);
      expect(res.etag).toBe('"abc123"');
      expect(res.days).toEqual([{ date: '30/08/2026', type: 'forecast', tempMaxC: 23, tempMinC: 14, weatherCode: 3 }]);
      done();
    });

    const req = http.expectOne(r => r.url.includes('/weather') && r.params.get('cityId') === 'paris');
    expect(req.request.params.get('checkIn')).toBe('30/08/2026');
    expect(req.request.params.get('checkOut')).toBe('30/08/2026');
    req.flush(
      { days: [{ date: '30/08/2026', type: 'forecast', tempMaxC: 23, tempMinC: 14, weatherCode: 3 }] },
      { headers: { ETag: '"abc123"' } },
    );
  });

  it('sends If-None-Match when an etag is passed, and normalizes a 304 into status 304 with null days', done => {
    service.getWeather('paris', '30/08/2026', '30/08/2026', '"abc123"').subscribe(res => {
      expect(res.status).toBe(304);
      expect(res.days).toBeNull();
      done();
    });

    const req = http.expectOne(r => r.url.includes('/weather'));
    expect(req.request.headers.get('If-None-Match')).toBe('"abc123"');
    req.flush(null, { status: 304, statusText: 'Not Modified' });
  });

  it('propagates a real error (not 304) as an error', done => {
    service.getWeather('paris', '30/08/2026', '30/08/2026').subscribe({
      next: () => fail('expected an error'),
      error: (err: HttpErrorResponse) => { expect(err.status).toBe(500); done(); },
    });

    http.expectOne(r => r.url.includes('/weather')).flush('boom', { status: 500, statusText: 'Server Error' });
  });
});

describe('ApiService.getFeed()', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withXhr()), provideHttpClientTesting()] });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('real mode: GET /feed with limit and cursor params', () => {
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
    service.getFeed('abc', 20).subscribe();
    const req = http.expectOne(r => r.url.endsWith('/feed'));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('limit')).toBe('20');
    expect(req.request.params.get('cursor')).toBe('abc');
    req.flush({ items: [], nextCursor: null });
  });

  it('real mode: omits the cursor param on the first page', () => {
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
    service.getFeed().subscribe();
    const req = http.expectOne(r => r.url.endsWith('/feed'));
    expect(req.request.params.has('cursor')).toBe(false);
    req.flush({ items: [], nextCursor: null });
  });

  it('mock mode: serves the built-in fixture without HTTP', done => {
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(true);
    service.getFeed(null, 20).subscribe(page => {
      expect(page.items).toHaveLength(20);
      expect(page.nextCursor).toBe('20');
      done();
    });
  });
});

describe('ApiService.getSeoCityPlans()', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withXhr()), provideHttpClientTesting()] });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('real mode: GET /seo/city/:cityId/plans', () => {
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
    service.getSeoCityPlans('paris').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/seo/city/paris/plans'));
    expect(req.request.method).toBe('GET');
    req.flush({ items: [] });
  });

  it('mock mode: returns an empty list without HTTP', done => {
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(true);
    service.getSeoCityPlans('paris').subscribe(res => {
      expect(res.items).toEqual([]);
      done();
    });
  });
});

describe('ApiService.getKarmaPackages — real mode (C6)', () => {
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: 'ENV', useValue: { useMocks: false, apiUrl: 'http://localhost:3000' } },
      ],
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('shares one request across repeated calls (modal reopened)', () => {
    const results: number[] = [];
    service.getKarmaPackages().subscribe(r => results.push(r.packages.length));
    http.expectOne('http://localhost:3000/karma/packages').flush({ packages: [{ id: 'karma_10' }] });
    service.getKarmaPackages().subscribe(r => results.push(r.packages.length));
    http.expectNone('http://localhost:3000/karma/packages');
    expect(results).toEqual([1, 1]);
  });

  it('retries after a failed request', () => {
    service.getKarmaPackages().subscribe({ error: () => {} });
    http.expectOne('http://localhost:3000/karma/packages').flush('boom', { status: 500, statusText: 'Server Error' });
    service.getKarmaPackages().subscribe();
    http.expectOne('http://localhost:3000/karma/packages').flush({ packages: [] });
  });
});

describe('ApiService.getFeatured() — per-session cache (F87)', () => {
  const KEY = 'tb:featured:cache';
  const trip = (id: string) => ({ id, tripName: id }) as unknown as FeaturedTrip;
  let service: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    TestBed.configureTestingModule({ providers: [provideHttpClient(withXhr()), provideHttpClientTesting()] });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'useMocks', 'get').mockReturnValue(false);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    http.verify();
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  });

  it('serves a sessionStorage entry without HTTP', () => {
    sessionStorage.setItem(KEY, JSON.stringify([trip('a')]));
    let got: FeaturedTrip[] = [];
    service.getFeatured().subscribe(r => (got = r));
    expect(got.map(t => t.id)).toEqual(['a']);
    http.expectNone(r => r.url.endsWith('/featured'));
  });

  it('writes the network result to sessionStorage, never localStorage', () => {
    service.getFeatured().subscribe();
    http.expectOne(r => r.url.endsWith('/featured')).flush([trip('b')]);
    expect(JSON.parse(sessionStorage.getItem(KEY)!).map((t: FeaturedTrip) => t.id)).toEqual(['b']);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('removes a leftover 24 h localStorage entry and does not serve it', () => {
    localStorage.setItem(KEY, JSON.stringify({ data: [trip('old')], ts: Date.now() }));
    let got: FeaturedTrip[] = [];
    service.getFeatured().subscribe(r => (got = r));
    expect(localStorage.getItem(KEY)).toBeNull();
    http.expectOne(r => r.url.endsWith('/featured')).flush([trip('new')]);
    expect(got.map(t => t.id)).toEqual(['new']);
  });

  it('still serves the session cache when the localStorage cleanup throws', () => {
    sessionStorage.setItem(KEY, JSON.stringify([trip('a')]));
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    let got: FeaturedTrip[] = [];
    service.getFeatured().subscribe(r => (got = r));
    expect(got.map(t => t.id)).toEqual(['a']);
    http.expectNone(r => r.url.endsWith('/featured'));
  });

  it('falls through to the network when storage throws', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    let got: FeaturedTrip[] = [];
    service.getFeatured().subscribe(r => (got = r));
    http.expectOne(r => r.url.endsWith('/featured')).flush([trip('c')]);
    expect(got.map(t => t.id)).toEqual(['c']);
  });
});
