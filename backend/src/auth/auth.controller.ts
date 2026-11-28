import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { toUserDto, type UserDto } from '../users/user.dto.js';
import type { User } from '../users/user.entity.js';
import { AUTH_THROTTLE } from '../common/throttle.js';
import { ChangePasswordDto, LoginDto, RegisterDto, UsernameDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';
import {
  AllowMfaPending,
  AllowPasswordChangePending,
  type AuthenticatedRequest,
  CurrentSession,
  CurrentUser,
  Public,
} from './decorators.js';
import type { Session } from './session.entity.js';
import type { SessionContext } from './sessions.service.js';

export function sessionContext(req: AuthenticatedRequest): SessionContext {
  return { ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null };
}

const STRICT = AUTH_THROTTLE;

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** The current sign-in state. Public so the app can ask before anyone signs in. */
  @Public()
  @Get('me')
  me(@Req() req: AuthenticatedRequest): { authenticated: boolean; mfaPending: boolean; user: UserDto | null } {
    if (!req.user || !req.session) return { authenticated: false, mfaPending: false, user: null };
    if (req.session.mfaPending) return { authenticated: false, mfaPending: true, user: null };
    return { authenticated: true, mfaPending: false, user: toUserDto(req.user) };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('username-available')
  async usernameAvailable(@Query() query: UsernameDto) {
    return { available: await this.auth.isUsernameAvailable(query.username) };
  }

  @Public()
  @Throttle(STRICT)
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return this.auth.register(dto, res, sessionContext(req));
  }

  @Public()
  @Throttle(STRICT)
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(dto, res, sessionContext(req));
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.session, res);
  }

  @AllowPasswordChangePending()
  @Throttle(STRICT)
  @Post('change-password')
  @HttpCode(200)
  async changePassword(
    @CurrentUser() user: User,
    @CurrentSession() session: Session,
    @Body() dto: ChangePasswordDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return { user: await this.auth.changePassword(user, session, dto, res, sessionContext(req)) };
  }

  /** Cancels a half-finished 2FA sign-in. */
  @AllowMfaPending()
  @Post('cancel-mfa')
  @HttpCode(204)
  async cancelMfa(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.session, res);
  }
}
