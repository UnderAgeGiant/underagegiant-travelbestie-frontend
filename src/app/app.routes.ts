import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { aboutSeo, aiPlanningSeo, firstPlanSeo, guidesSeo, karmaHistorySeo, myTripsSeo, notFoundSeo, planSeo, privacySeo, dataDeletionSeo, preferencesSeo, publicProfileSeo, sharedPendingSeo, termsSeo, tooManyRequestsSeo, updateRequiredSeo } from './core/seo/seo-pages';
import { cityGuideSlugGuard } from './features/city-guide/city-guide.guard';
import { landingGuard } from './features/shell/landing.guard';
import { PlatformService } from './core/platform/platform.service';

export const routes: Routes = [
  {
    path: '',
    canActivate: [landingGuard],
    data: { mode: 'landing' },
    loadComponent: () => import('./features/shell/shell.component').then(m => m.ShellComponent),
  },
  {
    path: 'plan',
    data: { seo: planSeo, mode: 'editor' },
    loadComponent: () => import('./features/shell/shell.component').then(m => m.ShellComponent),
  },
  {
    path: 'about',
    data: { seo: aboutSeo },
    loadComponent: () => import('./features/about/about.component').then(m => m.AboutComponent),
  },
  {
    path: 'guides',
    data: { seo: guidesSeo },
    loadComponent: () => import('./features/city-guide/guides-index.component').then(m => m.GuidesIndexComponent),
  },
  {
    path: 'terms',
    data: { seo: termsSeo },
    loadComponent: () => import('./features/legal/terms.component').then(m => m.TermsComponent),
  },
  {
    path: 'privacy',
    data: { seo: privacySeo },
    loadComponent: () => import('./features/legal/privacy.component').then(m => m.PrivacyComponent),
  },
  {
    path: 'data-deletion',
    data: { seo: dataDeletionSeo },
    loadComponent: () => import('./features/legal/data-deletion.component').then(m => m.DataDeletionComponent),
  },
  {
    path: 'karma-history',
    canActivate: [authGuard],
    data: { seo: karmaHistorySeo },
    loadComponent: () => import('./features/karma-history/karma-history.component').then(m => m.KarmaHistoryComponent),
  },
  {
    path: 'preferences',
    canActivate: [authGuard],
    data: { seo: preferencesSeo },
    loadComponent: () => import('./features/preferences/preferences-page.component').then(m => m.PreferencesPageComponent),
  },
  // Old path. Backend-issued notification urls (e.g. trophy "/profile?focus=…#trofeos") still point here;
  // the redirect keeps their query params and fragment.
  { path: 'profile', redirectTo: 'preferences' },
  {
    path: 'my-trips',
    canActivate: [authGuard],
    data: { seo: myTripsSeo },
    loadComponent: () => import('./features/my-trips/my-trips-page.component').then(m => m.MyTripsPageComponent),
  },
  {
    path: 'first-plan',
    canActivate: [authGuard],
    data: { seo: firstPlanSeo },
    loadComponent: () => import('./features/first-plan/first-plan-start.component').then(m => m.FirstPlanStartComponent),
  },
  {
    path: 'ai-planning',
    data: { seo: aiPlanningSeo },
    loadComponent: () => import('./features/ai-planning/ai-planning-page.component').then(m => m.AiPlanningPageComponent),
  },
  {
    path: 'shared/:id',
    data: { seo: sharedPendingSeo },
    loadComponent: () => import('./features/shared-trip/shared-trip.component').then(m => m.SharedTripComponent),
  },
  {
    path: 'ciudad/:slug',
    canMatch: [cityGuideSlugGuard],
    data: { seoManaged: true },
    loadComponent: () => import('./features/city-guide/city-guide.component').then(m => m.CityGuideComponent),
  },
  {
    path: 'u/:username',
    data: { seo: publicProfileSeo },
    loadComponent: () => import('./features/public-profile/public-profile.component').then(m => m.PublicProfileComponent),
  },
  {
    path: 'demasiadas-visitas',
    data: { seo: tooManyRequestsSeo },
    loadComponent: () => import('./features/too-many-requests/too-many-requests.component').then(m => m.TooManyRequestsComponent),
  },
  {
    // F28: an unsupported app version ends here; the web can always leave.
    path: 'update-required',
    canDeactivate: [() => !inject(PlatformService).isNative],
    data: { seo: updateRequiredSeo },
    loadComponent: () => import('./features/update-required/update-required.component').then(m => m.UpdateRequiredComponent),
  },
  {
    path: '**',
    data: { seo: notFoundSeo },
    loadComponent: () => import('./features/not-found/not-found.component').then(m => m.NotFoundComponent),
  },
];
