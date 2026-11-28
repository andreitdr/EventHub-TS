import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type UrlTree } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { authGuard, roleGuard } from './guards';
import type { User } from './models';

const user = (over: Partial<User> = {}): User => ({
  id: 'u1',
  username: 'alice',
  role: 'PARTICIPANT',
  status: 'ACTIVE',
  mustChangePassword: false,
  totpEnabled: false,
  themeId: null,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});

describe('auth', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });
  afterEach(() => http.verify());

  it('signs in and exposes the user and nested roles', async () => {
    const done = auth.login('alice', 'pw');
    http.expectOne('/api/auth/login').flush({ mfaRequired: false, user: user({ role: 'ORGANIZER' }) });
    await done;
    expect(auth.authenticated()).toBe(true);
    expect(auth.hasRole('PARTICIPANT')).toBe(true);
    expect(auth.hasRole('ORGANIZER')).toBe(true);
    expect(auth.hasRole('ADMIN')).toBe(false);
  });

  it('remembers a pending second factor', async () => {
    const done = auth.login('alice', 'pw');
    http.expectOne('/api/auth/login').flush({ mfaRequired: true, user: null });
    await done;
    expect(auth.authenticated()).toBe(false);
    expect(auth.mfaPending()).toBe(true);
  });

  it('guards: sign-in, forced password change and roles', () => {
    const run = (guard: typeof authGuard) => TestBed.runInInjectionContext(() => guard({} as never, { url: '/dashboard' } as never));
    expect(router.serializeUrl(run(authGuard) as UrlTree)).toBe('/login?returnUrl=%2Fdashboard');
    auth.setUser(user({ mustChangePassword: true }));
    expect(router.serializeUrl(run(authGuard) as UrlTree)).toBe('/change-password');
    auth.setUser(user());
    expect(run(authGuard)).toBe(true);
    expect(router.serializeUrl(run(roleGuard('ORGANIZER')) as UrlTree)).toBe('/forbidden');
    auth.setUser(user({ role: 'ADMIN' }));
    expect(run(roleGuard('ORGANIZER'))).toBe(true);
  });

  it('the interceptor sends an expired session back to sign-in', async () => {
    auth.setUser(user());
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    TestBed.inject(HttpClient).get('/api/events').subscribe({ error: () => undefined });
    http.expectOne('/api/events').flush({ message: 'Please sign in to continue.' }, { status: 401, statusText: 'Unauthorized' });
    expect(auth.authenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], expect.objectContaining({ queryParams: expect.objectContaining({ expired: 1 }) }));
  });

  it('the interceptor sends a forced password change to its page', () => {
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    TestBed.inject(HttpClient).get('/api/events').subscribe({ error: () => undefined });
    http.expectOne('/api/events').flush({ message: 'x', code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403, statusText: 'Forbidden' });
    expect(navigate).toHaveBeenCalledWith(['/change-password']);
  });

  it('a wrong password does not redirect', () => {
    const navigate = vi.spyOn(router, 'navigate');
    TestBed.inject(HttpClient).post('/api/auth/login', {}).subscribe({ error: () => undefined });
    http.expectOne('/api/auth/login').flush({ message: 'Incorrect username or password.' }, { status: 401, statusText: 'Unauthorized' });
    expect(navigate).not.toHaveBeenCalled();
  });
});
