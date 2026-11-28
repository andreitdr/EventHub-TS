import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository, type SelectQueryBuilder } from 'typeorm';
import { likePattern, type Page, toPage } from '../common/pagination.js';
import { Registration } from '../registrations/registration.entity.js';
import { hasRole, Role } from '../users/role.js';
import { toUserSummary } from '../users/user.dto.js';
import type { User } from '../users/user.entity.js';
import { EventTag } from './event-tag.entity.js';
import { type EventDto, eventStatus, type RegistrationBlock } from './event-view.js';
import { EventEntity } from './event.entity.js';
import type { EventListQueryDto } from './events.dto.js';

const SORT_COLUMNS = {
  startsAt: 'e.startsAt',
  title: 'LOWER(e.title)',
  location: 'LOWER(l.name)',
} as const;

/** Read side of events: lists, details, and the DTO every feature returns. */
@Injectable()
export class EventsQueryService {
  constructor(
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    @InjectRepository(EventTag) private readonly tags: Repository<EventTag>,
    @InjectRepository(Registration) private readonly registrations: Repository<Registration>,
  ) {}

  base(): SelectQueryBuilder<EventEntity> {
    return this.events
      .createQueryBuilder('e')
      .innerJoinAndSelect('e.location', 'l')
      .innerJoinAndSelect('e.owner', 'o')
      .leftJoinAndSelect('e.category', 'c');
  }

  async list(viewer: User, query: EventListQueryDto): Promise<Page<EventDto>> {
    const qb = this.base();
    switch (query.scope) {
      case 'upcoming':
        qb.where('e.startsAt > now()');
        break;
      case 'running':
        qb.where('e.startsAt <= now() AND e.endsAt > now()');
        break;
      case 'past':
        qb.where('e.endsAt <= now()');
        break;
      case 'mine':
        qb.where('e.ownerId = :viewerId', { viewerId: viewer.id });
        break;
      case 'registered':
        qb.where('EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = :viewerId)', {
          viewerId: viewer.id,
        });
        break;
      case 'all':
        qb.where('1 = 1');
        break;
    }
    if (query.q) {
      const p = likePattern(query.q);
      qb.andWhere(new Brackets((w) => w.where('e.title ILIKE :p', { p }).orWhere('e.description ILIKE :p').orWhere('l.name ILIKE :p')));
    }
    if (query.categoryId) qb.andWhere('e.categoryId = :categoryId', { categoryId: query.categoryId });
    if (query.locationId) qb.andWhere('e.locationId = :locationId', { locationId: query.locationId });
    if (query.tag) {
      qb.andWhere('EXISTS (SELECT 1 FROM event_tags t WHERE t.event_id = e.id AND t.tag = :tag)', { tag: query.tag });
    }

    const total = await qb.getCount();
    const direction = query.order === 'desc' ? 'DESC' : 'ASC';
    // Joins are many-to-one, so OFFSET/LIMIT on the joined rows pages correctly.
    const rows = await qb
      .orderBy(SORT_COLUMNS[query.sort], direction)
      .addOrderBy('e.startsAt', 'ASC')
      .addOrderBy('e.id', 'ASC')
      .offset((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .getMany();

    return toPage(await this.toDtos(rows, viewer), total, query.page, query.pageSize);
  }

  async findOne(id: string, viewer: User): Promise<EventDto> {
    const event = await this.base().where('e.id = :id', { id }).getOne();
    if (!event) throw new NotFoundException('Event not found.');
    return (await this.toDtos([event], viewer))[0];
  }

  /** Builds DTOs for a page of events with three queries in total, not one per event. */
  async toDtos(events: EventEntity[], viewer: User): Promise<EventDto[]> {
    if (!events.length) return [];
    const ids = events.map((e) => e.id);

    const [tagRows, countRows, mine] = await Promise.all([
      this.tags.find({ where: { eventId: In(ids) }, order: { tag: 'ASC' } }),
      this.registrations
        .createQueryBuilder('r')
        .select('r.eventId', 'eventId')
        .addSelect('COUNT(*)::int', 'count')
        .where('r.eventId IN (:...ids)', { ids })
        .groupBy('r.eventId')
        .getRawMany<{ eventId: string; count: number }>(),
      this.registrations.find({ select: { eventId: true }, where: { eventId: In(ids), userId: viewer.id } }),
    ]);

    const tagsByEvent = new Map<string, string[]>();
    for (const t of tagRows) tagsByEvent.set(t.eventId, [...(tagsByEvent.get(t.eventId) ?? []), t.tag]);
    const counts = new Map(countRows.map((r) => [r.eventId, r.count]));
    const registered = new Set(mine.map((r) => r.eventId));
    const now = new Date();

    return events.map((e) => {
      const count = counts.get(e.id) ?? 0;
      const status = eventStatus(e.startsAt, e.endsAt, now);
      const isOwner = e.ownerId === viewer.id;
      const isRegistered = registered.has(e.id);
      let block: RegistrationBlock = null;
      if (isOwner) block = 'OWNER';
      else if (isRegistered) block = 'REGISTERED';
      else if (status !== 'upcoming') block = 'STARTED';
      else if (count >= e.capacity) block = 'FULL';
      return {
        id: e.id,
        title: e.title,
        description: e.description,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        status,
        location: { id: e.location.id, name: e.location.name, address: e.location.address },
        category: e.category ? { id: e.category.id, name: e.category.name } : null,
        tags: tagsByEvent.get(e.id) ?? [],
        capacity: e.capacity,
        registrationCount: count,
        spotsLeft: Math.max(0, e.capacity - count),
        owner: toUserSummary(e.owner),
        coverUrl: e.coverUpdatedAt ? `/api/events/${e.id}/cover?v=${e.coverUpdatedAt.getTime()}` : null,
        viewer: {
          isOwner,
          isRegistered,
          canEdit: isOwner && status === 'upcoming' && hasRole(viewer.role, Role.ORGANIZER),
          canRegister: block === null,
          registrationBlock: block,
        },
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
      };
    });
  }
}
