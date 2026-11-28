import { Injectable, type MessageEvent, type OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { filter, interval, map, merge, type Observable, Subject, takeUntil } from 'rxjs';
import { type EntityManager, In, IsNull, Repository } from 'typeorm';
import { type Page, toPage } from '../common/pagination.js';
import { Notification, NotificationType } from './notification.entity.js';

export interface NotificationDto {
  id: string;
  type: NotificationType;
  message: string;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

interface HubEvent {
  /** null: every connected client. */
  userId: string | null;
  event: MessageEvent;
}

export const HEARTBEAT_MS = 25_000;

/**
 * Stores notifications and pushes them live to connected clients over Server-Sent Events.
 * The hub is in-process; with several backend instances it would move to Postgres LISTEN/NOTIFY or Redis.
 */
@Injectable()
export class NotificationsService implements OnApplicationShutdown {
  private readonly hub = new Subject<HubEvent>();
  private readonly shutdown$ = new Subject<void>();

  constructor(@InjectRepository(Notification) private readonly notifications: Repository<Notification>) {}

  /** Save one notification per recipient and push them. Pass `manager` to write inside a transaction. */
  async notify(
    userIds: string[],
    type: NotificationType,
    message: string,
    payload: Record<string, unknown> = {},
    manager?: EntityManager,
  ): Promise<void> {
    const unique = [...new Set(userIds)];
    if (!unique.length) return;
    const repo = manager ? manager.getRepository(Notification) : this.notifications;
    const rows = await repo.save(unique.map((userId) => repo.create({ userId, type, message, payload })));
    for (const row of rows) this.hub.next({ userId: row.userId, event: { type: 'notification', data: toDto(row) } });
  }

  /** Push a non-persistent event to every connected client (e.g. a theme changed). */
  broadcast(type: string, data: Record<string, unknown>) {
    this.hub.next({ userId: null, event: { type, data } });
  }

  stream(userId: string, until: Observable<unknown>): Observable<MessageEvent> {
    const events = this.hub.pipe(
      filter((e) => e.userId === null || e.userId === userId),
      map((e) => e.event),
    );
    const heartbeat = interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ type: 'ping', data: {} })));
    return merge(events, heartbeat).pipe(takeUntil(merge(until, this.shutdown$)));
  }

  async list(userId: string, page: number, pageSize: number, unreadOnly = false): Promise<Page<NotificationDto>> {
    const [rows, total] = await this.notifications.findAndCount({
      where: unreadOnly ? { userId, readAt: IsNull() } : { userId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return toPage(rows.map(toDto), total, page, pageSize);
  }

  unreadCount(userId: string): Promise<number> {
    return this.notifications.countBy({ userId, readAt: IsNull() });
  }

  /** Mark the given notifications (or all, when ids is empty) as read. Only the caller's own. */
  async markRead(userId: string, ids: string[]): Promise<void> {
    const where = ids.length ? { userId, id: In(ids), readAt: IsNull() } : { userId, readAt: IsNull() };
    await this.notifications.update(where, { readAt: new Date() });
  }

  async allForUser(userId: string): Promise<NotificationDto[]> {
    const rows = await this.notifications.find({ where: { userId }, order: { createdAt: 'DESC' } });
    return rows.map(toDto);
  }

  /** Ends open streams so the HTTP server can close on SIGTERM. */
  onApplicationShutdown() {
    this.shutdown$.next();
    this.shutdown$.complete();
  }
}

function toDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    type: n.type,
    message: n.message,
    payload: n.payload,
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
  };
}
