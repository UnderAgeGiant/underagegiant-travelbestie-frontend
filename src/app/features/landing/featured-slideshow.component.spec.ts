import { signal } from '@angular/core';
const mockPageLoaded = signal(true);
jest.mock('../../core/utils/after-page-load.util', () => ({ belowFoldReady: () => mockPageLoaded, markHeroPending: jest.fn(), markHeroSettled: jest.fn() }));
beforeEach(() => mockPageLoaded.set(true));
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { FeaturedSlideshowComponent } from './featured-slideshow.component';
import { FeaturedTrip } from '../../core/models/featured-trip.model';
import { ApiService } from '../../core/api/api.service';
import { Subject } from 'rxjs';

const TRIP: FeaturedTrip = {
  id: 'share-1', tripName: 'Roma en 5 días', ownerName: 'Ana', ownerEmail: 'a@b.com',
  createdAt: '2026-07-01T00:00:00Z', planId: 'plan-1', transits: [],
  stops: [{ cityId: 'rome', checkIn: '01/06/2026', checkOut: '05/06/2026', selectedAttractions: [] }],
};

describe('FeaturedSlideshowComponent — "Destacado" badge', () => {
  let fixture: ComponentFixture<FeaturedSlideshowComponent>;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [FeaturedSlideshowComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FeaturedSlideshowComponent);
  });

  afterEach(() => httpMock.verify());

  it('shows a "¡Plan destacado!" badge, pinned to the slide itself rather than the bottom text block', () => {
    fixture.detectChanges();
    httpMock.expectOne(req => req.url.endsWith('/featured')).flush([TRIP]);
    fixture.detectChanges();

    const slide = fixture.nativeElement.querySelector('.s2-slide');
    const badge = slide.querySelector('.s2-featured-badge');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toContain('Plan destacado');
    // Direct child of .s2-slide (a sibling of the image), not nested inside .s2-trip-block —
    // it's positioned relative to the slide/image, not the bottom-anchored text content.
    expect(badge.parentElement).toBe(slide);
    expect(slide.querySelector('.s2-trip-block .s2-featured-badge')).toBeNull();
  });

  it('renders one badge per slide when there are multiple featured trips', () => {
    const trip2: FeaturedTrip = { ...TRIP, id: 'share-2', tripName: 'Tokio en 7 días' };
    fixture.detectChanges();
    httpMock.expectOne(req => req.url.endsWith('/featured')).flush([TRIP, trip2]);
    fixture.detectChanges();

    const badges = fixture.nativeElement.querySelectorAll('.s2-featured-badge');
    expect(badges.length).toBe(2);
  });

  it('renders nothing (including no badge) when there are no featured trips', () => {
    fixture.detectChanges();
    httpMock.expectOne(req => req.url.endsWith('/featured')).flush([]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.s2-featured-badge')).toBeNull();
  });
});

describe('FeaturedSlideshowComponent — nearby-slide loading', () => {
  it('renders a cover <img> only for the active slide and its neighbours', () => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [FeaturedSlideshowComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FeaturedSlideshowComponent);
    const comp = fixture.componentInstance as any;
    jest.spyOn(comp, 'coverUrl').mockReturnValue('https://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg');
    comp.activeIdx.set(2);
    fixture.detectChanges();
    const trips = [1, 2, 3, 4, 5].map(n => ({ ...TRIP, id: `share-${n}`, tripName: `Viaje ${n}` }));
    httpMock.expectOne(req => req.url.endsWith('/featured')).flush(trips);
    fixture.detectChanges();
    comp.ngOnDestroy();

    const withImg = Array.from(fixture.nativeElement.querySelectorAll('.s2-slide') as NodeListOf<HTMLElement>)
      .flatMap((s, i) => (s.querySelector('img') ? [i] : []));
    expect(withImg).toEqual([1, 2, 3]);
    httpMock.verify();
  });
});

describe('FeaturedSlideshowComponent — dot names (a11y)', () => {
  it('names every dot with its plan and marks the active one', () => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [FeaturedSlideshowComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FeaturedSlideshowComponent);
    fixture.detectChanges();
    const trips = [1, 2, 3, 4, 5].map(n => ({ ...TRIP, id: `share-${n}`, tripName: `Viaje ${n}` }));
    httpMock.expectOne(req => req.url.endsWith('/featured')).flush(trips);
    fixture.detectChanges();
    (fixture.componentInstance as any).ngOnDestroy();

    const dots = Array.from(fixture.nativeElement.querySelectorAll('.s2-dot')) as HTMLElement[];
    expect(dots).toHaveLength(5);
    expect(dots[1].getAttribute('aria-label')).toBe('Ver plan 2 de 5: Viaje 2');
    expect(dots[0].getAttribute('aria-current')).toBe('true');
    expect(dots[1].hasAttribute('aria-current')).toBe(false);
  });
});

describe('FeaturedSlideshowComponent — covers wait for page load (F87 round 2)', () => {
  const setup = () => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [FeaturedSlideshowComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(FeaturedSlideshowComponent);
    const comp = fixture.componentInstance as any;
    jest.spyOn(comp, 'coverUrl').mockReturnValue('https://example.test/cover.jpg');
    fixture.detectChanges();
    httpMock.expectOne(req => req.url.endsWith('/featured'))
      .flush([TRIP, { ...TRIP, id: 'share-x', tripName: 'Viaje inventado' }]);
    fixture.detectChanges();
    comp.ngOnDestroy();
    httpMock.verify();
    return fixture;
  };

  it('no cover image before page load', () => {
    mockPageLoaded.set(false);
    const el = setup().nativeElement as HTMLElement;
    expect(el.querySelectorAll('.s2-slide img')).toHaveLength(0);
    expect(el.querySelectorAll('.s2-trip-title')).toHaveLength(2);
  });

  it('covers render after page load', () => {
    mockPageLoaded.set(false);
    const fixture = setup();
    mockPageLoaded.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.s2-slide img')).toHaveLength(2);
  });
});

describe('FeaturedSlideshowComponent — auto-advance waits until on screen (F87 round 4)', () => {
  let ioCallback: (entries: Array<{ isIntersecting: boolean }>) => void;
  let disconnect: jest.Mock;
  let featured: Subject<FeaturedTrip[]>;
  const realIO = (global as any).IntersectionObserver;
  const TRIPS = [TRIP, { ...TRIP, id: 'share-2', tripName: 'Viaje inventado' }];

  beforeEach(() => {
    jest.useFakeTimers();
    disconnect = jest.fn();
    (global as any).IntersectionObserver = class {
      constructor(cb: typeof ioCallback) { ioCallback = cb; }
      observe() {}
      unobserve() {}
      disconnect = disconnect;
    };
    featured = new Subject<FeaturedTrip[]>();
    TestBed.configureTestingModule({
      imports: [FeaturedSlideshowComponent],
      providers: [provideRouter([]), { provide: ApiService, useValue: { getFeatured: () => featured } }],
    });
  });

  afterEach(() => {
    (global as any).IntersectionObserver = realIO;
    jest.useRealTimers();
  });

  const create = () => {
    const fixture = TestBed.createComponent(FeaturedSlideshowComponent);
    fixture.detectChanges();
    return { fixture, idx: () => (fixture.componentInstance as any).activeIdx() as number };
  };
  const seeIt = () => ioCallback([{ isIntersecting: true }]);

  it('does not advance while off screen', () => {
    const { idx } = create();
    featured.next(TRIPS);
    jest.advanceTimersByTime(15000); // odd number of ticks: with 2 trips, 20 s would wrap back to 0
    expect(idx()).toBe(0);
  });

  it('advances every 5 s once on screen', () => {
    const { idx } = create();
    featured.next(TRIPS);
    seeIt();
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(1);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(0);
  });

  it('starts the timer once', () => {
    const { idx } = create();
    featured.next(TRIPS);
    seeIt(); seeIt(); seeIt();
    jest.advanceTimersByTime(0); // flush Angular's 0 ms scheduler ticks
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(1);
  });

  it('starts when trips arrive after the section was seen', () => {
    const { idx } = create();
    seeIt();
    featured.next(TRIPS);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(1);
  });

  it('falls back without IntersectionObserver', () => {
    delete (global as any).IntersectionObserver;
    const { idx } = create();
    featured.next(TRIPS);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(1);
  });

  it('disconnects on destroy', () => {
    const { fixture } = create();
    featured.next(TRIPS);
    seeIt();
    fixture.destroy();
    expect(disconnect).toHaveBeenCalled();
    jest.advanceTimersByTime(0); // flush Angular's 0 ms scheduler ticks
    expect(jest.getTimerCount()).toBe(0);
  });
});
