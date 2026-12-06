import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AboutComponent } from './about.component';

describe('AboutComponent', () => {
  it('has exactly one <main> landmark, without the nav', () => {
    TestBed.configureTestingModule({ imports: [AboutComponent], providers: [provideRouter([])] });
    TestBed.overrideComponent(AboutComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
    const fixture = TestBed.createComponent(AboutComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('main').length).toBe(1);
    expect(el.querySelector('main app-nav')).toBeNull();
    expect(el.querySelector('main app-about-content')).not.toBeNull();
  });
});
