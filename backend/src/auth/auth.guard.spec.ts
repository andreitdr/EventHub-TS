import { type ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { AuthGuard } from './auth.guard.js';
import { ALLOW_MFA_PENDING, ALLOW_PASSWORD_CHANGE_PENDING, IS_PUBLIC, REQUIRED_ROLE } from './decorators.js';
import type { Session } from './session.entity.js';
import type { SessionsService } from './sessions.service.js';

function context(req: object): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

describe('AuthGuard', () => {
  const user = { id: 'u1', role: Role.PARTICIPANT, mustChangePassword: false } as User;
  const session = { id: 's1', mfaPending: false } as Session;
  let meta: Record<string, unknown>;
  let resolved: { user: User; session: Session } | null;

  const reflector = { getAllAndOverride: (key: string) => meta[key] } as unknown as Reflector;
  const sessions = { resolve: vi.fn(async () => resolved) } as unknown as SessionsService;
  const guard = new AuthGuard(reflector, sessions);

  beforeEach(() => {
    meta = {};
    resolved = { user: { ...user }, session: { ...session } };
  });

  it('lets public routes through and still attaches the user', async () => {
    meta[IS_PUBLIC] = true;
    const req: Record<string, unknown> = { cookies: { eh_session: 't' } };
    await expect(guard.canActivate(context(req))).resolves.toBe(true);
    expect(req['user']).toBeDefined();
  });

  it('answers 401 without a valid session', async () => {
    resolved = null;
    await expect(guard.canActivate(context({ cookies: { eh_session: 'bad' } }))).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(context({ cookies: {} }))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('blocks a half-finished 2FA sign-in except on the verify route', async () => {
    resolved!.session.mfaPending = true;
    await expect(guard.canActivate(context({ cookies: { eh_session: 't' } }))).rejects.toBeInstanceOf(UnauthorizedException);
    meta[ALLOW_MFA_PENDING] = true;
    await expect(guard.canActivate(context({ cookies: { eh_session: 't' } }))).resolves.toBe(true);
  });

  it('forces the password change before anything else', async () => {
    resolved!.user.mustChangePassword = true;
    await expect(guard.canActivate(context({ cookies: { eh_session: 't' } }))).rejects.toBeInstanceOf(ForbiddenException);
    meta[ALLOW_PASSWORD_CHANGE_PENDING] = true;
    await expect(guard.canActivate(context({ cookies: { eh_session: 't' } }))).resolves.toBe(true);
  });

  it('checks the minimum role, with nested roles', async () => {
    meta[REQUIRED_ROLE] = Role.ORGANIZER;
    await expect(guard.canActivate(context({ cookies: { eh_session: 't' } }))).rejects.toBeInstanceOf(ForbiddenException);
    resolved!.user.role = Role.ADMIN;
    await expect(guard.canActivate(context({ cookies: { eh_session: 't' } }))).resolves.toBe(true);
  });
});
