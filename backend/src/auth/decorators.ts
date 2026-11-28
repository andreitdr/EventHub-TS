import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import type { Session } from './session.entity.js';

export const IS_PUBLIC = 'auth:public';
export const REQUIRED_ROLE = 'auth:role';
export const ALLOW_MFA_PENDING = 'auth:allowMfaPending';
export const ALLOW_PASSWORD_CHANGE_PENDING = 'auth:allowPasswordChangePending';

/** No sign-in needed. The user is still attached when a valid session cookie is present. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Minimum role (roles nest: ADMIN > ORGANIZER > PARTICIPANT). */
export const RequireRole = (role: Role) => SetMetadata(REQUIRED_ROLE, role);

/** Reachable with a session that has a correct password but no second factor yet. */
export const AllowMfaPending = () => SetMetadata(ALLOW_MFA_PENDING, true);

/** Reachable while the user must still replace a temporary password. */
export const AllowPasswordChangePending = () => SetMetadata(ALLOW_PASSWORD_CHANGE_PENDING, true);

export interface AuthenticatedRequest extends Request {
  user?: User;
  session?: Session;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): User => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().user as User;
});

export const CurrentSession = createParamDecorator((_: unknown, ctx: ExecutionContext): Session => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().session as Session;
});

/** Client IP (Express resolves X-Forwarded-For because `trust proxy` is set to one hop). */
export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string | null => {
  return ctx.switchToHttp().getRequest<Request>().ip ?? null;
});
