import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import type { Role } from './models';
import { SetupState } from './setup-state';

/** Until setup is done, every page leads to /setup. */
export const setupDoneGuard: CanActivateFn = () => {
  const setup = inject(SetupState);
  return setup.required() ? inject(Router).createUrlTree(['/setup']) : true;
};

/** /setup itself is only reachable while setup is needed. */
export const setupPendingGuard: CanActivateFn = () => {
  const setup = inject(SetupState);
  return setup.required() ? true : inject(Router).createUrlTree(['/login']);
};

/** Signed in, and not in the middle of a forced password change. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.authenticated()) {
    return router.createUrlTree(['/login'], { queryParams: auth.mfaPending() ? { step: 'code' } : { returnUrl: state.url } });
  }
  if (auth.user()?.mustChangePassword) return router.createUrlTree(['/change-password']);
  return true;
};

/** Signed-in users don't need the sign-in and sign-up pages. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.authenticated() ? inject(Router).createUrlTree(['/events']) : true;
};

export const roleGuard =
  (role: Role): CanActivateFn =>
  () => {
    const auth = inject(AuthService);
    return auth.hasRole(role) ? true : inject(Router).createUrlTree(['/forbidden']);
  };
