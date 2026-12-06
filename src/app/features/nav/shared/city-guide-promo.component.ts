import { AttractionImgDirective } from '../../../shared/attraction-img/attraction-img.directive';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CITY_GUIDES, CityGuideEntry } from '../../../data/city-guides.data';
import { guideTopPhoto } from '../../../core/seo/city-guide-photo.util';
import { seenNearSlides } from '../../../core/utils/near-slide.util';

interface PromoItem { guide: CityGuideEntry; imageUrl: string | undefined; }

/**
 * Small rotating teaser, shown on every page that renders <app-nav> (both
 * NavDesktopComponent's and NavMobileComponent's `showCityGuidePromo` inputs default true —
 * pass `false` to opt a specific page out): "Guía de destino a: <city>" over a Ken-Burns'd
 * photo, cycling through every owner-approved (`reviewed: true`) city guide. Desktop places it
 * as a small pill next to the search box; mobile stretches it full-width under the compact bar
 * via `.nav-m-guide-promo`'s CSS override — this component's own template/logic is identical
 * either way. Renders nothing until at least one guide is reviewed.
 */
@Component({
  selector: 'app-city-guide-promo',
  imports: [AttractionImgDirective, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (activeGuide(); as g) {
      <a class="nav-guide-promo" [routerLink]="['/ciudad', g.slug]" [attr.aria-label]="promoLabel + ' ' + g.displayName">
        @for (item of items; track item.guide.slug; let i = $index) {
          <span class="nav-guide-promo-slide" [class.active]="i === activeIndex()">
            @if (item.imageUrl && loaded().has(i)) { <img [tbAttImg]="item.imageUrl" [tbAttImgWidth]="500" [tbAttImgProxy]="true" [alt]="item.guide.displayName" loading="lazy" /> }
          </span>
        }
        <span class="nav-guide-promo-scrim"></span>
        <span class="nav-guide-promo-text">
          <span class="nav-guide-promo-label" i18n="@@nav.guidePromoLabel">Guía de destino a:</span>
          <span class="nav-guide-promo-city">{{ g.displayName }}</span>
        </span>
      </a>
    }
  `,
})
export class CityGuidePromoComponent implements OnInit, OnDestroy {
  private static readonly ROTATE_MS = 5000;

  protected readonly items: PromoItem[] = CITY_GUIDES
    .filter(g => g.reviewed)
    .map(guide => ({ guide, imageUrl: guideTopPhoto(guide.cityId) }));

  protected readonly activeIndex = signal(0);
  protected readonly loaded = seenNearSlides(this.activeIndex, () => this.items.length);
  protected readonly activeGuide = computed(() => this.items[this.activeIndex()]?.guide ?? null);
  /** Plain (non-$localize) fallback for the aria-label concat — $localize can't run inside a
   *  template expression, so the visible i18n text lives in .nav-guide-promo-label instead. */
  protected readonly promoLabel = 'Guía de destino a:';

  private timer?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    if (this.items.length > 1) {
      this.timer = setInterval(
        () => this.activeIndex.update(i => (i + 1) % this.items.length),
        CityGuidePromoComponent.ROTATE_MS,
      );
    }
  }

  ngOnDestroy(): void { clearInterval(this.timer); }
}
