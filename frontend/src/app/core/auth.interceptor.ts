import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';

/** Routes that answer 401 as part of normal use (wrong password, wrong code), so they must not redirect. */
const NO_REDIRECT = ['/api/auth/login', '/api/auth/mfa/verify', '/api/auth/passkeys/login', '/api/auth/me'];

/**
 * Reacts to session problems in one place: an expired session goes back to sign-in, a pending second factor to
 * the code step, and a required password change to that page.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const auth = inject(AuthService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && !NO_REDIRECT.some((p) => req.url.startsWith(p))) {
        const code = (err.error as { code?: string } | null)?.code;
        if (err.status === 401 && code === 'MFA_REQUIRED') {
          void router.navigate(['/login'], { queryParams: { step: 'code' } });
        } else if (err.status === 401) {
          auth.clear();
          const returnUrl = router.url.startsWith('/login') ? undefined : router.url;
          void router.navigate(['/login'], { queryParams: { returnUrl, expired: 1 } });
        } else if (err.status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') {
          void router.navigate(['/change-password']);
        }
      }
      return throwError(() => err);
    }),
  );
};
