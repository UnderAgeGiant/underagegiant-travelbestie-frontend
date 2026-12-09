import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { DataDeletionComponent } from './data-deletion.component';
import { environment } from '../../../environments/environment';

const tick = () => new Promise(resolve => setTimeout(resolve, 10));

describe('DataDeletionComponent', () => {
  let fixture: ComponentFixture<DataDeletionComponent>;
  let el: HTMLElement;
  let http: HttpTestingController;
  let turnstileStub: { render: jest.Mock; remove: jest.Mock; reset: jest.Mock };

  const text = () => el.textContent ?? '';
  const input = (name: string) => el.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  const submitButton = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const lastRenderOptions = () => turnstileStub.render.mock.calls.at(-1)![1];

  function fill(values: Record<string, string>): void {
    for (const [name, value] of Object.entries(values)) {
      if (name === 'scope') {
        el.querySelector<HTMLInputElement>(`input[name="scope"][value="${value}"]`)!.click();
      } else {
        const field = input(name);
        field.value = value;
        field.dispatchEvent(new Event('input'));
      }
    }
    fixture.detectChanges();
  }
  function setToken(token: string): void {
    lastRenderOptions().callback(token);
    fixture.detectChanges();
  }
  function click(label: string): void {
    const btn = Array.from(el.querySelectorAll('button')).find(b => b.textContent?.includes(label))!;
    btn.click();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn().mockImplementation(query => ({
        matches: false, media: query, onchange: null,
        addListener: jest.fn(), removeListener: jest.fn(),
        addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(),
      })),
    });
    turnstileStub = { render: jest.fn(() => 'widget-1'), remove: jest.fn(), reset: jest.fn() };
    (window as any).turnstile = turnstileStub;
    TestBed.configureTestingModule({
      imports: [DataDeletionComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DataDeletionComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await tick(); // afterNextRender → loadTurnstileScript() → render
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as any).turnstile;
    http.verify();
  });

  it('renders the four sections and the 30-day deadline', () => {
    expect(text()).toContain('Eliminación de datos');
    expect(text()).toContain('30 días');
    expect(text()).toContain('Instagram');
    expect(el.querySelectorAll('.legal-section h2').length).toBeGreaterThanOrEqual(4);
    expect(turnstileStub.render).toHaveBeenCalledWith(el.querySelector('#dd-turnstile'), expect.anything());
  });

  it('posts the body from §20.1 with the Turnstile token and shows the success status', () => {
    fill({ email: 'ana@example.com', instagramUsername: 'ana.viaja', scope: 'instagram' });
    setToken('tok');
    click('Enviar solicitud');
    const req = http.expectOne(`${environment.apiUrl}/data-deletion-requests`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'ana@example.com', instagramUsername: 'ana.viaja', scope: 'instagram', turnstileToken: 'tok' });
    req.flush({ ok: true }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(el.querySelector('[role="status"]')!.textContent).toContain('30 días');
    expect(el.querySelector('form')).toBeNull();
  });

  it('keeps the values, shows the error and re-arms Turnstile after a 503', async () => {
    fill({ email: 'ana@example.com' });
    setToken('tok');
    click('Enviar solicitud');
    http.expectOne(() => true).flush(
      { error: 'No pudimos enviar tu solicitud. Inténtalo más tarde.', code: 'DELETION_UNAVAILABLE' },
      { status: 503, statusText: 'x' },
    );
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('No pudimos enviar');
    expect(input('email').value).toBe('ana@example.com');
    // Same pattern as AuthModalComponent.resetTurnstile: destroy + fresh render, not ts.reset().
    expect(turnstileStub.remove).toHaveBeenCalledWith('widget-1');
    await tick();
    expect(turnstileStub.render).toHaveBeenCalledTimes(2);
    fixture.detectChanges();
    expect(submitButton().disabled).toBe(true); // no token until the widget re-issues one
    setToken('tok2');
    expect(submitButton().disabled).toBe(false);
  });

  it('falls back to a generic message when the error has no body', () => {
    fill({ email: 'ana@example.com' });
    setToken('tok');
    click('Enviar solicitud');
    http.expectOne(() => true).error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('No pudimos enviar tu solicitud');
  });

  it('sends one request on a double click', () => {
    fill({ email: 'ana@example.com' });
    setToken('tok');
    click('Enviar solicitud');
    expect(submitButton().disabled).toBe(true);
    fixture.componentInstance.submit(); // a second submit that bypasses the disabled button
    http.expectOne(() => true);
  });

  it('keeps submit disabled for an invalid email or without a token', () => {
    fill({ email: 'nope' });
    setToken('tok');
    expect(submitButton().disabled).toBe(true);
    fixture.componentInstance.captchaToken.set('');
    fill({ email: 'ana@example.com' });
    expect(submitButton().disabled).toBe(true);
  });

  it('shows the Turnstile load error when the script fails', async () => {
    delete (window as any).turnstile;
    const f = TestBed.createComponent(DataDeletionComponent);
    f.detectChanges();
    const script = document.querySelector('script[src*="turnstile"]')!;
    script.dispatchEvent(new Event('error'));
    await tick();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('No pudimos cargar la verificación');
  });
});
