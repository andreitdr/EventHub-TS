import { Body, Controller, Delete, Get, Header, HttpCode, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, Length } from 'class-validator';
import type { Response } from 'express';
import { ClientIp, CurrentUser } from '../auth/decorators.js';
import type { User } from '../users/user.entity.js';
import { AccountService } from './account.service.js';

class DeleteAccountDto {
  @IsString({ message: 'Enter your password.' }) @Length(1, 128, { message: 'Enter your password.' }) password: string;
  @IsOptional() @IsString() @Length(6, 20, { message: 'Enter the 6-digit code or a recovery code.' }) code?: string;
}

@Controller('me')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Get('export')
  @Header('Content-Disposition', 'attachment; filename="eventhub-my-data.json"')
  @Header('Cache-Control', 'no-store')
  export(@CurrentUser() user: User) {
    return this.account.export(user);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Delete()
  @HttpCode(204)
  delete(@CurrentUser() user: User, @Body() dto: DeleteAccountDto, @Res({ passthrough: true }) res: Response, @ClientIp() ip: string | null) {
    return this.account.delete(user, dto.password, dto.code, res, ip);
  }
}
