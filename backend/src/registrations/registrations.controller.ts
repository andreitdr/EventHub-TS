import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ClientIp, CurrentUser, RequireRole } from '../auth/decorators.js';
import { PageQueryDto } from '../common/pagination.js';
import { EventsQueryService } from '../events/events-query.service.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { RegistrationsService } from './registrations.service.js';

@Controller('events/:eventId')
export class RegistrationsController {
  constructor(
    private readonly registrations: RegistrationsService,
    private readonly events: EventsQueryService,
  ) {}

  /** Returns the updated event so the UI can refresh spots left in one round trip. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('registrations')
  async register(@Param('eventId', ParseUUIDPipe) eventId: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    await this.registrations.register(eventId, user, ip);
    return this.events.findOne(eventId, user);
  }

  @Delete('registrations/me')
  @HttpCode(204)
  cancel(@Param('eventId', ParseUUIDPipe) eventId: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.registrations.cancel(eventId, user, ip);
  }

  @RequireRole(Role.ORGANIZER)
  @Get('attendees')
  attendees(@Param('eventId', ParseUUIDPipe) eventId: string, @CurrentUser() user: User, @Query() q: PageQueryDto) {
    return this.registrations.attendees(eventId, user, q.page, q.pageSize);
  }
}
