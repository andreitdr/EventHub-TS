import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import ical, { ICalCalendarMethod } from 'ical-generator';
import { Repository } from 'typeorm';
import { randomToken, sha256 } from '../common/crypto.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { EventEntity } from '../events/event.entity.js';
import { UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';

/** iCalendar (.ics) export, for one event or for everything a user registered for. */
@Injectable()
export class CalendarService {
  constructor(
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async forEvent(eventId: string): Promise<string> {
    const event = await this.events.findOne({ where: { id: eventId }, relations: { location: true } });
    if (!event) throw new NotFoundException('Event not found.');
    return this.render(`EventHub: ${event.title}`, [event]);
  }

  async forUser(userId: string): Promise<string> {
    const events = await this.events
      .createQueryBuilder('e')
      .innerJoinAndSelect('e.location', 'l')
      .where('EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = :userId)', { userId })
      .andWhere("e.endsAt > now() - interval '30 days'")
      .orderBy('e.startsAt', 'ASC')
      .getMany();
    return this.render('EventHub: my events', events);
  }

  /** Creates (or replaces) the user's private feed token. The token is shown once; only its hash is stored. */
  async createFeedToken(userId: string): Promise<{ url: string }> {
    const token = randomToken(24);
    await this.users.update({ id: userId }, { calendarFeedTokenHash: sha256(token) });
    return { url: `${this.config.appOrigin}/api/calendar/feed/${token}.ics` };
  }

  async revokeFeedToken(userId: string): Promise<void> {
    await this.users.update({ id: userId }, { calendarFeedTokenHash: null });
  }

  async hasFeed(userId: string): Promise<boolean> {
    const row = await this.users
      .createQueryBuilder('u')
      .select('u.id')
      .where('u.id = :userId AND u.calendar_feed_token_hash IS NOT NULL', { userId })
      .getOne();
    return !!row;
  }

  async forFeedToken(token: string): Promise<string> {
    if (!/^[\w-]{20,64}$/.test(token)) throw new NotFoundException('Calendar not found.');
    const user = await this.users
      .createQueryBuilder('u')
      .where('u.calendar_feed_token_hash = :hash', { hash: sha256(token) })
      .getOne();
    if (!user || user.status !== UserStatus.ACTIVE) throw new NotFoundException('Calendar not found.');
    return this.forUser(user.id);
  }

  private render(name: string, events: EventEntity[]): string {
    const cal = ical({ name, prodId: { company: 'EventHub', product: 'EventHub', language: 'EN' } });
    cal.method(ICalCalendarMethod.PUBLISH);
    for (const e of events) {
      cal.createEvent({
        id: `${e.id}@eventhub`,
        start: e.startsAt,
        end: e.endsAt,
        summary: e.title,
        description: e.description,
        location: e.location.address ? `${e.location.name}, ${e.location.address}` : e.location.name,
        url: `${this.config.appOrigin}/events/${e.id}`,
        lastModified: e.updatedAt,
      });
    }
    return cal.toString();
  }
}
