import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ClientIp, Public } from '../auth/decorators.js';
import { SetupDto, SetupTokenDto } from './setup.dto.js';
import { SetupService } from './setup.service.js';

@Public()
@Controller('setup')
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  @Get('status')
  status() {
    return this.setup.status();
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('token')
  @HttpCode(204)
  verifyToken(@Body() dto: SetupTokenDto) {
    this.setup.verifyToken(dto.token);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  run(@Body() dto: SetupDto, @ClientIp() ip: string | null) {
    return this.setup.run(dto, ip);
  }
}
