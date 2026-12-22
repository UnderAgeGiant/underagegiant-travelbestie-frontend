import { bootstrapApplication } from '@angular/platform-browser';
import { Capacitor } from '@capacitor/core';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { initVercelAnalytics } from './app/core/analytics/vercel-analytics';
import { environment } from './environments/environment';

// The app has no /_vercel/insights to post to.
initVercelAnalytics(environment.production && !Capacitor.isNativePlatform());

bootstrapApplication(AppComponent, appConfig)
  .catch((err) => console.error(err));
