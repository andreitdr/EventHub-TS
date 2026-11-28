import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { type Page, toPage } from '../common/pagination.js';
import { type EventDto, eventStatus, type EventStatus } from '../events/event-view.js';
import { EventEntity } from '../events/event.entity.js';
import { EventsQueryService } from '../events/events-query.service.js';
import { toUserSummary, type UserSummaryDto } from '../users/user.dto.js';
import type { User } from '../users/user.entity.js';

export type StatsScope = 'upcoming' | 'running' | 'past' | 'all';

export interface EventStatsRow {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: EventStatus;
  location: string;
  owner: UserSummaryDto;
  capacity: number;
  registrationCount: number;
  fillRate: number;
}

export interface RegistrationStats {
  summary: { events: number; registrations: number; capacity: number; fillRate: number };
  page: Page<EventStatsRow>;
}

const SCOPE_SQL: Record<StatsScope, string> = {
  upcoming: 'e.starts_at > now()',
  running: 'e.starts_at <= now() AND e.ends_at > now()',
  past: 'e.ends_at <= now()',
  all: 'true',
};

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    private readonly eventsQuery: EventsQueryService,
  ) {}

  /** Events happening right now, ending soonest first. */
  async running(viewer: User): Promise<EventDto[]> {
    const rows = await this.eventsQuery
      .base()
      .where('e.startsAt <= now() AND e.endsAt > now()')
      .orderBy('e.endsAt', 'ASC')
      .limit(100)
      .getMany();
    return this.eventsQuery.toDtos(rows, viewer);
  }

  /** Registrations per event, with totals. `ownerId` limits it to one organizer's events. */
  async registrations(opts: { scope: StatsScope; ownerId: string | null; page: number; pageSize: number }): Promise<RegistrationStats> {
    const where = [SCOPE_SQL[opts.scope]];
    const params: unknown[] = [];
    if (opts.ownerId) {
      params.push(opts.ownerId);
      where.push(`e.owner_id = $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const counted = `
      SELECT e.id, e.title, e.starts_at, e.ends_at, e.capacity, l.name AS location, u.id AS owner_id, u.username AS owner_username,
             u.status AS owner_status, COUNT(r.id)::int AS registrations
      FROM events e
      JOIN locations l ON l.id = e.location_id
      JOIN users u ON u.id = e.owner_id
      LEFT JOIN registrations r ON r.event_id = e.id
      WHERE ${whereSql}
      GROUP BY e.id, l.name, u.id`;

    const [summaryRow] = (await this.events.query(
      `SELECT COUNT(*)::int AS events, COALESCE(SUM(registrations), 0)::int AS registrations, COALESCE(SUM(capacity), 0)::int AS capacity FROM (${counted}) s`,
      params,
    )) as Array<{ events: number; registrations: number; capacity: number }>;

    const order = opts.scope === 'past' ? 'DESC' : 'ASC';
    const rows = (await this.events.query(
      `${counted} ORDER BY e.starts_at ${order}, e.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, opts.pageSize, (opts.page - 1) * opts.pageSize],
    )) as Array<{
      id: string;
      title: string;
      starts_at: Date;
      ends_at: Date;
      capacity: number;
      location: string;
      owner_id: string;
      owner_username: string;
      owner_status: string;
      registrations: number;
    }>;

    const now = new Date();
    const items: EventStatsRow[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      startsAt: r.starts_at.toISOString(),
      endsAt: r.ends_at.toISOString(),
      status: eventStatus(r.starts_at, r.ends_at, now),
      location: r.location,
      owner: toUserSummary({ id: r.owner_id, username: r.owner_username, status: r.owner_status as never }),
      capacity: r.capacity,
      registrationCount: r.registrations,
      fillRate: r.capacity ? r.registrations / r.capacity : 0,
    }));

    return {
      summary: {
        events: summaryRow.events,
        registrations: summaryRow.registrations,
        capacity: summaryRow.capacity,
        fillRate: summaryRow.capacity ? summaryRow.registrations / summaryRow.capacity : 0,
      },
      page: toPage(items, summaryRow.events, opts.page, opts.pageSize),
    };
  }
}
