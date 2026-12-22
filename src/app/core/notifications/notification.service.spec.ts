import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { NotificationService } from './notification.service';
import { AuthService } from '../auth/auth.service';
import { TrophyCelebrationService } from '../trophies/trophy-celebration.service';
import { environment } from '../../../environments/environment';
import { PushService } from '../push/push.service';
import { Capacitor } from '@capacitor/core';

let resume: (() => void) | undefined;
jest.mock('@capacitor/app', () => ({
  App: { addListener: (name: string, cb: () => void) => { if (name === 'resume') resume = cb; return Promise.resolve({ remove: () => { resume = undefined; } }); } },
}));

describe('NotificationService', () => {
  let httpMock: HttpTestingController;
  let svc: NotificationService;
  const burst = jest.fn();

  beforeEach(() => {
    burst.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        // Logged out → constructor effect never starts the poll timer; tests drive methods directly.
        { provide: AuthService, useValue: { isLoggedIn: () => false } },
        { provide: TrophyCelebrationService, useValue: { burst } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    svc = TestBed.inject(NotificationService);
  });

  afterEach(() => httpMock.verify());

  it('refreshStatus sets count and muted, and shakes when count increases', () => {
    svc.refreshStatus();
    httpMock.expectOne(`${environment.apiUrl}/notifications/status`).flush({ count: 2, muted: false });

    expect(svc.unreadCount()).toBe(2);
    expect(svc.muted()).toBe(false);
    expect(svc.shaking()).toBe(true);
  });

  it('refreshStatus does not shake when muted', () => {
    svc.refreshStatus();
    httpMock.expectOne(`${environment.apiUrl}/notifications/status`).flush({ count: 3, muted: true });

    expect(svc.unreadCount()).toBe(3);
    expect(svc.muted()).toBe(true);
    expect(svc.shaking()).toBe(false);
  });

  it('openPanel loads the list, then marks all read (badge zeroed, list flags untouched)', () => {
    svc.refreshStatus();
    httpMock.expectOne(`${environment.apiUrl}/notifications/status`).flush({ count: 1, muted: false });

    svc.openPanel();
    httpMock.expectOne(`${environment.apiUrl}/notifications`).flush({
      notifications: [{ notificationId: 'n1', type: 'comment', title: 't', body: 'b', url: '/?share=a', read: false, createdAt: new Date().toISOString() }],
    });
    httpMock.expectOne(`${environment.apiUrl}/notifications/read`).flush(null);

    expect(svc.notifications()).toHaveLength(1);
    expect(svc.notifications()[0].read).toBe(false);   // still highlighted this opening
    expect(svc.unreadCount()).toBe(0);                 // badge cleared
  });

  it('toggleMute flips the signal optimistically and calls the API', () => {
    expect(svc.muted()).toBe(false);
    svc.toggleMute();
    expect(svc.muted()).toBe(true);
    httpMock.expectOne(`${environment.apiUrl}/notifications/mute`).flush({ muted: true });
  });

  it('openPanel bursts streamers when the fetched list has an unread trophy notification', () => {
    svc.refreshStatus();
    httpMock.expectOne(`${environment.apiUrl}/notifications/status`).flush({ count: 1, muted: false });

    svc.openPanel();
    httpMock.expectOne(`${environment.apiUrl}/notifications`).flush({ notifications: [
      { notificationId: '1', type: 'trophy', title: 't', body: 'b', url: '/preferences#trofeos', read: false, createdAt: new Date().toISOString() },
    ] });
    httpMock.expectOne(`${environment.apiUrl}/notifications/read`).flush(null);
    expect(burst).toHaveBeenCalledTimes(1);
  });

  it('openPanel does not burst for read trophy notifications', () => {
    svc.refreshStatus();
    httpMock.expectOne(`${environment.apiUrl}/notifications/status`).flush({ count: 1, muted: false });

    svc.openPanel();
    httpMock.expectOne(`${environment.apiUrl}/notifications`).flush({ notifications: [
      { notificationId: '1', type: 'trophy', title: 't', body: 'b', url: '/preferences#trofeos', read: true, createdAt: new Date().toISOString() },
    ] });
    httpMock.expectOne(`${environment.apiUrl}/notifications/read`).flush(null);
    expect(burst).not.toHaveBeenCalled();
  });
});

describe('NotificationService — push-driven refresh, no poll (F28)', () => {
  let httpMock: HttpTestingController;
  let hidden = false;
  const loggedIn = signal(false);
  const received$ = new Subject<void>();
  const resync = jest.fn();
  const statusRequests = () => httpMock.match(`${environment.apiUrl}/notifications/status`);

  beforeEach(() => {
    jest.useFakeTimers();
    hidden = false;
    loggedIn.set(false);
    resync.mockReset();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: loggedIn } },
        { provide: PushService, useValue: { received$, resync } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(NotificationService);
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.resetTestingModule();   // destroys the service → removes its listener
    jest.useRealTimers();
  });

  const login = () => {
    loggedIn.set(true);
    TestBed.tick();
    const reqs = statusRequests();
    expect(reqs).toHaveLength(1);
    reqs[0].flush({ count: 0, muted: false });
  };

  it('refreshes once at login and re-syncs the push device', () => {
    login();
    expect(resync).toHaveBeenCalledTimes(1);
  });

  it('does not poll: no status call 3 minutes after login', () => {
    login();
    jest.advanceTimersByTime(3 * 60_000);
    expect(statusRequests()).toHaveLength(0);
  });

  it('refreshes once when the tab becomes visible again (works with permission denied: no push needed)', () => {
    login();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(statusRequests()).toHaveLength(0);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    const reqs = statusRequests();
    expect(reqs).toHaveLength(1);
    reqs[0].flush({ count: 1, muted: false });
  });

  it('refreshes once on a foreground push message', () => {
    login();
    received$.next();
    const reqs = statusRequests();
    expect(reqs).toHaveLength(1);
    reqs[0].flush({ count: 1, muted: false });
  });

  it('app: refreshes when the app returns to the foreground', () => {
    TestBed.resetTestingModule();
    const platform = jest.spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: loggedIn } },
        { provide: PushService, useValue: { received$, resync } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(NotificationService);
    login();
    resume!();
    expect(statusRequests()).toHaveLength(1);
    platform.mockRestore();
  });

  it('web: registers no app listener', () => expect(resume).toBeUndefined());

  it('ignores visibility and push while logged out', () => {
    document.dispatchEvent(new Event('visibilitychange'));
    received$.next();
    expect(statusRequests()).toHaveLength(0);
  });
});
