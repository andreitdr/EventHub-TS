import { Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public } from '../auth/decorators.js';
import type { User } from '../users/user.entity.js';
import { CalendarService } from './calendar.service.js';

const ICS = 'text/calendar; charset=utf-8';

@Controller()
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get('events/:id/calendar.ics')
  @Header('Content-Type', ICS)
  @Header('Content-Disposition', 'attachment; filename="event.ics"')
  forEvent(@Param('id', ParseUUIDPipe) id: string) {
    return this.calendar.forEvent(id);
  }

  @Get('me/calendar.ics')
  @Header('Content-Type', ICS)
  @Header('Content-Disposition', 'attachment; filename="my-events.ics"')
  mine(@CurrentUser() user: User) {
    return this.calendar.forUser(user.id);
  }

  @Get('me/calendar-feed')
  async feedStatus(@CurrentUser() user: User) {
    return { enabled: await this.calendar.hasFeed(user.id) };
  }

  /** Creates a new private feed URL; any previous one stops working. */
  @Post('me/calendar-feed')
  @HttpCode(200)
  createFeed(@CurrentUser() user: User) {
    return this.calendar.createFeedToken(user.id);
  }

  @Delete('me/calendar-feed')
  @HttpCode(204)
  revokeFeed(@CurrentUser() user: User) {
    return this.calendar.revokeFeedToken(user.id);
  }

  /** For calendar apps, which can't send the sign-in cookie: the secret token in the URL is the credential. */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('calendar/feed/:file')
  @Header('Content-Type', ICS)
  @Header('Cache-Control', 'private, max-age=300')
  feed(@Param('file') file: string) {
    return this.calendar.forFeedToken(file.replace(/\.ics$/, ''));
  }
}
