import { Injectable, inject, Inject, Optional } from '@angular/core';
import { ItineraryExportBody } from '../models/itinerary-export.model';
import { HttpClient, HttpHeaders, HttpParams, HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, from, of, timer, throwError, delay } from 'rxjs';
import { switchMap, tap, first, map, catchError, shareReplay } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { Trip, FavoritedTrip, Collaborator, PendingCollaboratorInvite, CostEstimate, FxRates, DEFAULT_COST_SETTINGS } from '../models/trip.model';
import { Comment, StepComment, StepCommentAddResult } from '../models/comment.model';
import { WeatherDay } from '../models/weather.model';
import { PlanTripRequest, PlanTripResponse, SuggestTripsResponse, CityCatalog, CatalogEntry, SuggestCityAttractionsResponse, SuggestionScheduleEntry, SuggestionDeparture, CompanionSuggestion, CompanionStatusResponse, AiPlanKickoffResponse, AiPlanStatusResponse, AiPlanHistoryItem, AiPlanResultData, FirstPlanRequest, FirstPlanResult } from '../models/ai.model';
import { KarmaPackage, CreateOrderResponse, CaptureOrderResponse, CreateMpPreferenceResponse, MpPurchaseStatusResponse } from '../models/karma-purchase.model';
import { KarmaEvent, KarmaEventsPage } from '../models/karma-event.model';
import { SharedTrip, SharedTripsService } from '../shared-trips/shared-trips.service';
import { FeaturedTrip, AppStats } from '../models/featured-trip.model';
import { AppNotification, NotificationStatus } from '../models/notification.model';
import { HighlightType, HighlightStatus } from '../models/highlight.model';
import { FeedPage } from '../models/feed-plan.model';
import { PublicProfile } from '../models/public-profile.model';
import { SeoCityPlan } from '../models/seo-city-plan.model';
import { TrophiesResponse } from '../models/trophy.model';
import { MyRankings, WeeklyRankings } from '../models/ranking.model';
import { FinishRunBody, FinishRunResponse } from '../models/game.model';
import { santiagoWeekStart } from '../rankings/week-start.util';
import { MOCK_TRIPS } from '../../mock/trips.mock';
import { MOCK_COMMENTS } from '../../mock/comments.mock';
import { mockFeedPage } from './feed.mock';
import { mockPublicProfile } from './public-profile.mock';
import { mockMyRankings, mockWeeklyRankings } from '../rankings/rankings.mock';
import { AttractionCatalogService } from '../ai/attraction-catalog.service';
import { citiesPlanOption } from '../ai/cities-plan-option.util';
import { AnonymousIdService } from '../anonymous-id/anonymous-id.service';
import { Inviter, ReferralSummary } from '../models/referral.model';

const MOCK_KARMA_PACKAGES: KarmaPackage[] = [
  { id: 'karma_10',  karma: 10,  price: '0.99', currency: 'USD', label: '10 Karma',  prices: { USD: '0.99', CLP: '900'  } },
  { id: 'karma_25',  karma: 25,  price: '1.99', currency: 'USD', label: '25 Karma',  prices: { USD: '1.99', CLP: '1800' } },
  { id: 'karma_50',  karma: 50,  price: '3.99', currency: 'USD', label: '50 Karma',  prices: { USD: '3.99', CLP: '3600' } },
  { id: 'karma_100', karma: 100, price: '6.99', currency: 'USD', label: '100 Karma', prices: { USD: '6.99', CLP: '6300' } },
];
/** Mock-mode trophies so the profile shelf (and the E2E spec) has something to render. */
const MOCK_TROPHIES: TrophiesResponse = {
  earned: [
    { type: 'ai_plans',     tier: 'bronze', earnedAt: '2026-10-01T12:00:00.000Z' },
    { type: 'ai_plans',     tier: 'silver', earnedAt: '2026-10-05T12:00:00.000Z' },
    { type: 'publish_plan', tier: 'single', earnedAt: '2026-10-02T12:00:00.000Z' },
  ],
  progress: { ai_plans: 12, publish_plan: 1, comments: 7 },
};

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly sharedTripsService = inject(SharedTripsService);
  private readonly catalog = inject(AttractionCatalogService);
  private readonly anonymousId = inject(AnonymousIdService);

  constructor(@Optional() @Inject('ENV') private injectedEnv: typeof environment | null) {}

  private get env(): typeof environment { return (this.injectedEnv ?? environment) as typeof environment; }

  private get useMocks(): boolean { return this.env.useMocks; }
  private get base(): string { return this.env.apiUrl; }

  /**
   * Emits after a call that may have changed the Token balance: /ai/suggest (success, or failure: the server
   * refunds it), the /ai/plan kickoff, POST /trips.
   * KarmaService re-fetches the balance on it, so the header updates without a reload.
   */
  readonly karmaCharged$ = new Subject<void>();

  getTrips(): Observable<Trip[]> {
    if (this.useMocks) return of([...MOCK_TRIPS]);
    return this.http.get<Trip[]>(`${this.base}/trips`);
  }

  saveTrip(trip: Omit<Trip, 'id'>): Observable<Trip> {
    if (this.useMocks) return of({ id: `mock-${Date.now()}`, ...trip });
    return this.http.post<Trip>(`${this.base}/trips`, trip).pipe(tap(() => this.karmaCharged$.next()));
  }

  updateTrip(id: string, trip: Partial<Trip>): Observable<Trip> {
    if (this.useMocks) return of({ id, title: '', stops: [], ...trip });
    return this.http.put<Trip>(`${this.base}/trips/${id}`, trip);
  }

  getCommentsBatch(attractionIds: string[]): Observable<Record<string, Comment[]>> {
    if (this.useMocks) {
      const result: Record<string, Comment[]> = {};
      for (const id of attractionIds) result[id] = MOCK_COMMENTS[id] ?? [];
      return of(result);
    }
    return this.http.get<Record<string, Comment[]>>(
      `${this.base}/comments?ids=${attractionIds.join(',')}`,
    );
  }

  // Auth interceptor automatically attaches the Bearer token for logged-in users.
  addComment(comment: Omit<Comment, 'id'>): Observable<Comment> {
    if (this.useMocks) return of({ id: `mock-c-${Date.now()}`, ...comment });
    return this.http.post<Comment>(`${this.base}/comments/${comment.attractionId}`, comment);
  }

  getKarma(email: string): Observable<{ karma: number }> {
    if (this.useMocks) {
      const key = `tb_karma_${email}`;
      const stored = localStorage.getItem(key);
      const karma = stored !== null ? parseInt(stored, 10) : 10;
      if (stored === null) localStorage.setItem(key, '10');
      return of({ karma });
    }
    return this.http.get<{ karma: number }>(`${this.base}/karma`);
  }

  deleteTrip(id: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.delete<void>(`${this.base}/trips/${id}`);
  }

  /** Explicit calculation only (save or "Calcular precio"). No body; never computed on read. */
  estimateTrip(id: string): Observable<CostEstimate> {
    if (this.useMocks) return of({
      totalUsd: 0, flightsUsd: 0, lodgingUsd: 0, ticketsUsd: 0, groundUsd: 0,
      nights: 0, rooms: 0, ticketCount: 0, unpricedTicketCount: 0, unestimated: [],
      missingOrigin: false, settings: DEFAULT_COST_SETTINGS,
      inputsHash: `mock-${id}`, calculatedAt: new Date().toISOString(),
    });
    return this.http.post<CostEstimate>(`${this.base}/trips/${id}/estimate`, null);
  }

  /** Public; lazily fetched by the backend, so the first call may be slow. */
  getFxRates(): Observable<FxRates> {
    if (this.useMocks) return of({ base: 'USD', rates: { USD: 1 }, fetchedAt: null });
    return this.http.get<FxRates>(`${this.base}/fx/rates`);
  }

  exportItinerary(id: string, body: ItineraryExportBody): Observable<Blob> {
    if (this.useMocks) return of(new Blob());
    return this.http.post(`${this.base}/trips/${id}/itinerary`, body, { responseType: 'blob' });
  }

  // Mock only — karma mutations happen server-side in real mode as a side effect
  // of POST /trips and POST /comments. No PATCH /karma endpoint exists.
  updateKarmaMock(email: string, delta: number): void {
    const key = `tb_karma_${email}`;
    const current = parseInt(localStorage.getItem(key) ?? '10', 10);
    localStorage.setItem(key, String(current + delta));
  }

  getKarmaEvents(email: string, cursor: string | null, limit = 20): Observable<KarmaEventsPage> {
    if (this.useMocks) {
      const key = `tb_karma_events_${email}`;
      const all: KarmaEvent[] = JSON.parse(localStorage.getItem(key) ?? '[]');
      const startIndex = cursor ? all.findIndex(e => e.eventId === cursor) + 1 : 0;
      const page = all.slice(startIndex, startIndex + limit + 1);
      const hasMore = page.length > limit;
      const events = hasMore ? page.slice(0, limit) : page;
      const nextCursor = hasMore ? events[events.length - 1].eventId : null;
      return of({ events, nextCursor });
    }
    let params = new HttpParams().set('limit', String(limit));
    if (cursor) params = params.set('cursor', cursor);
    return this.http.get<KarmaEventsPage>(`${this.base}/karma/events`, { params });
  }

  /** `cityIds` = cities mode (F79): only those cities go in cityIndex (ADR 0010) and the server builds the destination text. */
  suggestTrips(preferences: string, duration?: number, budget?: string, planSessionId?: string, cityIds?: string[]): Observable<SuggestTripsResponse> {
    if (this.useMocks) {
      return of({
        options: [
          { id: 1, title: 'Clásicos de Europa', summary: 'París, Roma y Barcelona en un viaje lleno de arte, historia y gastronomía.', highlights: ['París, Francia', 'Roma, Italia', 'Barcelona, España'], cityIds: ['paris', 'rome', 'barcelona'] },
          { id: 2, title: 'Asia Oriental',       summary: 'Tokio, Kioto y Seúl: tradición y modernidad en perfecta armonía.',          highlights: ['Tokio, Japón',   'Kioto, Japón',   'Seúl, Corea del Sur'], cityIds: ['tokyo', 'kyoto', 'seoul'] },
        ],
      });
    }
    const citiesMode = !!cityIds?.length;
    return from(this.catalog.getCityIndex()).pipe(
      switchMap(index => {
        const cityIndex = citiesMode ? index.filter(c => cityIds!.includes(c.id)) : index;
        return this.http.post<SuggestTripsResponse>(`${this.base}/ai/suggest`, {
          // Cities mode with no interest chips has no preferences text: omit it (optional there, §5.1).
          preferences: preferences || undefined, duration, budget, cityIndex, planSessionId, ...(citiesMode ? { cityIds } : {}),
        });
      }),
      tap({ next: () => this.karmaCharged$.next(), error: () => this.karmaCharged$.next() }),
    );
  }

  /** POST /ai/first-plan (contracts §5.5): free one-step first run; the backend job saves the trip, polled like /ai/plan. */
  firstPlan(req: FirstPlanRequest): Observable<FirstPlanResult> {
    if (this.useMocks) {
      const city = req.cities[0];
      return of({
        title:    `Viaje a ${req.cities.map(c => c.name).join(', ')}`,
        stops:    [{ stopId: `mock-first-stop-${city.id}`, cityId: city.id, checkIn: '01/07/2026', checkOut: '05/07/2026', selectedAttractions: [{ entryId: `mock-first-${city.id}-0`, attractionId: `${city.id}_0`, startTime: '09:00' }] }],
        transits: [],
        tripId:   'mock-first-trip',
      }).pipe(delay(300));
    }
    const ids = req.cities.map(c => c.id);
    return from(this.catalog.getCityCatalog(ids)).pipe(
      switchMap(cityCatalog => this.http.post<AiPlanKickoffResponse>(`${this.base}/ai/first-plan`, { ...req, cityCatalog })),
      switchMap(({ requestId }) => this.pollAiPlanStatus(requestId)),
      map(r => {
        if (!r.tripId) throw { error: { error: 'first_plan_not_saved' } };
        return r as FirstPlanResult;
      }),
    );
  }

  shareTrip(tripId: string): Observable<{ shareId: string }> {
    if (this.useMocks) return of({ shareId: crypto.randomUUID() });
    return this.http.post<{ shareId: string }>(`${this.base}/trips/${tripId}/share`, {});
  }

  /** DELETE /trips/:id/share (§2.6b) — idempotent; old links stay dead. */
  unshareTrip(tripId: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.delete<void>(`${this.base}/trips/${tripId}/share`);
  }

  getSharedTrip(shareId: string): Observable<SharedTrip> {
    if (this.useMocks) {
      const trip = this.sharedTripsService.getTrip(shareId);
      return trip ? of(trip) : new Observable(s => s.error({ status: 404 }));
    }
    return this.http.get<SharedTrip>(`${this.base}/shared/${shareId}`);
  }

  getStepComments(shareId: string): Observable<Record<string, StepComment[]>> {
    if (this.useMocks) return of({});
    return this.http.get<Record<string, StepComment[]>>(
      `${this.base}/shared/${shareId}/comments`,
    );
  }

  addStepComment(shareId: string, stepKey: string, text: string): Observable<StepCommentAddResult> {
    if (this.useMocks) {
      const comment: StepComment = {
        id: `mock-${Date.now()}`, stepKey, authorName: 'Tú',
        text, createdAt: new Date().toISOString(),
      };
      return of({ comment, karmaAwarded: false });
    }
    return this.http.post<StepCommentAddResult>(
      `${this.base}/shared/${shareId}/comments/${encodeURIComponent(stepKey)}`,
      { text },
    );
  }

  searchSharedTrips(query: string): Observable<SharedTrip[]> {
    if (this.useMocks) return of(this.sharedTripsService.search(query));
    return this.http.get<SharedTrip[]>(`${this.base}/shared?q=${encodeURIComponent(query)}`);
  }
  private static readonly AI_PLAN_POLL_INTERVAL_MS = 15000;

  planTrip(req: PlanTripRequest): Observable<PlanTripResponse> {
    if (this.useMocks) {
      return of({
        title:    req.selectedOption?.title ?? citiesPlanOption(req.cities!, req.duration!).title,
        stops:    [{ stopId: 'mock-ai-stop-paris', cityId: 'paris', checkIn: '01/07/2026', checkOut: '05/07/2026', selectedAttractions: [{ entryId: 'mock-ai-paris-att-0', attractionId: 'paris_0', startTime: '09:00' }] }],
        transits: [],
        // No changeInfo in mock mode — component handles undefined gracefully
      });
    }
    // Only the selected option's own cities are sent — not the whole WORLD_CITIES
    // catalog. Missing cityIds (older session, or the model omitted them) degrade
    // to no catalog at all; the backend's own "unlisted city" fallback covers it.
    const cityIds = req.flow === 'simple' ? req.cities?.map(c => c.id) : req.selectedOption?.cityIds;
    const catalog$: Observable<CityCatalog | undefined> = cityIds && cityIds.length > 0
      ? from(this.catalog.getCityCatalog(cityIds))
      : of(undefined);

    return catalog$.pipe(
      switchMap(cityCatalog => this.http.post<AiPlanKickoffResponse>(
        `${this.base}/ai/plan`,
        { ...req, cityCatalog },
      )),
      tap(() => this.karmaCharged$.next()), // charged at kickoff, not when the job finishes
      switchMap(({ requestId }) => this.pollAiPlanStatus(requestId)),
    );
  }

  /**
   * Polls GET /ai/plan/:requestId/status every AI_PLAN_POLL_INTERVAL_MS until
   * the job is no longer 'pending'. A fast job resolves after one or two
   * ticks — visually identical to the old single-request flow. The caller
   * (AiPlanningComponent) layers its own "taking long" (AI_PLAN_LONG_WAIT_MS) UI timer on top of
   * the subscription; this method only knows about polling, not about UX timing.
   */
  private pollAiPlanStatus(requestId: string): Observable<PlanTripResponse & { tripId?: string }> {
    return timer(0, ApiService.AI_PLAN_POLL_INTERVAL_MS).pipe(
      switchMap(() => this.http.get<AiPlanStatusResponse>(`${this.base}/ai/plan/${requestId}/status`)),
      first(r => r.status !== 'pending'),
      map(r => {
        if (r.status === 'failed') {
          throw { error: { error: r.error ?? 'Error al generar el plan' } };
        }
        // tripId only for first-run rows (§5.2.1); kept off normal plans so it never leaks into a generated Trip.
        return { ...(r.result as AiPlanResultData), changeInfo: r.changeInfo, requestId, ...(r.tripId ? { tripId: r.tripId } : {}) } as PlanTripResponse;
      }),
    );
  }

  getAiPlanHistory(): Observable<AiPlanHistoryItem[]> {
    if (this.useMocks) return of([]);
    return this.http.get<AiPlanHistoryItem[]>(`${this.base}/ai/plan/history`);
  }

  /** Deletes one ai_plan_requests row — called by AiPlanningComponent.save() right after a successful save, and by MyTripsComponent's "Descartar" button on a failed card. */
  deleteAiPlanHistoryItem(requestId: string): Observable<void> {
    if (this.useMocks) return of(void 0);
    return this.http.delete<void>(`${this.base}/ai/plan/${requestId}`);
  }

  suggestCityAttractions(
    cityId: string,
    checkIn: string,
    checkOut: string,
    existingAttractionIds: string[],
    cityCatalog: CatalogEntry[],
    isFollowUp = false,
    existingSchedule: SuggestionScheduleEntry[] = [],
    departureTimes: SuggestionDeparture[] = [],
    tripId?: string,
  ): Observable<SuggestCityAttractionsResponse> {
    if (this.useMocks) {
      const candidates = cityCatalog.filter(c => !existingAttractionIds.includes(c.id)).slice(0, 3);
      const reasons = [
        'Ideal para complementar tu día en la ciudad.',
        'Una parada corta que no te sacará mucho de tu ruta.',
        'Muy bien evaluada por otros viajeros.',
      ];
      return of({
        suggestions: candidates.map((c, i) => ({
          attractionId: c.id,
          date: checkIn,
          startTime: `${String(10 + i * 2).padStart(2, '0')}:00`,
          endTime:   `${String(11 + i * 2).padStart(2, '0')}:00`,
          reason: reasons[i] ?? 'Una gran opción para tu itinerario.',
        })),
      });
    }
    return this.http.post<SuggestCityAttractionsResponse>(`${this.base}/ai/suggest-attractions`, {
      cityId, checkIn, checkOut, existingAttractionIds, cityCatalog, isFollowUp, existingSchedule, departureTimes,
      tripId,
    });
  }

  suggestCompanion(
    cityId: string,
    addedAttractionId: string,
    checkIn: string,
    checkOut: string,
    existingAttractionIds: string[],
    cityCatalog: CatalogEntry[],
    existingSchedule: SuggestionScheduleEntry[] = [],
    departureTimes: SuggestionDeparture[] = [],
  ): Observable<CompanionSuggestion | null> {
    if (this.useMocks) {
      const candidates = cityCatalog.filter(c => c.id !== addedAttractionId && !existingAttractionIds.includes(c.id));
      if (candidates.length === 0 || Math.random() > 0.3) return of(null);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      return of({
        attractionId: pick.id,
        date: checkIn,
        startTime: '11:00',
        endTime: '12:00',
        reason: 'Muchos viajeros visitan esto justo después.',
      });
    }
    return this.http.post<CompanionSuggestion | null>(`${this.base}/ai/suggest-companion`, {
      cityId, addedAttractionId, checkIn, checkOut, existingAttractionIds, cityCatalog, existingSchedule, departureTimes,
    });
  }

  boostCompanion(): Observable<CompanionStatusResponse> {
    if (this.useMocks) return of({ boosted: true, secondsRemaining: 86400 });
    return this.http.post<CompanionStatusResponse>(`${this.base}/companion/boost`, {});
  }

  getCompanionStatus(): Observable<CompanionStatusResponse> {
    if (this.useMocks) return of({ boosted: false, secondsRemaining: 0 });
    return this.http.get<CompanionStatusResponse>(`${this.base}/companion/status`);
  }

  /** Packages are constant per deploy — one request per app session, shared by every modal open. */
  private karmaPackages$: Observable<{ packages: KarmaPackage[] }> | null = null;

  getKarmaPackages(): Observable<{ packages: KarmaPackage[] }> {
    if (this.useMocks) return of({ packages: MOCK_KARMA_PACKAGES });
    return this.karmaPackages$ ??= this.http.get<{ packages: KarmaPackage[] }>(`${this.base}/karma/packages`).pipe(
      catchError(err => { this.karmaPackages$ = null; return throwError(() => err); }),
      shareReplay(1),
    );
  }

  createKarmaOrder(packageId: string): Observable<CreateOrderResponse> {
    if (this.useMocks) return of({ orderID: `mock-${packageId}-${Date.now()}` });
    return this.http.post<CreateOrderResponse>(`${this.base}/karma/purchase/create-order`, { packageId });
  }

  createMpPreference(packageId: string): Observable<CreateMpPreferenceResponse> {
    if (this.useMocks) {
      return of({ preferenceId: `mock-mp-pref-${packageId}-${Date.now()}`, initPoint: '' });
    }
    return this.http.post<CreateMpPreferenceResponse>(`${this.base}/karma/purchase/mp/create-preference`, { packageId });
  }

  getMpPurchaseStatus(purchaseRef: string): Observable<MpPurchaseStatusResponse> {
    if (this.useMocks) {
      // purchaseRef format in mock mode: "mock-mp-pref-<packageId>-<timestamp>"
      const packageId = purchaseRef.replace(/^mock-mp-pref-/, '').replace(/-\d+$/, '');
      const pkg = MOCK_KARMA_PACKAGES.find(p => p.id === packageId) ?? MOCK_KARMA_PACKAGES[0];
      return of({ status: 'completed', karmaAdded: pkg.karma });
    }
    return this.http.get<MpPurchaseStatusResponse>(`${this.base}/karma/purchase/mp/status/${purchaseRef}`);
  }

  /** `source: 'featured'` only labels the backend's first-plan analytics event (contracts §2.7). */
  cloneSharedTrip(shareId: string, source?: 'featured' | 'shared'): Observable<Trip> {
    if (this.useMocks) {
      return of({
        id: crypto.randomUUID(), title: 'Copy of Mock Trip',
        stops: [], transits: [], ownerId: 'mock',
        createdAt: new Date().toISOString(),
      } as Trip);
    }
    const query = source === 'featured' ? '?source=featured' : '';
    return this.http.post<Trip>(`${this.base}/shared/${shareId}/clone${query}`, {});
  }

  cloneOwnTrip(tripId: string): Observable<Trip> {
    if (this.useMocks) {
      return of({
        id: crypto.randomUUID(), title: 'Copy of Mock Trip',
        stops: [], transits: [], ownerId: 'mock',
        createdAt: new Date().toISOString(),
      } as Trip);
    }
    return this.http.post<Trip>(`${this.base}/trips/${tripId}/clone`, {});
  }

  captureKarmaOrder(orderID: string): Observable<CaptureOrderResponse> {
    if (this.useMocks) {
      // orderID format in mock mode: "mock-<packageId>-<timestamp>"
      const packageId = orderID.replace(/^mock-/, '').replace(/-\d+$/, '');
      const pkg = MOCK_KARMA_PACKAGES.find(p => p.id === packageId) ?? MOCK_KARMA_PACKAGES[0];
      return of({ karma: 0, karmaAdded: pkg.karma });
    }
    return this.http.post<CaptureOrderResponse>(
      `${this.base}/karma/purchase/capture-order`,
      { orderID },
    );
  }

  private readonly FEATURED_CACHE_KEY = 'tb:featured:cache';

  /** Cached per tab (sessionStorage): a new visit always sees the current featured plans; one call per visit. */
  getFeatured(): Observable<FeaturedTrip[]> {
    if (this.useMocks) return of([]);

    // ponytail: clears the old 24 h localStorage cache; delete after 2027-01-06.
    try { localStorage.removeItem(this.FEATURED_CACHE_KEY); } catch { /* non-fatal */ }
    try {
      const raw = sessionStorage.getItem(this.FEATURED_CACHE_KEY);
      if (raw) return of(JSON.parse(raw) as FeaturedTrip[]);
    } catch { /* non-fatal — fall through to network */ }

    return this.http.get<FeaturedTrip[]>(`${this.base}/featured`).pipe(
      tap(data => {
        try { sessionStorage.setItem(this.FEATURED_CACHE_KEY, JSON.stringify(data)); }
        catch { /* non-fatal — storage may be full or blocked */ }
      }),
    );
  }

  private readonly STATS_CACHE_KEY = 'tb:stats:cache';
  private readonly STATS_CACHE_TTL = 86_400_000; // 24 h in ms

  getStats(): Observable<AppStats> {
    if (this.useMocks) return of({ cities: 120, users: 1200, plans: 4800 });
    try {
      const raw = localStorage.getItem(this.STATS_CACHE_KEY);
      if (raw) {
        const { data, ts } = JSON.parse(raw) as { data: AppStats; ts: number };
        if (Date.now() - ts < this.STATS_CACHE_TTL) return of(data);
      }
    } catch { /* non-fatal — fall through to network */ }
    return this.http.get<AppStats>(`${this.base}/stats`).pipe(
      tap(data => {
        try {
          localStorage.setItem(this.STATS_CACHE_KEY, JSON.stringify({ data, ts: Date.now() }));
        } catch { /* non-fatal */ }
      }),
    );
  }

  /** Landing feed page. `cursor` null = first page (also how the client "starts again" after the last page). */
  getFeed(cursor: string | null = null, limit = 20): Observable<FeedPage> {
    if (this.useMocks) return of(mockFeedPage(cursor, limit));
    let params = new HttpParams().set('limit', String(limit));
    if (cursor) params = params.set('cursor', cursor);
    return this.http.get<FeedPage>(`${this.base}/feed`, { params });
  }

  getPublicProfile(username: string): Observable<PublicProfile> {
    if (this.useMocks) return of(mockPublicProfile(username));
    return this.http.get<PublicProfile>(`${this.base}/u/${encodeURIComponent(username)}`);
  }

  followUser(username: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/users/${encodeURIComponent(username)}/follow`, {});
  }

  unfollowUser(username: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.delete<void>(`${this.base}/users/${encodeURIComponent(username)}/follow`);
  }

  getFollowingFeed(cursor: string | null = null, limit = 20): Observable<FeedPage> {
    if (this.useMocks) return of(mockFeedPage(cursor, limit));
    let params = new HttpParams().set('limit', String(limit));
    if (cursor) params = params.set('cursor', cursor);
    return this.http.get<FeedPage>(`${this.base}/feed/following`, { params });
  }

  /** Real shared itineraries through a city guide's `cityId` — up to 6, favorites-ranked. */
  getSeoCityPlans(cityId: string): Observable<{ items: SeoCityPlan[] }> {
    if (this.useMocks) return of({ items: [] });
    return this.http.get<{ items: SeoCityPlan[] }>(`${this.base}/seo/city/${encodeURIComponent(cityId)}/plans`);
  }

  toggleFavorite(shareId: string): Observable<{ favorited: boolean; favoriteCount: number }> {
    if (this.useMocks) return of({ favorited: true, favoriteCount: 1 });
    return this.http.post<{ favorited: boolean; favoriteCount: number }>(
      `${this.base}/shared/${shareId}/favorite`,
      {},
    );
  }

  getFavorites(): Observable<FavoritedTrip[]> {
    if (this.useMocks) return of([]);
    return this.http.get<FavoritedTrip[]>(`${this.base}/favorites`);
  }

  /** F28 §21.1: the oldest app version the backend still supports. */
  getMinAppVersion(platform: string): Observable<{ minVersion: string }> {
    return this.http.get<{ minVersion: string }>(`${this.base}/app/min-version`, { params: { platform } });
  }

  /** F81 §19.1: the user's referral code (created on first call) and counts. */
  getMyReferrals(): Observable<ReferralSummary> {
    if (this.useMocks) {
      const d = new Date();
      const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
      const capResetsOn = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`;
      return of({ code: 'ana7k2xq', invitedCount: 3, monthTokens: 30, rewardTokens: 10, monthCap: 100, capResetsOn });
    }
    return this.http.get<ReferralSummary>(`${this.base}/referrals/me`);
  }

  /** F81 §19.2: who owns a referral code, for the sign-up line. 404 for unknown or malformed codes. */
  getInviter(code: string): Observable<Inviter> {
    if (this.useMocks) return of({ username: 'ana', firstName: 'Ana' });
    return this.http.get<Inviter>(`${this.base}/referrals/${encodeURIComponent(code)}`);
  }

  getHighlightStatus(type: HighlightType): Observable<HighlightStatus> {
    if (this.useMocks) return of({ seen: false });
    return this.http.get<HighlightStatus>(`${this.base}/highlights/${type}/status`, {
      headers: this.anonymousIdHeaders(),
    });
  }

  markHighlightSeen(type: HighlightType): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/highlights/${type}/seen`, {}, {
      headers: this.anonymousIdHeaders(),
    });
  }

  markHighlightDismissed(type: HighlightType): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/highlights/${type}/dismiss`, {}, {
      headers: this.anonymousIdHeaders(),
    });
  }

  // Lets the backend recognize a returning anonymous (not-yet-logged-in) visitor
  // individually instead of lumping everyone behind the same IP/NAT together. Harmless to
  // send while logged in too — the backend prioritizes the authenticated user id over this.
  private anonymousIdHeaders(): HttpHeaders {
    return new HttpHeaders({ 'X-Anonymous-Id': this.anonymousId.get() });
  }

  getNotifications(): Observable<{ notifications: AppNotification[] }> {
    if (this.useMocks) return of({ notifications: [] });
    return this.http.get<{ notifications: AppNotification[] }>(`${this.base}/notifications`);
  }

  getNotificationStatus(): Observable<NotificationStatus> {
    if (this.useMocks) return of({ count: 0, muted: false });
    return this.http.get<NotificationStatus>(`${this.base}/notifications/status`);
  }

  markNotificationsRead(): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/notifications/read`, {});
  }

  setNotificationsMuted(muted: boolean): Observable<{ muted: boolean }> {
    if (this.useMocks) return of({ muted });
    return this.http.put<{ muted: boolean }>(`${this.base}/notifications/mute`, { muted });
  }

  // ── Push devices (F28, contracts §21.2 / §21.3) ──────────────
  registerPushDevice(token: string, platform: 'android' | 'ios' | 'web'): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/push/devices`, { token, platform });
  }

  removePushDevice(token: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.delete<void>(`${this.base}/push/devices`, { body: { token } });
  }

  // ── Trophies (Feature 69) ────────────────────────────────────
  getTrophies(): Observable<TrophiesResponse> {
    if (this.useMocks) return of(MOCK_TROPHIES);
    return this.http.get<TrophiesResponse>(`${this.base}/trophies`);
  }

  reportShare(shareId: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/trophies/share/${encodeURIComponent(shareId)}`, null);
  }

  getRankings(): Observable<WeeklyRankings> {
    if (this.useMocks) return of(mockWeeklyRankings());
    return this.http.get<WeeklyRankings>(`${this.base}/rankings`);
  }

  getMyRankings(): Observable<MyRankings> {
    if (this.useMocks) return of(mockMyRankings());
    return this.http.get<MyRankings>(`${this.base}/rankings/me`);
  }

  startGameRun(): Observable<{ runId: string }> {
    if (this.useMocks) return of({ runId: crypto.randomUUID() });
    return this.http.post<{ runId: string }>(`${this.base}/game/runs`, null);
  }

  finishGameRun(runId: string, body: FinishRunBody): Observable<FinishRunResponse> {
    if (this.useMocks) {
      let best = 0;
      try { best = Number(localStorage.getItem('tb_game_mock_best')) || 0; } catch { /* no storage */ }
      const newRecord = body.score > best;
      if (newRecord) { try { localStorage.setItem('tb_game_mock_best', String(body.score)); } catch { /* no storage */ } }
      return of({ score: body.score, weeklyBest: Math.max(best, body.score), newRecord, weekStart: santiagoWeekStart() });
    }
    return this.http.post<FinishRunResponse>(`${this.base}/game/runs/${encodeURIComponent(runId)}/finish`, body);
  }

  inviteCollaborator(tripId: string, email: string): Observable<Collaborator> {
    if (this.useMocks) {
      return of({ userId: `mock-user-${Date.now()}`, name: 'Mock Collaborator', email, invitedAt: new Date().toISOString(), acceptedAt: null });
    }
    return this.http.post<Collaborator>(`${this.base}/trips/${tripId}/collaborators`, { email });
  }

  acceptCollaboratorInvite(tripId: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.post<void>(`${this.base}/trips/${tripId}/collaborators/accept`, {});
  }

  removeCollaborator(tripId: string, userId: string): Observable<void> {
    if (this.useMocks) return of(undefined);
    return this.http.delete<void>(`${this.base}/trips/${tripId}/collaborators/${userId}`);
  }

  getCollaborators(tripId: string): Observable<Collaborator[]> {
    if (this.useMocks) return of([]);
    return this.http.get<Collaborator[]>(`${this.base}/trips/${tripId}/collaborators`);
  }

  getPendingInvites(): Observable<PendingCollaboratorInvite[]> {
    if (this.useMocks) return of([]);
    return this.http.get<PendingCollaboratorInvite[]>(`${this.base}/trips/invites`);
  }

  getWeather(
    cityId: string,
    checkIn: string,
    checkOut: string,
    ifNoneMatch?: string,
  ): Observable<{ status: number; days: WeatherDay[] | null; etag: string | null }> {
    if (this.useMocks) {
      return of({
        status: 200,
        etag: 'mock-etag',
        days: this.mockWeatherDays(checkIn, checkOut),
      });
    }

    const params = new HttpParams().set('cityId', cityId).set('checkIn', checkIn).set('checkOut', checkOut);
    const headers = ifNoneMatch ? new HttpHeaders({ 'If-None-Match': ifNoneMatch }) : undefined;

    return this.http
      .get<{ days: WeatherDay[] }>(`${this.base}/weather`, { params, headers, observe: 'response' })
      .pipe(
        map(res => ({ status: res.status, days: res.body?.days ?? null, etag: res.headers.get('ETag') })),
        catchError((err: HttpErrorResponse) => {
          // Angular's HttpClient routes any non-2xx status, 304 included, through
          // the error channel — fold a real 304 back into a normal return value
          // so WeatherService (Task 11) never has to special-case HttpErrorResponse.
          if (err.status === 304) return of({ status: 304, days: null, etag: ifNoneMatch ?? null });
          return throwError(() => err);
        }),
      );
  }

  /** Mock-mode stand-in for the real backend's day-by-day weather response: builds
   *  one WeatherDay per calendar day from checkIn to checkOut inclusive (both
   *  dd/mm/yyyy), classifying each day 'forecast' if it falls within
   *  [today, today+15] and 'historic' otherwise — mirroring the real backend's own
   *  16-day forecast-horizon rule (see docs/superpowers/plans/2026-08-30-weather-forecast.md).
   *  Without this, useMocks dev/e2e runs could never exercise the historic/
   *  grayscale chip styling since every mock day used to be a hardcoded 'forecast'. */
  private mockWeatherDays(checkIn: string, checkOut: string): WeatherDay[] {
    const parseDMY = (dmy: string): Date => {
      const [d, m, y] = dmy.split('/').map(Number);
      return new Date(y, m - 1, d);
    };
    const formatDMY = (date: Date): string =>
      `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;

    const start = parseDMY(checkIn);
    const end = parseDMY(checkOut);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const horizonEnd = new Date(today);
    horizonEnd.setDate(horizonEnd.getDate() + 15);

    const days: WeatherDay[] = [];
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const isForecast = d >= today && d <= horizonEnd;
      days.push({
        date: formatDMY(d),
        type: isForecast ? 'forecast' : 'historic',
        tempMaxC: 22,
        tempMinC: 13,
        weatherCode: isForecast ? 1 : 61,
      });
    }
    return days;
  }
}
