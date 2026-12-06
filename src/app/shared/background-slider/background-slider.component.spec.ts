import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BackgroundSliderComponent, SLIDES } from './background-slider.component';
import heroPreload from './hero-preload.json';

const mockPageLoaded = signal(true);
jest.mock('../../core/utils/after-page-load.util', () => ({ belowFoldReady: () => mockPageLoaded, markHeroPending: jest.fn(), markHeroSettled: jest.fn() }));
beforeEach(() => mockPageLoaded.set(true));

describe('BackgroundSliderComponent — nearby-slide loading', () => {
  const create = (active: number) => {
    const fixture = TestBed.createComponent(BackgroundSliderComponent);
    fixture.componentRef.setInput('activeIdx', active);
    fixture.detectChanges();
    return fixture;
  };
  const imgSlides = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('.bg-slide')).flatMap((s, i) => (s.querySelector('img[src]') ? [i] : []));

  it('renders an <img> only for the active slide and its two neighbours (wrapping)', () => {
    const el = create(0).nativeElement as HTMLElement;
    expect(el.querySelectorAll('.bg-slide')).toHaveLength(8);
    expect(imgSlides(el)).toEqual([0, 1, 7]);
  });

  it('slide 0 is high priority and eager with a 640/1280/1920 srcset; the others are lazy', () => {
    const el = create(0).nativeElement as HTMLElement;
    const [first, ...rest] = Array.from(el.querySelectorAll('.bg-slide img')) as HTMLImageElement[];
    expect(first.getAttribute('fetchpriority')).toBe('high');
    expect(first.hasAttribute('loading')).toBe(false);
    expect(first.getAttribute('sizes')).toBe('100vw');
    const srcset = first.getAttribute('srcset')!;
    for (const w of [640, 1280, 1920]) expect(srcset).toContain(`w=${w}&q=60 ${w}w`);
    for (const img of rest) {
      expect(img.getAttribute('loading')).toBe('lazy');
      expect(img.hasAttribute('fetchpriority')).toBe(false);
    }
  });

  it('keeps a slide loaded once it has been near the active one', () => {
    const fixture = create(0);
    fixture.componentRef.setInput('activeIdx', 3);
    fixture.detectChanges();
    expect(imgSlides(fixture.nativeElement)).toEqual([0, 1, 2, 3, 4, 7]);
  });
});

describe('BackgroundSliderComponent — dot names (a11y)', () => {
  it('names every dot with its photo and marks the active one', () => {
    const fixture = TestBed.createComponent(BackgroundSliderComponent);
    fixture.componentRef.setInput('activeIdx', 1);
    fixture.detectChanges();
    const dots = Array.from(fixture.nativeElement.querySelectorAll('.slider-dot')) as HTMLElement[];
    expect(dots).toHaveLength(8);
    expect(dots[1].getAttribute('aria-label')).toBe('Ver foto 2 de 8: Tokyo');
    expect(dots[1].getAttribute('aria-current')).toBe('true');
    expect(dots[0].hasAttribute('aria-current')).toBe(false);
    expect(dots.every(d => !!d.getAttribute('aria-label'))).toBe(true);
  });
});

describe('BackgroundSliderComponent — waits for page load (F87 round 2)', () => {
  const create = (active: number) => {
    const fixture = TestBed.createComponent(BackgroundSliderComponent);
    fixture.componentRef.setInput('activeIdx', active);
    fixture.detectChanges();
    return fixture;
  };
  const imgSlides = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('.bg-slide')).flatMap((s, i) => (s.querySelector('img[src]') ? [i] : []));
  beforeEach(() => mockPageLoaded.set(false));

  it('renders only the active slide before page load', () => {
    const el = create(0).nativeElement as HTMLElement;
    const imgs = el.querySelectorAll('.bg-slide img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute('alt')).toBe('Paris');
    expect(imgs[0].getAttribute('fetchpriority')).toBe('high');
  });

  it('renders the active slide even before page load', () => {
    const fixture = create(0);
    fixture.componentRef.setInput('activeIdx', 3);
    fixture.detectChanges();
    expect(imgSlides(fixture.nativeElement)).toEqual([3]);
    expect(fixture.nativeElement.querySelector('.bg-slide img').getAttribute('alt')).toBe('Santorini');
  });

  it('renders the neighbours after page load', () => {
    const fixture = create(0);
    mockPageLoaded.set(true);
    fixture.detectChanges();
    expect(imgSlides(fixture.nativeElement)).toEqual([0, 1, 7]);
  });

  it('keeps slides passed before load once the page has loaded', () => {
    const fixture = create(0);
    fixture.componentRef.setInput('activeIdx', 3);
    fixture.detectChanges();
    mockPageLoaded.set(true);
    fixture.detectChanges();
    expect(imgSlides(fixture.nativeElement)).toEqual([0, 1, 2, 3, 4, 7]);
  });

  it('registers as the hero and reports its image settling (load or error)', () => {
    const util = jest.requireMock('../../core/utils/after-page-load.util');
    util.markHeroPending.mockClear(); util.markHeroSettled.mockClear();
    const img = create(0).nativeElement.querySelector('.bg-slide img') as HTMLImageElement;
    expect(util.markHeroPending).toHaveBeenCalledTimes(1);
    expect(util.markHeroSettled).not.toHaveBeenCalled();
    img.dispatchEvent(new Event('load'));
    img.dispatchEvent(new Event('error'));
    expect(util.markHeroSettled).toHaveBeenCalledTimes(2);
  });

  it('settles the hero when destroyed before its image loads (navigating away)', () => {
    const util = jest.requireMock('../../core/utils/after-page-load.util');
    const fixture = create(0);
    util.markHeroSettled.mockClear();
    fixture.destroy();
    expect(util.markHeroSettled).toHaveBeenCalledTimes(1);
  });

  it('asks Unsplash for q=60', () => {
    mockPageLoaded.set(true);
    const imgs = Array.from(create(0).nativeElement.querySelectorAll('.bg-slide img')) as HTMLImageElement[];
    for (const img of imgs) {
      expect(img.getAttribute('srcset')).toMatch(/q=60/);
      expect(img.getAttribute('srcset')).not.toMatch(/q=80/);
    }
  });
});

describe('BackgroundSliderComponent — hero preload (F87 round 3)', () => {
  it('slide 0 srcset matches hero-preload.json', () => {
    const fixture = TestBed.createComponent(BackgroundSliderComponent);
    fixture.componentRef.setInput('activeIdx', 0);
    fixture.detectChanges();
    const img = fixture.nativeElement.querySelector('.bg-slide img') as HTMLImageElement;
    expect(img.getAttribute('srcset')).toBe(heroPreload.srcset);
    expect(img.getAttribute('sizes')).toBe(heroPreload.sizes);
    expect(SLIDES[0].url).toBe(heroPreload.url);
  });
});
