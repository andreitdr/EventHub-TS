import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasRole, type Role } from '../users/role.js';
import { SESSION_COOKIE } from './auth.constants.js';
import {
  ALLOW_MFA_PENDING,
  ALLOW_PASSWORD_CHANGE_PENDING,
  type AuthenticatedRequest,
  IS_PUBLIC,
  REQUIRED_ROLE,
} from './decorators.js';
import { SessionsService } from './sessions.service.js';

/**
 * Global guard: every route needs a signed-in, fully authenticated user unless marked @Public().
 * Also enforces @RequireRole() and the forced password change.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const targets = [context.getHandler(), context.getClass()];
    const flag = (key: string) => this.reflector.getAllAndOverride<boolean>(key, targets) === true;

    const token = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
    if (token) {
      const resolved = await this.sessions.resolve(token);
      if (resolved) {
        req.user = resolved.user;
        req.session = resolved.session;
      }
    }

    if (flag(IS_PUBLIC)) return true;

    if (!req.user || !req.session) throw new UnauthorizedException('Please sign in to continue.');

    if (req.session.mfaPending) {
      if (flag(ALLOW_MFA_PENDING)) return true;
      throw new UnauthorizedException({ message: 'Finish signing in with your authentication code.', code: 'MFA_REQUIRED' });
    }

    if (req.user.mustChangePassword && !flag(ALLOW_PASSWORD_CHANGE_PENDING)) {
      throw new ForbiddenException({
        message: 'You must choose a new password before continuing.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
    }

    const role = this.reflector.getAllAndOverride<Role | undefined>(REQUIRED_ROLE, targets);
    if (role && !hasRole(req.user.role, role)) {
      throw new ForbiddenException('You do not have permission to do this.');
    }
    return true;
  }
}
