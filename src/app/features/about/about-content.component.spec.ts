import { signal } from '@angular/core';
const mockPageLoaded = signal(true);
jest.mock('../../core/utils/after-page-load.util', () => ({ belowFoldReady: () => mockPageLoaded, markHeroPending: jest.fn(), markHeroSettled: jest.fn() }));
beforeEach(() => mockPageLoaded.set(true));
import { TestBed } from '@angular/core/testing';
import { AboutContentComponent } from './about-content.component';
import { ABOUT_TEAM } from './about-team.data';

describe('AboutContentComponent', () => {
  beforeAll(() => {
    global.IntersectionObserver = jest.fn(() => ({
      observe: jest.fn(),
      unobserve: jest.fn(),
      disconnect: jest.fn(),
    })) as any;
  });

  it('does not render a numbered badge on any team-member step (feedback #5)', () => {
    TestBed.configureTestingModule({ imports: [AboutContentComponent] });
    const fixture = TestBed.createComponent(AboutContentComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.about-step-num')).toBeNull();
  });
});

describe('AboutContentComponent — team photos wait for page load (F87 round 2)', () => {
  beforeAll(() => {
    global.IntersectionObserver = jest.fn(() => ({ observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() })) as any;
  });
  const withPhoto = ABOUT_TEAM.filter(m => m.photo).length;
  const withoutPhoto = ABOUT_TEAM.length - withPhoto;

  it('team photos wait for page load', () => {
    mockPageLoaded.set(false);
    TestBed.configureTestingModule({ imports: [AboutContentComponent] });
    const fixture = TestBed.createComponent(AboutContentComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('img.about-step-photo')).toHaveLength(0);
    expect(el.querySelectorAll('.about-step-photo-frame')).toHaveLength(ABOUT_TEAM.length);
    expect(el.querySelectorAll('.about-step-photo-placeholder')).toHaveLength(withoutPhoto);

    mockPageLoaded.set(true);
    fixture.detectChanges();
    const imgs = Array.from(el.querySelectorAll('img.about-step-photo'));
    expect(imgs).toHaveLength(withPhoto);
    for (const img of imgs) {
      expect(img.getAttribute('width')).toBe('400');
      expect(img.getAttribute('height')).toBe('400');
    }
    expect(el.querySelectorAll('.about-step-photo-placeholder')).toHaveLength(withoutPhoto);
  });
});
