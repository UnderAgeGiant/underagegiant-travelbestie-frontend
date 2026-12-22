import type { Router } from '@angular/router';
import { shareRedirectPath } from './share-redirect.util';

/**
 * Follows a backend-issued in-app route (notification rows and push taps, contracts §9). Only ever an in-app
 * path — '//host' is protocol-relative, so it's excluded too. Router navigation, not window.location.href:
 * a hard reload would blank the in-memory access token. A row older than 2026-10-03 may still say
 * /?share=<id>; map it like the boot shim.
 *
 * Angular's default onSameUrlNavigation ('ignore') makes navigateByUrl(path) a silent no-op when the Router
 * already tracks `path` — which happens after signal-only view switches (NavFacadeService.onLogoClick()) leave
 * its URL stale. Bouncing through a skipLocationChange hop to '/' (never a real target) makes it fire.
 */
export function openAppPath(router: Router, url: unknown): void {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return;
  const path = (url.startsWith('/?') ? shareRedirectPath(url.slice(1)) : null) ?? url;
  if (router.url === path) {
    router.navigateByUrl('/', { skipLocationChange: true }).then(() => router.navigateByUrl(path));
  } else {
    router.navigateByUrl(path);
  }
}
