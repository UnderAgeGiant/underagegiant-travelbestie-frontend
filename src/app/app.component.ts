import { Component, effect, inject, untracked } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TrophyCelebrationComponent } from './shared/trophy-celebration/trophy-celebration.component';
import { TripCardDialogComponent } from './features/trip-card/trip-card-dialog.component';
import { TripCardService } from './features/trip-card/trip-card.service';
import { ToastComponent } from './shared/toast/toast.component';
import { ToastService } from './core/ui/toast.service';
import { ReferralService } from './core/referral/referral.service';
import { AppLinksService } from './core/platform/app-links.service';
import { AppVersionService } from './core/platform/app-version.service';
import { BackButtonService } from './core/platform/back-button.service';
import { AuthService } from './core/auth/auth.service';
import { ReferralWelcomeComponent } from './features/referral-welcome/referral-welcome.component';
import { WelcomeBackModalComponent } from './shared/welcome-back-modal/welcome-back-modal.component';

@Component({
    selector: 'app-root',
    imports: [RouterOutlet, TrophyCelebrationComponent, TripCardDialogComponent, ToastComponent, ReferralWelcomeComponent, WelcomeBackModalComponent],
    // The card dialog (city catalog, renderer) loads on its first open, not in the main bundle.
    // The global toast lives here so service messages (plan export, unpublish) show on every route.
    // F90: the welcome-back modal shows once after a deleted account's email registers again.
    // F85: the referral welcome popup loads only when a visitor arrives on an invite link.
    template: `<router-outlet /><tb-trophy-celebration /><tb-welcome-back-modal />@defer (when tripCard.request()) { <tb-trip-card-dialog /> }@if (toastService.message()) { <app-toast [message]="toastService.message()!" (done)="toastService.clear()" /> }@defer (when referral.welcomeCode()) { @if (referral.welcomeCode(); as code) { <tb-referral-welcome [code]="code" /> } }`,
})
export class AppComponent {
    readonly tripCard = inject(TripCardService);
    readonly toastService = inject(ToastService);
    readonly referral = inject(ReferralService);
    private readonly auth = inject(AuthService);

    constructor() {
        // F28: each does nothing on the web. Links register before the router's first navigation, which they wait for.
        inject(AppLinksService).start();
        inject(BackButtonService).start();
        void inject(AppVersionService).check();
        // F81: remember an invite code from the landing URL, then strip it from the address bar.
        this.referral.captureFromUrl();
        // Load the user's own code up front so a copied link or card QR carries it from the first click.
        effect(() => { if (this.auth.isLoggedIn()) untracked(() => void this.referral.loadSummary()); });
    }
}
