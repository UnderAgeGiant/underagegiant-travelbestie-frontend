import { signal } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { WelcomeComponent } from './welcome.component';
import { AuthService } from '../../core/auth/auth.service';
import { SavedPlansService, SavedPlan } from '../../core/saved-plans/saved-plans.service';
import { LandingFeedService } from '../landing/feed/landing-feed.service';
import { LocaleService } from '../../core/i18n/locale.service';
import { FeedPlan } from '../../core/models/feed-plan.model';

describe('WelcomeComponent — last edited plan shortcut', () => {
  let fixture: ComponentFixture<WelcomeComponent>;
  let auth: AuthService;
  let savedPlans: SavedPlansService;

  const olderPlan: SavedPlan = { id: 'p1', name: 'Europa 2026', savedAt: '2026-08-01T10:00:00.000Z', stops: [] };
  const newerPlan: SavedPlan = { id: 'p2', name: 'Asia 2027',   savedAt: '2026-08-20T10:00:00.000Z', stops: [] };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [WelcomeComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    savedPlans = TestBed.inject(SavedPlansService);
    fixture = TestBed.createComponent(WelcomeComponent);
  });

  it('shows nothing when the user is logged out', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.welcome-cta-last')).toBeNull();
  });

  it('shows nothing when there are no saved plans', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.welcome-cta-last')).toBeNull();
  });

  it('shows the most recently saved plan by name and emits it on click', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(true);
    (savedPlans as any)._plans.set([olderPlan, newerPlan]);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('.welcome-cta-last');
    expect(btn.querySelector('.welcome-cta-last-name').textContent).toContain('Asia 2027');

    let emitted: SavedPlan | undefined;
    fixture.componentInstance.loadLastEditedPlan.subscribe((p: SavedPlan) => (emitted = p));
    btn.click();
    expect(emitted?.id).toBe('p2');
  });

  it('does not render the slider arrows (dead controls removed, feedback #1)', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.slider-arrows')).toBeNull();
  });
});

describe('WelcomeComponent — scroll-to-feed pill', () => {
  const feedStub = { hasItems: signal(false), topPlan: signal<FeedPlan | null>(null) };
  const top = (favoriteCount: number, tripName = 'Roma y Florencia en 6 días'): FeedPlan =>
    ({ id: 'p1', tripName, ownerName: 'Ana', createdAt: '', favoriteCount, stops: [] });
  let auth: AuthService;

  beforeEach(() => {
    feedStub.hasItems.set(false);
    feedStub.topPlan.set(null);
    TestBed.configureTestingModule({
      imports: [WelcomeComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: LandingFeedService, useValue: feedStub },
        { provide: LocaleService, useValue: { current: () => 'es-CL' } },
      ],
    });
    auth = TestBed.inject(AuthService);
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(true);
  });

  const pill = (f: ComponentFixture<WelcomeComponent>) => f.nativeElement.querySelector('.welcome-feed-pill') as HTMLButtonElement | null;

  it('is hidden until the feed has plans', () => {
    feedStub.hasItems.set(false);
    const f = TestBed.createComponent(WelcomeComponent); f.detectChanges();
    expect(pill(f)).toBeNull();
  });

  it('shows the specific label when the top plan has favorites', () => {
    feedStub.hasItems.set(true); feedStub.topPlan.set(top(128));
    const f = TestBed.createComponent(WelcomeComponent); f.detectChanges();
    expect(pill(f)!.textContent).toContain('♥ 128 · Roma y Florencia en 6 días — ver más');
    expect(pill(f)!.getAttribute('aria-label')).toContain('128');
  });

  it('truncates a long title to 28 characters with an ellipsis', () => {
    feedStub.hasItems.set(true); feedStub.topPlan.set(top(5, 'Un viaje larguísimo por toda la Patagonia chilena'));
    const f = TestBed.createComponent(WelcomeComponent); f.detectChanges();
    expect(pill(f)!.textContent).toContain('…');
    expect(pill(f)!.textContent).not.toContain('chilena');
  });

  it('falls back to the generic label when the top plan has 0 favorites', () => {
    feedStub.hasItems.set(true); feedStub.topPlan.set(top(0));
    const f = TestBed.createComponent(WelcomeComponent); f.detectChanges();
    expect(pill(f)!.textContent).toContain('Descubre planes de otros viajeros');
    expect(pill(f)!.textContent).not.toContain('♥');
  });

  it('emits scrollToFeed on click', () => {
    feedStub.hasItems.set(true); feedStub.topPlan.set(top(3));
    const f = TestBed.createComponent(WelcomeComponent); f.detectChanges();
    const spy = jest.fn(); f.componentInstance.scrollToFeed.subscribe(spy);
    pill(f)!.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('stays hidden when not logged in even if the feed has plans (feedback F2)', () => {
    jest.spyOn(auth, 'isLoggedIn').mockReturnValue(false);
    feedStub.hasItems.set(true); feedStub.topPlan.set(top(3));
    const f = TestBed.createComponent(WelcomeComponent); f.detectChanges();
    expect(pill(f)).toBeNull();
  });
});

describe('hero auto-advance (F87 round 4)', () => {
  let fixture: ComponentFixture<WelcomeComponent>;

  beforeEach(() => {
    jest.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [WelcomeComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(WelcomeComponent);
    fixture.detectChanges();
  });

  afterEach(() => jest.useRealTimers());

  const idx = () => fixture.componentInstance.slideIdx();

  it('holds slide 0 for 10 s', () => {
    jest.advanceTimersByTime(9999);
    expect(idx()).toBe(0);
    jest.advanceTimersByTime(1);
    expect(idx()).toBe(1);
  });

  it('then advances every 5 s', () => {
    jest.advanceTimersByTime(10000);
    expect(idx()).toBe(1);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(2);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(3);
  });

  it('dot click before the first advance keeps the chosen slide', () => {
    jest.advanceTimersByTime(3000);
    fixture.componentInstance.slideIdx.set(4);
    jest.advanceTimersByTime(6999);
    expect(idx()).toBe(4);
    jest.advanceTimersByTime(1);
    expect(idx()).toBe(5);
    jest.advanceTimersByTime(5000);
    expect(idx()).toBe(6);
  });

  it('clears both timers on destroy', () => {
    jest.advanceTimersByTime(3000);
    fixture.destroy();
    jest.advanceTimersByTime(20000);
    expect(fixture.componentInstance.slideIdx()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });
});
