import { Body, Controller, Get, HttpCode, type MessageEvent, Post, Query, Sse } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { type Observable, startWith } from 'rxjs';
import { CurrentSession, CurrentUser } from '../auth/decorators.js';
import { SessionEvents } from '../auth/session-events.js';
import type { Session } from '../auth/session.entity.js';
import { PageQueryDto } from '../common/pagination.js';
import type { User } from '../users/user.entity.js';
import { NotificationsService } from './notifications.service.js';

class ListNotificationsQueryDto extends PageQueryDto {
  // Query strings are text: "false" must not become true.
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() unreadOnly?: boolean;
}

class MarkReadDto {
  /** Leave empty to mark everything as read. */
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('4', { each: true }) ids?: string[];
}

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly sessionEvents: SessionEvents,
  ) {}

  @Get()
  list(@CurrentUser() user: User, @Query() query: ListNotificationsQueryDto) {
    return this.notifications.list(user.id, query.page, query.pageSize, query.unreadOnly);
  }

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: User) {
    return { count: await this.notifications.unreadCount(user.id) };
  }

  @Post('read')
  @HttpCode(204)
  async markRead(@CurrentUser() user: User, @Body() body: MarkReadDto) {
    await this.notifications.markRead(user.id, body.ids ?? []);
  }

  /** Live stream. Closes when the session that opened it ends. */
  @Sse('stream')
  stream(@CurrentUser() user: User, @CurrentSession() session: Session): Observable<MessageEvent> {
    return this.notifications
      .stream(user.id, this.sessionEvents.revokedSession(session.id))
      .pipe(startWith({ type: 'ready', data: {} } as MessageEvent));
  }
}
