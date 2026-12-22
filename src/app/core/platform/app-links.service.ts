import { Injectable, NgZone, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, take } from 'rxjs';
import { App } from '@capacitor/app';
import { ReferralService } from '../referral/referral.service';
import { openAppPath } from '../routing/open-app-path.util';
import { PlatformService } from './platform.service';

const HOSTS = ['tripilove.com', 'www.tripilove.com'];

/** F28: opens tripilove.com links (shared plans, invites) inside the app. */
@Injectable({ providedIn: 'root' })
export class AppLinksService {
  private readonly platform = inject(PlatformService);
  private readonly router = inject(Router);
  private readonly referral = inject(ReferralService);
  private readonly zone = inject(NgZone);

  start(): void {
    if (!this.platform.isNative) return;
    void App.addListener('appUrlOpen', ({ url }) => this.zone.run(() => this.open(url)));
  }

  private open(url: string): void {
    if (!URL.canParse(url)) return;
    const { protocol, hostname, pathname, search } = new URL(url);
    if (protocol !== 'https:' || !HOSTS.includes(hostname)) return;
    // The boot capture only saw https://localhost/, so an invite code has to be read again once the link is open.
    const go = () => void openAppPath(this.router, pathname + search).then(() => this.referral.captureFromUrl());
    if (this.router.navigated) go();
    else this.router.events.pipe(filter(e => e instanceof NavigationEnd), take(1)).subscribe(go); // cold start
  }
}
