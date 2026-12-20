import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StepCommentsComponent } from './step-comments.component';

describe('StepCommentsComponent', () => {
  it('renders a deleted author (authorName null) with "?" and "Usuario eliminado"', () => {
    TestBed.configureTestingModule({ imports: [StepCommentsComponent], providers: [provideRouter([])] });
    const f = TestBed.createComponent(StepCommentsComponent);
    f.componentRef.setInput('comments', [
      { id: 'c1', stepKey: 's', authorName: null, authorUsername: null, text: 'hola', createdAt: '2026-12-20T00:00:00Z' },
    ]);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.step-comment-avatar')?.textContent?.trim()).toBe('?');
    expect(el.querySelector('.step-comment-author')?.textContent?.trim()).toBe('Usuario eliminado');
  });
});
