import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FeedPlanCardComponent } from './feed-plan-card.component';
import { TripMapComponent, TripMapCity } from '../../../shared/trip-map/trip-map.component';
import { AuthService } from '../../../core/auth/auth.service';
import { AuthModalService } from '../../../core/auth/auth-modal.service';
import { FavoritesService } from '../../../core/favorites/favorites.service';
import { ToastService } from '../../../core/ui/toast.service';
import { LocaleService } from '../../../core/i18n/locale.service';
import { FeedPlan } from '../../../core/models/feed-plan.model';

jest.mock('../../../data/attractions.data', () => ({
  findCuratedAttraction: (_c: string, id: string) => ({
    id, name: `Name ${id}`, type: 'Histórico', category: 'poi', active: true, icon: '🏛️', bg: '#E8F0FD',
    rating: 4.5, estimatedMinutes: 60, imageUrl: `https://img/${id}.jpg`,
  }),
  getAttractions: () => [],
}));

@Component({ selector: 'app-trip-map', template: '' })
class TripMapStub {
  readonly cities = input.required<TripMapCity[]>();
  readonly interactive = input(true);
  readonly showFlightPath = input(true);
  readonly showLabels = input(true);
}

const planWith = (n: number): FeedPlan => ({
  id: 'p1', tripName: 'Roma y Florencia', ownerName: 'Camila', createdAt: '2026-09-01T00:00:00Z', favoriteCount: 12,
  stops: [
    { cityId: 'paris', checkIn: '01/07/2026', checkOut: '03/07/2026',
      selectedAttractions: Array.from({ length: n }, (_, i) => ({ attractionId: `paris_${i}`, startTime: null, endTime: null })) },
  ],
});

describe('FeedPlanCardComponent', () => {
  let fixture: ComponentFixture<FeedPlanCardComponent>;
  let auth: { isLoggedIn: jest.Mock };
  let authModal: { openLogin: jest.Mock };
  let favorites: { isFavorited: jest.Mock; toggle: jest.Mock; loadFavorites: jest.Mock };
  let toast: { show: jest.Mock };

  const create = (plan: FeedPlan, active = false) => {
    fixture = TestBed.createComponent(FeedPlanCardComponent);
    fixture.componentRef.setInput('plan', plan);
    fixture.componentRef.setInput('active', active);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const activePane = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('.feed-pane')).findIndex(p => p.classList.contains('active'));

  beforeEach(() => {
    jest.useFakeTimers();
    auth = { isLoggedIn: jest.fn(() => false) };
    authModal = { openLogin: jest.fn() };
    favorites = { isFavorited: jest.fn(() => false), toggle: jest.fn(), loadFavorites: jest.fn() };
    toast = { show: jest.fn() };
    TestBed.configureTestingModule({
      imports: [FeedPlanCardComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: AuthModalService, useValue: authModal },
        { provide: FavoritesService, useValue: favorites },
        { provide: ToastService, useValue: toast },
        { provide: LocaleService, useValue: { current: () => 'es-CL' } },
      ],
    });
    TestBed.overrideComponent(FeedPlanCardComponent, { remove: { imports: [TripMapComponent] }, add: { imports: [TripMapStub] } });
  });
  afterEach(() => jest.useRealTimers());

  it('page 0 is the map, fed the plan cities non-interactively; slides follow', () => {
    const el = create(planWith(3));
    expect(el.querySelectorAll('.feed-pane')).toHaveLength(4);            // map + 3 slides
    const map = fixture.debugElement.query(By.directive(TripMapStub)).componentInstance as TripMapStub;
    expect(map.cities()).toEqual([{ cityId: 'paris' }]);
    expect(map.interactive()).toBe(false);
    expect(activePane(el)).toBe(0);
  });

  it('next/prev buttons move between pages and wrap around', () => {
    const el = create(planWith(2));                                       // 3 pages
    const next = el.querySelector('.feed-nav-next') as HTMLButtonElement;
    const prev = el.querySelector('.feed-nav-prev') as HTMLButtonElement;
    next.click(); fixture.detectChanges(); expect(activePane(el)).toBe(1);
    next.click(); next.click(); fixture.detectChanges(); expect(activePane(el)).toBe(0);   // wrapped
    prev.click(); fixture.detectChanges(); expect(activePane(el)).toBe(2);                 // wrapped back
  });

  it('supports ArrowRight/ArrowLeft and a horizontal swipe', () => {
    const el = create(planWith(2));
    const card = el.querySelector('.feed-card') as HTMLElement;
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); fixture.detectChanges();
    expect(activePane(el)).toBe(1);
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); fixture.detectChanges();
    expect(activePane(el)).toBe(0);
    card.dispatchEvent(new MouseEvent('pointerdown', { clientX: 200 }));
    card.dispatchEvent(new MouseEvent('pointerup',   { clientX: 100 })); fixture.detectChanges();
    expect(activePane(el)).toBe(1);                                       // swipe left = next
  });

  it('auto-advances every 2.5 s only while active', () => {
    const el = create(planWith(2), true);
    jest.advanceTimersByTime(2499); fixture.detectChanges();
    expect(activePane(el)).toBe(0);                                       // not before 2.5 s
    jest.advanceTimersByTime(1); fixture.detectChanges();
    expect(activePane(el)).toBe(1);
    jest.advanceTimersByTime(2500); fixture.detectChanges();
    expect(activePane(el)).toBe(2);                                       // each page stays 2.5 s
    fixture.componentRef.setInput('active', false); fixture.detectChanges();
    jest.advanceTimersByTime(15000); fixture.detectChanges();
    expect(activePane(el)).toBe(2);                                       // stopped
  });

  it('does NOT pause on hover (a resting cursor must not stop the auto-advance), but pauses while the pointer is held down', () => {
    const el = create(planWith(2), true);
    const card = el.querySelector('.feed-card') as HTMLElement;
    card.dispatchEvent(new MouseEvent('pointerenter')); fixture.detectChanges();
    jest.advanceTimersByTime(2500); fixture.detectChanges();
    expect(activePane(el)).toBe(1);                                       // still advancing while hovered
    card.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100 })); fixture.detectChanges();
    jest.advanceTimersByTime(10000); fixture.detectChanges();
    expect(activePane(el)).toBe(1);                                       // held = paused
    card.dispatchEvent(new MouseEvent('pointerup', { clientX: 100 })); fixture.detectChanges();
    jest.advanceTimersByTime(2500); fixture.detectChanges();
    expect(activePane(el)).toBe(2);                                       // released = resumes
  });

  it('lays panes out on a horizontal strip: current at 0, neighbours one step left/right, wrapping', () => {
    const el = create(planWith(2));                                       // 3 pages: map, s1, s2
    const offs = () => Array.from(el.querySelectorAll('.feed-pane')).map(p => (p as HTMLElement).style.getPropertyValue('--feed-off'));
    expect(offs()).toEqual(['0', '1', '-1']);                             // s2 is the wrapped "previous" of the map
    (el.querySelector('.feed-nav-next') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(offs()).toEqual(['-1', '0', '1']);
    (el.querySelector('.feed-nav-next') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(offs()).toEqual(['1', '-1', '0']);                             // map re-enters from the right
  });

  it('a manual page change restarts the 2.5 s timer so the new page still gets a full 2.5 s', () => {
    const el = create(planWith(3), true);
    jest.advanceTimersByTime(2000); fixture.detectChanges();
    (el.querySelector('.feed-nav-next') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(activePane(el)).toBe(1);
    jest.advanceTimersByTime(2499); fixture.detectChanges();
    expect(activePane(el)).toBe(1);
    jest.advanceTimersByTime(1); fixture.detectChanges();
    expect(activePane(el)).toBe(2);
  });

  it('a plan with no attractions is map-only (no nav controls)', () => {
    const el = create(planWith(0), true);
    expect(el.querySelectorAll('.feed-pane')).toHaveLength(1);
    expect(el.querySelector('.feed-nav')).toBeNull();
    jest.advanceTimersByTime(20000); fixture.detectChanges();
    expect(activePane(el)).toBe(0);
  });

  it('renders <img> only for pages within ±1 (circularly) of the current page', () => {
    const el = create(planWith(5));                                       // pages 0..5, currently 0
    expect(el.querySelectorAll('img.feed-photo')).toHaveLength(2);        // pages 1 and 5 (5 = the map's circular neighbour, so the wrap slide isn't blank)
  });

  it('keeps a slide photo once it has been near the current page', () => {
    const el = create(planWith(5));
    (el.querySelector('.feed-nav-next') as HTMLButtonElement).click(); fixture.detectChanges();   // page 1
    (el.querySelector('.feed-nav-next') as HTMLButtonElement).click(); fixture.detectChanges();   // page 2
    (el.querySelector('.feed-nav-prev') as HTMLButtonElement).click(); fixture.detectChanges();
    (el.querySelector('.feed-nav-prev') as HTMLButtonElement).click(); fixture.detectChanges();   // back to 0
    expect(el.querySelectorAll('img.feed-photo')).toHaveLength(4);        // pages 1, 2, 3 (seen) and 5
  });

  it('♥ when anonymous opens the login modal and does NOT toggle, even after login', () => {
    const el = create(planWith(1));
    (el.querySelector('.feed-heart') as HTMLButtonElement).click();
    expect(authModal.openLogin).toHaveBeenCalledTimes(1);
    expect(favorites.toggle).not.toHaveBeenCalled();
    const afterLogin = authModal.openLogin.mock.calls[0][0] as () => void;
    afterLogin();
    expect(favorites.toggle).not.toHaveBeenCalled();
    expect(favorites.loadFavorites).toHaveBeenCalled();
  });

  it('♥ when logged in toggles with tripMeta and shows the server count', () => {
    auth.isLoggedIn.mockReturnValue(true);
    favorites.toggle.mockImplementation((_id: string, ok: (r: { favorited: boolean; favoriteCount: number }) => void) =>
      ok({ favorited: true, favoriteCount: 42 }));
    const el = create(planWith(1));
    expect((el.querySelector('.feed-heart-count') as HTMLElement).textContent).toContain('12');
    (el.querySelector('.feed-heart') as HTMLButtonElement).click(); fixture.detectChanges();
    const args = favorites.toggle.mock.calls[0];
    expect(args[0]).toBe('p1');
    expect(args[3]).toMatchObject({ tripName: 'Roma y Florencia', ownerName: 'Camila', transits: [], favoriteCount: 12 });
    expect((el.querySelector('.feed-heart-count') as HTMLElement).textContent).toContain('42');
  });

  it('♥ error shows a toast', () => {
    auth.isLoggedIn.mockReturnValue(true);
    favorites.toggle.mockImplementation((_id: string, _ok: unknown, err: () => void) => err());
    const el = create(planWith(1));
    (el.querySelector('.feed-heart') as HTMLButtonElement).click();
    expect(toast.show).toHaveBeenCalled();
  });

  it('keeps the space between "por" and the owner link (no whitespace collapse)', () => {
    const el = create(planWith(1));
    const owner = el.querySelector('.feed-owner') as HTMLElement;
    expect(owner.textContent).toMatch(/por\s+Camila/);             // "porCamila" would mean the space collapsed
  });

  it('"Ver plan completo" is a real link to the shared plan', () => {
    const plan = planWith(1);
    create(plan);
    const a: HTMLAnchorElement = fixture.nativeElement.querySelector('a.feed-view-plan');
    expect(a).not.toBeNull();
    expect(a.getAttribute('href')).toBe(`/shared/${plan.id}`);
  });
});
