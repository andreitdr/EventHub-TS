import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { Category } from '../categories/category.entity.js';
import { isExclusionViolation } from '../common/db-errors.js';
import { fieldError, fieldUnprocessable } from '../common/validation.js';
import { Location } from '../locations/location.entity.js';
import { NotificationType } from '../notifications/notification.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Registration } from '../registrations/registration.entity.js';
import { hasRole, Role, UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';
import { EventTag } from './event-tag.entity.js';
import { EventEntity } from './event.entity.js';
import { type CreateEventDto, MAX_EVENT_DAYS, type UpdateEventDto } from './events.dto.js';

export interface ConflictingEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function describeWhen(e: Pick<EventEntity, 'startsAt'>): string {
  return e.startsAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

/** Write side of events. Every rule is checked here; the database constraints are the last line of defence. */
@Injectable()
export class EventsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The first event at this location whose time overlaps [startsAt, endsAt). */
  async findConflict(
    locationId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ConflictingEvent | null> {
    const qb = manager
      .getRepository(EventEntity)
      .createQueryBuilder('e')
      .where('e.locationId = :locationId', { locationId })
      .andWhere(`tstzrange(e.startsAt, e.endsAt, '[)') && tstzrange(:startsAt, :endsAt, '[)')`, { startsAt, endsAt })
      .orderBy('e.startsAt', 'ASC');
    if (excludeId) qb.andWhere('e.id <> :excludeId', { excludeId });
    const e = await qb.getOne();
    return e ? { id: e.id, title: e.title, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString() } : null;
  }

  async create(dto: CreateEventDto, owner: User, ip: string | null): Promise<string> {
    this.checkTimes(dto.startsAt, dto.endsAt);
    try {
      return await this.dataSource.transaction(async (m) => {
        await this.checkLocationAndCategory(m, dto.locationId, dto.capacity, dto.categoryId ?? null);
        const event = await m.getRepository(EventEntity).save(
          m.getRepository(EventEntity).create({
            ownerId: owner.id,
            title: dto.title,
            description: dto.description,
            startsAt: dto.startsAt,
            endsAt: dto.endsAt,
            locationId: dto.locationId,
            categoryId: dto.categoryId ?? null,
            capacity: dto.capacity,
          }),
        );
        await this.replaceTags(m, event.id, dto.tags ?? []);
        await this.audit.record({ actor: owner, action: 'event.created', targetType: 'event', targetId: event.id, metadata: { title: event.title }, ip }, m);
        return event.id;
      });
    } catch (e) {
      throw await this.mapOverlap(e, dto.locationId, dto.startsAt, dto.endsAt);
    }
  }

  async update(id: string, dto: UpdateEventDto, actor: User, ip: string | null): Promise<string> {
    let changedWhenOrWhere = false;
    let registrantIds: string[] = [];
    let title = '';
    let next: { locationId: string; startsAt: Date; endsAt: Date } | null = null;
    try {
      await this.dataSource.transaction(async (m) => {
        // Locked so a registration can't slip in while capacity is being lowered.
        const event = await this.lockEvent(m, id);
        if (event.ownerId !== actor.id) throw new ForbiddenException('Only the organizer who owns this event can edit it.');
        if (event.startsAt <= new Date()) {
          throw new UnprocessableEntityException('This event has already started and can no longer be edited.');
        }

        const startsAt = dto.startsAt ?? event.startsAt;
        const endsAt = dto.endsAt ?? event.endsAt;
        const locationId = dto.locationId ?? event.locationId;
        const capacity = dto.capacity ?? event.capacity;
        const categoryId = dto.categoryId === undefined ? event.categoryId : dto.categoryId;
        next = { locationId, startsAt, endsAt };

        if (dto.startsAt || dto.endsAt) this.checkTimes(startsAt, endsAt);
        await this.checkLocationAndCategory(m, locationId, capacity, categoryId, locationId === event.locationId);

        const registered = await m.getRepository(Registration).countBy({ eventId: id });
        if (capacity < registered) {
          throw fieldUnprocessable('capacity', `${registered} people are already registered, so capacity can't be lower than ${registered}.`);
        }

        changedWhenOrWhere =
          startsAt.getTime() !== event.startsAt.getTime() ||
          endsAt.getTime() !== event.endsAt.getTime() ||
          locationId !== event.locationId;
        title = dto.title ?? event.title;

        await m.getRepository(EventEntity).update(
          { id },
          {
            title,
            description: dto.description ?? event.description,
            startsAt,
            endsAt,
            locationId,
            categoryId,
            capacity,
            updatedAt: new Date(),
          },
        );
        if (dto.tags) await this.replaceTags(m, id, dto.tags);
        if (changedWhenOrWhere) {
          registrantIds = (await m.getRepository(Registration).find({ select: { userId: true }, where: { eventId: id } })).map((r) => r.userId);
        }
        await this.audit.record({ actor, action: 'event.updated', targetType: 'event', targetId: id, metadata: { title, fields: Object.keys(dto) }, ip }, m);
      });
    } catch (e) {
      const target = next as { locationId: string; startsAt: Date; endsAt: Date } | null;
      if (target) throw await this.mapOverlap(e, target.locationId, target.startsAt, target.endsAt, id);
      throw e;
    }

    if (changedWhenOrWhere) {
      await this.notifications.notify(
        registrantIds,
        NotificationType.EVENT_UPDATED,
        `"${title}" changed its date, time or location. Check the new details.`,
        { eventId: id },
      );
    }
    return id;
  }

  /** The owner can delete their event; admins can delete any event (moderation). */
  async remove(id: string, actor: User, ip: string | null): Promise<void> {
    const { event, registrantIds } = await this.dataSource.transaction(async (m) => {
      const event = await this.lockEvent(m, id);
      const isOwner = event.ownerId === actor.id;
      if (!isOwner && actor.role !== Role.ADMIN) throw new ForbiddenException('Only the owner or an admin can delete this event.');
      const registrantIds = (await m.getRepository(Registration).find({ select: { userId: true }, where: { eventId: id } })).map((r) => r.userId);
      await m.getRepository(EventEntity).delete({ id });
      await this.audit.record(
        { actor, action: 'event.deleted', targetType: 'event', targetId: id, metadata: { title: event.title, owner: event.ownerId, registrations: registrantIds.length, byAdmin: !isOwner }, ip },
        m,
      );
      return { event, registrantIds };
    });

    const upcoming = event.endsAt > new Date();
    if (upcoming) {
      await this.notifications.notify(
        registrantIds,
        NotificationType.EVENT_DELETED,
        `"${event.title}" (${describeWhen(event)}) was cancelled.`,
        { title: event.title },
      );
    }
    if (event.ownerId !== actor.id) {
      await this.notifications.notify(
        [event.ownerId],
        NotificationType.EVENT_DELETED,
        `An administrator removed your event "${event.title}".`,
        { title: event.title },
      );
    }
  }

  /** Hands an event to another organizer or admin. */
  async transfer(id: string, toUserId: string, actor: User, ip: string | null): Promise<void> {
    const event = await this.dataSource.transaction(async (m) => {
      const event = await this.lockEvent(m, id);
      if (event.ownerId !== actor.id && actor.role !== Role.ADMIN) {
        throw new ForbiddenException('Only the owner or an admin can transfer this event.');
      }
      await this.checkNewOwner(m, toUserId, event.ownerId);
      // An owner can't attend their own event.
      await m.getRepository(Registration).delete({ eventId: id, userId: toUserId });
      await m.getRepository(EventEntity).update({ id }, { ownerId: toUserId });
      await this.audit.record({ actor, action: 'event.transferred', targetType: 'event', targetId: id, metadata: { title: event.title, from: event.ownerId, to: toUserId }, ip }, m);
      return event;
    });
    await this.notifications.notify(
      [toUserId],
      NotificationType.EVENT_TRANSFERRED,
      `${actor.username} handed the event "${event.title}" over to you. You are now its organizer.`,
      { eventId: id },
    );
  }

  /** Moves every event a user owns to another organizer (admins only, e.g. before demoting or when someone leaves). */
  async transferAll(fromUserId: string, toUserId: string, actor: User, ip: string | null): Promise<number> {
    const ids = await this.dataSource.transaction(async (m) => {
      await this.checkNewOwner(m, toUserId, fromUserId);
      const events = await m.getRepository(EventEntity).find({ select: { id: true }, where: { ownerId: fromUserId } });
      const ids = events.map((e) => e.id);
      if (!ids.length) return ids;
      await m.getRepository(Registration).delete({ eventId: In(ids), userId: toUserId });
      await m.getRepository(EventEntity).update({ ownerId: fromUserId }, { ownerId: toUserId });
      await this.audit.record({ actor, action: 'event.bulk_transferred', targetType: 'user', targetId: fromUserId, metadata: { to: toUserId, count: ids.length }, ip }, m);
      return ids;
    });
    if (ids.length) {
      await this.notifications.notify(
        [toUserId],
        NotificationType.EVENT_TRANSFERRED,
        `${actor.username} handed ${ids.length} event(s) over to you.`,
        { eventIds: ids },
      );
    }
    return ids.length;
  }

  // --- helpers -------------------------------------------------------------------------------------------

  private async lockEvent(m: EntityManager, id: string): Promise<EventEntity> {
    const event = await m
      .getRepository(EventEntity)
      .createQueryBuilder('e')
      .setLock('pessimistic_write')
      .where('e.id = :id', { id })
      .getOne();
    if (!event) throw new NotFoundException('Event not found.');
    return event;
  }

  private checkTimes(startsAt: Date, endsAt: Date) {
    if (startsAt.getTime() <= Date.now()) throw fieldError('startsAt', 'The start must be in the future.');
    if (endsAt.getTime() <= startsAt.getTime()) throw fieldError('endsAt', 'The end must be after the start.');
    if (endsAt.getTime() - startsAt.getTime() > MAX_EVENT_DAYS * DAY_MS) {
      throw fieldError('endsAt', `An event can last at most ${MAX_EVENT_DAYS} days.`);
    }
  }

  private async checkLocationAndCategory(
    m: EntityManager,
    locationId: string,
    capacity: number,
    categoryId: string | null,
    allowArchived = false,
  ) {
    const location = await m.getRepository(Location).findOneBy({ id: locationId });
    if (!location || (location.archivedAt && !allowArchived)) throw fieldError('locationId', 'Choose a location from the list.');
    if (location.maxCapacity !== null && capacity > location.maxCapacity) {
      throw fieldUnprocessable('capacity', `${location.name} holds at most ${location.maxCapacity} people.`);
    }
    if (categoryId && !(await m.getRepository(Category).existsBy({ id: categoryId }))) {
      throw fieldError('categoryId', 'Choose a category from the list.');
    }
  }

  private async checkNewOwner(m: EntityManager, toUserId: string, currentOwnerId: string) {
    if (toUserId === currentOwnerId) throw fieldError('toUserId', 'This user already owns the event.');
    const target = await m.getRepository(User).findOneBy({ id: toUserId });
    if (!target || target.status !== UserStatus.ACTIVE || !hasRole(target.role, Role.ORGANIZER)) {
      throw fieldError('toUserId', 'Events can only be handed to an active organizer or admin.');
    }
  }

  private async replaceTags(m: EntityManager, eventId: string, tags: string[]) {
    await m.getRepository(EventTag).delete({ eventId });
    if (tags.length) await m.getRepository(EventTag).insert(tags.map((tag) => ({ eventId, tag })));
  }

  /** Turns the exclusion-constraint violation into a 409 that names the event in the way. */
  private async mapOverlap(error: unknown, locationId: string, startsAt: Date, endsAt: Date, excludeId?: string): Promise<unknown> {
    if (!isExclusionViolation(error, 'events_no_overlap')) return error;
    const conflict = await this.findConflict(locationId, startsAt, endsAt, excludeId);
    const message = conflict
      ? `This location is already booked from ${conflict.startsAt.slice(0, 16).replace('T', ' ')} to ${conflict.endsAt.slice(0, 16).replace('T', ' ')} UTC by "${conflict.title}".`
      : 'This location is already booked at that time.';
    return new ConflictException({ message, details: [{ field: 'startsAt', message }], code: 'LOCATION_OVERLAP' });
  }
}
