import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, Length, Matches } from 'class-validator';
import type { Response } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { sessionContext } from '../auth/auth.controller.js';
import { AllowMfaPending, type AuthenticatedRequest, ClientIp, CurrentSession, CurrentUser } from '../auth/decorators.js';
import type { Session } from '../auth/session.entity.js';
import { SessionsService } from '../auth/sessions.service.js';
import { toUserDto } from '../users/user.dto.js';
import type { User } from '../users/user.entity.js';
import { CODE_THROTTLE } from '../common/throttle.js';
import { MfaService } from './mfa.service.js';

class TotpCodeDto {
  @IsString({ message: 'Enter the 6-digit code from your app.' })
  @Matches(/^\s*\d{6}\s*$/, { message: 'Enter the 6-digit code from your app.' })
  code: string;
}

class SecondFactorDto {
  /** A 6-digit app code or a recovery code like abcde-fghij. */
  @IsString({ message: 'Enter your code.' }) @Length(6, 20, { message: 'Enter the 6-digit code or a recovery code.' }) code: string;
}

class PasswordDto {
  @IsString({ message: 'Enter your password.' }) @Length(1, 128, { message: 'Enter your password.' }) password: string;
}

@Controller('auth/mfa')
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  @Get('status')
  status(@CurrentUser() user: User) {
    return this.mfa.status(user.id);
  }

  @Post('totp/setup')
  @HttpCode(200)
  setup(@CurrentUser() user: User) {
    return this.mfa.beginSetup(user);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('totp/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: User, @Body() dto: TotpCodeDto, @ClientIp() ip: string | null) {
    return this.mfa.confirmSetup(user, dto.code, ip);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Delete('totp')
  @HttpCode(204)
  disable(@CurrentUser() user: User, @Body() dto: PasswordDto, @ClientIp() ip: string | null) {
    return this.mfa.disable(user, dto.password, ip);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('recovery-codes')
  @HttpCode(200)
  regenerate(@CurrentUser() user: User, @Body() dto: TotpCodeDto, @ClientIp() ip: string | null) {
    return this.mfa.regenerateRecoveryCodes(user, dto.code, ip);
  }

  /** Finishes a password sign-in. Five tries a minute: six digits must not be guessable. */
  @AllowMfaPending()
  @Throttle(CODE_THROTTLE)
  @Post('verify')
  @HttpCode(200)
  async verify(
    @CurrentUser() user: User,
    @CurrentSession() session: Session,
    @Body() dto: SecondFactorDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!session.mfaPending) throw new ForbiddenException('You are already signed in.');
    const method = await this.mfa.verifySecondFactor(user, dto.code);
    await this.sessions.rotate(res, session, sessionContext(req));
    await this.audit.record({ actor: user, action: 'auth.login', targetType: 'user', targetId: user.id, metadata: { method: `password+${method}` }, ip: req.ip ?? null });
    const status = await this.mfa.status(user.id);
    return { user: toUserDto(user), recoveryCodesLeft: status.recoveryCodesLeft, usedRecoveryCode: method === 'recovery' };
  }
}
