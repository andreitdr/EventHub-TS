import { BadRequestException, Body, Controller, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { SetupTokenDto } from '../setup.dto.js';
import type { SetupStatus } from '../setup.service.js';
import { SetupTokenGuard, SetupTokenHolder, wrongTokenError } from '../setup-token.js';
import { DatabaseSetupDto, DiscoverDto } from './database-setup.dto.js';
import { DiscoveryService, isValidHost, parsePorts } from './discovery.service.js';
import { ProvisionerService } from './provisioner.service.js';
import { SetupCompletion } from './setup-completion.js';

/** The database step of setup. Served only while no database is configured (setup mode). */
@Controller('setup')
export class DatabaseSetupController {
  constructor(
    private readonly tokens: SetupTokenHolder,
    private readonly discovery: DiscoveryService,
    private readonly provisioner: ProvisionerService,
    private readonly completion: SetupCompletion,
  ) {}

  @Get('status')
  status(): SetupStatus {
    return { setupRequired: true, stage: 'database', database: null };
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('token')
  @HttpCode(204)
  verifyToken(@Body() dto: SetupTokenDto): void {
    if (!this.tokens.matches(dto.token)) throw wrongTokenError();
  }

  /** Scans for PostgreSQL servers: the usual hosts and ports, or one host and a port range. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(SetupTokenGuard)
  @Post('database/discover')
  @HttpCode(200)
  async discover(@Body() dto: DiscoverDto) {
    if (dto.host === undefined) return { servers: await this.discovery.discover() };
    if (!isValidHost(dto.host)) throw badField('host', 'Enter a host name or IP address.');
    let ports: number[];
    try {
      ports = parsePorts(dto.ports ?? '');
    } catch (e) {
      throw badField('ports', (e as Error).message);
    }
    return { servers: await this.discovery.discover({ host: dto.host, ports }) };
  }

  /** Dry run: connects and reports what setup would do and what stands in its way. Changes nothing. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(SetupTokenGuard)
  @Post('database/test')
  @HttpCode(200)
  test(@Body() dto: DatabaseSetupDto) {
    return this.provisioner.test(dto);
  }

  /** Creates or takes over the database, saves the connection, then the app restarts with it (202). */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(SetupTokenGuard)
  @Post('database')
  @HttpCode(202)
  async provision(@Body() dto: DatabaseSetupDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.provisioner.provision(dto);
    // Switch to the full app only once this answer has been sent.
    res.once('finish', () => this.completion.resolve());
    return result;
  }
}

/** Docker's health check runs during setup too. */
@SkipThrottle()
@Controller('health')
export class SetupModeHealthController {
  @Get()
  check() {
    return { status: 'ok', info: { setup: { status: 'up', stage: 'database' } } };
  }
}

function badField(field: string, message: string): BadRequestException {
  return new BadRequestException({ message, details: [{ field, message }] });
}
