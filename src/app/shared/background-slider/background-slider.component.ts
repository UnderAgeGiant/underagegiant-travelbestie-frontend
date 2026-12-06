import { Component, computed, inject, input, output, ChangeDetectionStrategy, DestroyRef } from '@angular/core';
import { belowFoldReady, markHeroPending, markHeroSettled } from '../../core/utils/after-page-load.util';
import { NgClass } from '@angular/common';
import { seenNearSlides } from '../../core/utils/near-slide.util';
import { sizedImageUrl } from '../../core/utils/sized-image-url.util';
import heroPreload from './hero-preload.json';

export interface Slide {
  url: string;
  city: string;
  country: string;
  attr: string;
  grad: string;
}

// Slide 0 (the LCP image) lives in hero-preload.json: the landing shells preload it (scripts/hero-preload.mjs), and a spec pins its srcset.
export const SLIDES: Slide[] = [
  { url: heroPreload.url, city: 'Paris', country: 'France', attr: 'Eiffel Tower', grad: 'linear-gradient(135deg,#8B5CF6,#EC4899)' },
  { url: 'https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=1920&q=60', city: 'Tokyo', country: 'Japan', attr: 'Shinjuku at Night', grad: 'linear-gradient(135deg,#EC4899,#F97316)' },
  { url: 'https://images.unsplash.com/photo-1552832230-c0197dd311b5?auto=format&fit=crop&w=1920&q=60', city: 'Rome', country: 'Italy', attr: 'The Colosseum', grad: 'linear-gradient(135deg,#F59E0B,#EF4444)' },
  { url: 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?auto=format&fit=crop&w=1920&q=60', city: 'Santorini', country: 'Greece', attr: 'Oia at Sunset', grad: 'linear-gradient(135deg,#3B82F6,#8B5CF6)' },
  { url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1920&q=60', city: 'Bali', country: 'Indonesia', attr: 'Tegallalang Rice Terraces', grad: 'linear-gradient(135deg,#10B981,#3B82F6)' },
  { url: 'https://images.unsplash.com/photo-1485871981521-5b1fd3805eee?auto=format&fit=crop&w=1920&q=60', city: 'New York', country: 'USA', attr: 'Manhattan Skyline', grad: 'linear-gradient(135deg,#6366F1,#EC4899)' },
  { url: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=1920&q=60', city: 'Dubai', country: 'UAE', attr: 'Burj Khalifa', grad: 'linear-gradient(135deg,#8B5CF6,#06B6D4)' },
  { url: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=1920&q=60', city: 'London', country: 'UK', attr: 'Palace of Westminster', grad: 'linear-gradient(135deg,#1D4ED8,#7C3AED)' },
];

@Component({
    selector: 'app-background-slider',
    imports: [NgClass],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <div class="bg-slider">
      @for (slide of slides; track $index) {
        <div [ngClass]="['bg-slide', activeIdx() === $index ? 'active' : '']">
          @if (loaded().has($index)) {
            <img [src]="slide.url" [attr.srcset]="srcsets[$index]" sizes="100vw" [alt]="slide.city"
                 [attr.fetchpriority]="$index === 0 ? 'high' : null" [attr.loading]="$index === 0 ? null : 'lazy'"
                 (load)="imageSettled()" (error)="imageSettled()" />
          }
          <div class="bg-overlay"></div>
        </div>
      }
      <div class="bg-caption">
        <div class="bg-caption-attr">{{ slides[activeIdx()].attr }}</div>
        <div class="bg-caption-city">{{ slides[activeIdx()].city }}</div>
        <div class="bg-caption-country">{{ slides[activeIdx()].country }}</div>
      </div>
      <div class="slider-dots">
        @for (slide of slides; track $index) {
          <button type="button" [class]="'slider-dot' + (activeIdx() === $index ? ' active' : '')"
                  [attr.aria-label]="dotLabel($index)" [attr.aria-current]="activeIdx() === $index ? 'true' : null"
                  (click)="dotClick.emit($index)"></button>
        }
      </div>
    </div>
  `
})
export class BackgroundSliderComponent {
  activeIdx = input.required<number>();
  dotClick = output<number>();
  readonly slides = SLIDES;
  protected readonly srcsets = SLIDES.map(s => ([640, 1280, 1920] as const).map(w => `${sizedImageUrl(s.url, w)} ${w}w`).join(', '));
  private readonly seen = seenNearSlides(this.activeIdx, () => SLIDES.length);
  private readonly pageLoaded = belowFoldReady();
  /** Until the hero image (LCP) has loaded only the active slide renders; after it, every slide seen near the active one. */
  protected readonly loaded = computed<ReadonlySet<number>>(() => {
    const seen = this.seen();   // read always, so slides passed before load are still in the set afterwards
    return this.pageLoaded() ? seen : new Set([this.activeIdx()]);
  });

  constructor() {
    markHeroPending();
    // Leaving the page before the hero image loads must not hold /about's photos back for the session.
    inject(DestroyRef).onDestroy(() => markHeroSettled());
  }

  protected imageSettled(): void {
    markHeroSettled();
  }

  protected dotLabel(i: number): string {
    return $localize`:@@slider.dotLabel:Ver foto ${i + 1}:n: de ${SLIDES.length}:total:: ${SLIDES[i].city}:city:`;
  }
}
