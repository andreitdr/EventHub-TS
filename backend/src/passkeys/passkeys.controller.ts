import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { Transform } from 'class-transformer';
import { IsObject, IsString, IsUUID, Length } from 'class-validator';
import type { Response } from 'express';
import { sessionContext } from '../auth/auth.controller.js';
import { type AuthenticatedRequest, ClientIp, CurrentUser, Public } from '../auth/decorators.js';
import type { User } from '../users/user.entity.js';
import { AUTH_THROTTLE } from '../common/throttle.js';
import { PasskeysService } from './passkeys.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class PasskeyNameDto {
  @Transform(trim) @IsString({ message: 'Give the passkey a name.' }) @Length(1, 64, { message: 'Name must be 1–64 characters.' })
  name: string;
}

class RegisterPasskeyDto extends PasskeyNameDto {
  @IsUUID('4') challengeId: string;
  /** The browser's credential; its contents are verified by SimpleWebAuthn. */
  @IsObject() response: RegistrationResponseJSON;
}

class PasskeyLoginDto {
  @IsUUID('4') challengeId: string;
  @IsObject() response: AuthenticationResponseJSON;
}

@Controller('auth/passkeys')
export class PasskeysController {
  constructor(private readonly passkeys: PasskeysService) {}

  @Get()
  list(@CurrentUser() user: User) {
    return this.passkeys.list(user.id);
  }

  @Post('register/options')
  @HttpCode(200)
  registrationOptions(@CurrentUser() user: User) {
    return this.passkeys.registrationOptions(user);
  }

  @Post('register')
  register(@CurrentUser() user: User, @Body() dto: RegisterPasskeyDto, @ClientIp() ip: string | null) {
    return this.passkeys.register(user, dto.challengeId, dto.name, dto.response, ip);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('login/options')
  @HttpCode(200)
  loginOptions() {
    return this.passkeys.loginOptions();
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: PasskeyLoginDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    return { user: await this.passkeys.login(dto.challengeId, dto.response, res, sessionContext(req)) };
  }

  @Patch(':id')
  @HttpCode(204)
  rename(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PasskeyNameDto) {
    return this.passkeys.rename(user.id, id, dto.name);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string, @ClientIp() ip: string | null) {
    return this.passkeys.remove(user, id, ip);
  }
}
