import { AttractionImgDirective } from '../../shared/attraction-img/attraction-img.directive';
import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, signal, OnInit, OnDestroy,
} from '@angular/core';
import { Router } from '@angular/router';
import { NgClass } from '@angular/common';
import { FeaturedTrip } from '../../core/models/featured-trip.model';
import { ApiService } from '../../core/api/api.service';
import { LocaleService } from '../../core/i18n/locale.service';
import { attractionName } from '../../core/utils/attraction-name.util';
import { WORLD_CITIES } from '../../data/cities.data';
import { attractionsStatus, getAttractions } from '../../data/attractions.data';
import { CITY_COVER_PHOTOS } from './city-cover-photos.data';
import { seenNearSlides } from '../../core/utils/near-slide.util';
import { belowFoldReady } from '../../core/utils/after-page-load.util';

@Component({
    selector: 'tb-featured-slideshow',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [AttractionImgDirective, NgClass],
    host: {
        '[style.display]': 'hostDisplay',
        '[class.landing-snap-child]': 'isVisible',
        '[class.featured-slideshow]': 'isVisible',
    },
    template: `
@for (trip of trips(); track trip.id; let i = $index) {
  <div [ngClass]="['s2-slide', activeIdx() === i ? 'active' : '']">
    @if (loadedSlides().has(i) && pageLoaded() && coverUrl(trip); as cover) {
      <img [tbAttImg]="cover" [tbAttImgWidth]="960" [tbAttImgProxy]="true" [alt]="trip.tripName" />
    }
    <div class="s2-overlay"></div>
    <div class="s2-featured-badge" i18n="@@landing.featuredBadge">✨ ¡Plan destacado!</div>
    <div class="s2-content">
      <div class="s2-trip-block">
        <div class="s2-city-chips">
          @for (stop of trip.stops.slice(0,3); track stop.cityId) {
            <span class="s2-chip">{{ cityName(stop.cityId) }}</span>
          }
        </div>
        <h2 class="s2-trip-title">{{ trip.tripName }}</h2>
        <p class="s2-trip-by"><span i18n="@@landing.cardBy">por</span> {{ trip.ownerName }}</p>
        <button class="btn-pill s2-clone-btn"
                (click)="goToShared(trip.id)"
                i18n="@@landing.cloneBtn">⿻ Copia este viaje para ti</button>
      </div>
      <div class="s2-caption">
        <div class="s2-caption-attr">{{ firstAttrName(trip) }}</div>
        <div class="s2-caption-city">{{ firstCityName(trip) }}</div>
        <div class="s2-caption-country">{{ firstCityCountry(trip) }}</div>
      </div>
    </div>
  </div>
}

@if (trips().length > 1) {
  <div class="s2-dots">
    @for (trip of trips(); track trip.id; let i = $index) {
      <button type="button" [class]="'s2-dot' + (activeIdx() === i ? ' active' : '')"
              [attr.aria-label]="dotLabel(i, trip.tripName)" [attr.aria-current]="activeIdx() === i ? 'true' : null"
              (click)="goTo(i)"></button>
    }
  </div>
  <div class="s2-arrows">
    <button class="s2-arrow" (click)="prev()">▲</button>
    <button class="s2-arrow" (click)="next()">▼</button>
  </div>
  <div class="s2-progress" [class.running]="running()"></div>
}
  `
})
export class FeaturedSlideshowComponent implements OnInit, AfterViewInit, OnDestroy {
  protected readonly trips     = signal<FeaturedTrip[]>([]);
  protected readonly activeIdx = signal(0);
  protected readonly running   = signal(false);
  private readonly loaded      = signal(false);
  protected readonly loadedSlides = seenNearSlides(this.activeIdx, () => this.trips().length);
  /** Covers are below the first screen: they wait for the hero image (or page load) so the hero (LCP) image downloads alone. */
  protected readonly pageLoaded = belowFoldReady();

  // Host binding helpers — start hidden until loaded with trips
  get hostDisplay(): string | null {
    return !this.loaded() || this.trips().length === 0 ? 'none' : null;
  }
  get isVisible(): boolean {
    return this.loaded() && this.trips().length > 0;
  }

  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private timer?: ReturnType<typeof setInterval>;
  private readonly INTERVAL = 5000;
  /** F87 round 4: auto-advance only once S2 is on screen, so no crossfade runs during the first load (Lighthouse a11y/contrast). */
  private readonly seen = signal(false);
  private observer?: IntersectionObserver;

  ngOnInit(): void {
    this.api.getFeatured().subscribe({
      next: trips => {
        this.trips.set(trips);
        this.loaded.set(true);
        this.maybeStartTimer();
      },
      error: () => {
        this.trips.set([]);
        this.loaded.set(true);
      },
    });
  }

  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined') { this.seen.set(true); this.maybeStartTimer(); return; }
    this.observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      this.observer?.unobserve(this.host.nativeElement);
      this.seen.set(true);
      this.maybeStartTimer();
    }, { threshold: 0.3 });
    this.observer.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void { clearInterval(this.timer); this.observer?.disconnect(); }

  protected goTo(i: number): void {
    this.activeIdx.set((i + this.trips().length) % this.trips().length);
    this.resetTimer();
  }
  protected prev(): void { this.goTo(this.activeIdx() - 1); }
  protected dotLabel(i: number, name: string): string {
    return $localize`:@@landing.featuredDotLabel:Ver plan ${i + 1}:n: de ${this.trips().length}:total:: ${name}:name:`;
  }
  protected next(): void { this.goTo(this.activeIdx() + 1); }

  protected goToShared(shareId: string): void {
    this.router.navigate(['/shared', shareId], { queryParams: { highlight: 'clone' } });
  }

  protected coverUrl(trip: FeaturedTrip): string {
    const cityId = trip.stops[0]?.cityId ?? '';
    const city   = WORLD_CITIES.find(c => c.id === cityId);
    if (!city) return CITY_COVER_PHOTOS[cityId] ?? '';
    // Wait for the city file: a fallback cover now would be swapped for the attraction photo a moment later (two downloads).
    if (attractionsStatus(city.id) === 'loading') return '';
    const attrs  = getAttractions(city);
    const attrId = trip.stops[0]?.selectedAttractions.find(a => a.attractionId)?.attractionId;
    return attrs.find(a => a.id === attrId)?.imageUrl
        ?? attrs.find(a => !!a.imageUrl)?.imageUrl
        ?? CITY_COVER_PHOTOS[cityId]
        ?? '';
  }

  protected cityName(cityId: string): string {
    return WORLD_CITIES.find(c => c.id === cityId)?.name ?? cityId;
  }

  protected firstCityName(trip: FeaturedTrip): string {
    return this.cityName(trip.stops[0]?.cityId ?? '');
  }

  protected firstCityCountry(trip: FeaturedTrip): string {
    return WORLD_CITIES.find(c => c.id === trip.stops[0]?.cityId)?.country ?? '';
  }

  protected firstAttrName(trip: FeaturedTrip): string {
    const city   = WORLD_CITIES.find(c => c.id === trip.stops[0]?.cityId);
    const attrId = trip.stops[0]?.selectedAttractions.find(a => a.attractionId)?.attractionId;
    const att = city ? getAttractions(city).find(a => a.id === attrId) : undefined;
    return (att ? attractionName(att, this.locale.current()) : '').toUpperCase();
  }

  private maybeStartTimer(): void {
    if (this.seen() && this.trips().length > 1 && !this.timer) this.startTimer();
  }

  private startTimer(): void {
    this.running.set(true);
    this.timer = setInterval(() => {
      this.activeIdx.update(i => (i + 1) % this.trips().length);
      this.running.set(false);
      setTimeout(() => this.running.set(true), 50);
    }, this.INTERVAL);
  }

  private resetTimer(): void {
    clearInterval(this.timer);
    this.running.set(false);
    setTimeout(() => { this.running.set(true); this.startTimer(); }, 50);
  }
}
