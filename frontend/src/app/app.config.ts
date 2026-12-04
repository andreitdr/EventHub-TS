import { provideHttpClient, withInterceptors, withXsrfConfiguration } from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { MAT_FORM_FIELD_DEFAULT_OPTIONS } from '@angular/material/form-field';
import { MatIconRegistry } from '@angular/material/icon';
import { provideRouter, TitleStrategy, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { AppTitleStrategy } from './core/title-strategy';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth.interceptor';
import { AuthService } from './core/auth.service';
import { NotificationsService } from './core/notifications.service';
import { SetupState } from './core/setup-state';
import { ThemeService } from './core/theme.service';

/** Before the first page renders: is setup needed, who is signed in, and which theme applies. */
async function bootstrapState() {
  const setup = inject(SetupState);
  const auth = inject(AuthService);
  const theme = inject(ThemeService);
  const notifications = inject(NotificationsService);
  inject(MatIconRegistry).setDefaultFontSetClass('material-symbols-outlined');
  try {
    const status = await setup.load();
    // Before a database is configured the API serves only the setup routes.
    if (status.stage === 'database') return;
    const me = await auth.refresh();
    await theme.load();
    if (me.authenticated) void notifications.start().catch(() => undefined);
  } catch {
    // The API is unreachable: pages show their own errors when they load data.
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    // Angular sends the XSRF-TOKEN cookie back as X-XSRF-TOKEN on every same-origin write; the API checks it.
    provideHttpClient(withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }), withInterceptors([authInterceptor])),
    provideAppInitializer(bootstrapState),
    { provide: TitleStrategy, useClass: AppTitleStrategy },
    // Outlined, rounded fields everywhere; hints and errors may wrap instead of being cut off.
    { provide: MAT_FORM_FIELD_DEFAULT_OPTIONS, useValue: { appearance: 'outline', subscriptSizing: 'dynamic' } },
  ],
};
