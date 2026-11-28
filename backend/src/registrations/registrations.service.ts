import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { type Page, toPage } from '../common/pagination.js';
import { EventEntity } from '../events/event.entity.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { Registration } from './registration.entity.js';

export interface AttendeeDto {
  userId: string;
  username: string;
  registeredAt: string;
}

@Injectable()
export class RegistrationsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Registration) private readonly registrations: Repository<Registration>,
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    private readonly audit: AuditService,
  ) {}

  /**
   * Registers the user. The event row is locked for the count-then-insert, so the last seat can't be taken
   * twice; the unique constraint stops duplicate registrations even if the client double-clicks.
   */
  async register(eventId: string, user: User, ip: string | null): Promise<void> {
    try {
      await this.dataSource.transaction(async (m) => {
        const event = await m
          .getRepository(EventEntity)
          .createQueryBuilder('e')
          .setLock('pessimistic_write')
          .where('e.id = :eventId', { eventId })
          .getOne();
        if (!event) throw new NotFoundException('Event not found.');
        if (event.ownerId === user.id) throw new UnprocessableEntityException("You can't register for your own event.");
        if (event.startsAt <= new Date()) {
          throw new UnprocessableEntityException('Registration is closed: this event has already started or ended.');
        }
        const repo = m.getRepository(Registration);
        if (await repo.existsBy({ eventId, userId: user.id })) {
          throw new ConflictException('You are already registered for this event.');
        }
        const taken = await repo.countBy({ eventId });
        if (taken >= event.capacity) throw new ConflictException({ message: 'Sorry, this event is full.', code: 'EVENT_FULL' });
        await repo.insert({ eventId, userId: user.id });
        await this.audit.record({ actor: user, action: 'registration.created', targetType: 'event', targetId: eventId, metadata: { title: event.title }, ip }, m);
      });
    } catch (e) {
      if (isUniqueViolation(e, 'registrations_event_user_unique')) {
        throw new ConflictException('You are already registered for this event.');
      }
      throw e;
    }
  }

  /** Cancelling frees the seat. Allowed until the event starts. */
  async cancel(eventId: string, user: User, ip: string | null): Promise<void> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('Event not found.');
    if (event.startsAt <= new Date()) {
      throw new UnprocessableEntityException("This event has already started, so the registration can't be cancelled.");
    }
    const result = await this.registrations.delete({ eventId, userId: user.id });
    if (!result.affected) throw new NotFoundException('You are not registered for this event.');
    await this.audit.record({ actor: user, action: 'registration.cancelled', targetType: 'event', targetId: eventId, metadata: { title: event.title }, ip });
  }

  /** Who is coming. Only the event's owner and admins may see names. */
  async attendees(eventId: string, viewer: User, page: number, pageSize: number): Promise<Page<AttendeeDto>> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('Event not found.');
    if (event.ownerId !== viewer.id && viewer.role !== Role.ADMIN) {
      throw new ForbiddenException('Only the organizer of this event can see who registered.');
    }
    const [rows, total] = await this.registrations.findAndCount({
      where: { eventId },
      relations: { user: true },
      order: { createdAt: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return toPage(
      rows.map((r) => ({
        userId: r.userId,
        username: r.user.status === 'DELETED' ? 'Deleted user' : r.user.username,
        registeredAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize,
    );
  }
}
