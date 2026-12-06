import { TestBed } from '@angular/core/testing';
import { BackgroundSliderComponent } from './background-slider.component';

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
    for (const w of [640, 1280, 1920]) expect(srcset).toContain(`w=${w}&q=80 ${w}w`);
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
