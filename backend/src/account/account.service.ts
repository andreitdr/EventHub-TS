import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { PasswordsService } from '../auth/passwords.service.js';
import { Session } from '../auth/session.entity.js';
import { SessionsService } from '../auth/sessions.service.js';
import { fieldError } from '../common/validation.js';
import { EventEntity } from '../events/event.entity.js';
import { MfaService } from '../mfa/mfa.service.js';
import { RecoveryCode } from '../mfa/recovery-code.entity.js';
import { Notification } from '../notifications/notification.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrganizerRequest } from '../organizer-requests/organizer-request.entity.js';
import { Passkey } from '../passkeys/passkey.entity.js';
import { WebauthnChallenge } from '../passkeys/webauthn-challenge.entity.js';
import { Registration } from '../registrations/registration.entity.js';
import { countOtherAdmins, lockAdminChanges } from '../users/admin-lock.js';
import { Role, UserStatus } from '../users/role.js';
import { toUserDto } from '../users/user.dto.js';
import { User } from '../users/user.entity.js';

/** Self-service privacy features: download my data, delete my account. */
@Injectable()
export class AccountService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly passwords: PasswordsService,
    private readonly sessions: SessionsService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Everything EventHub stores about the user, as JSON. Secrets (hashes, keys) are left out. */
  async export(user: User) {
    const m = this.dataSource.manager;
    const [registrations, events, passkeys, sessions, notifications, audit] = await Promise.all([
      m.getRepository(Registration).find({ where: { userId: user.id }, relations: { event: { location: true } }, order: { createdAt: 'ASC' } }),
      m.getRepository(EventEntity).find({ where: { ownerId: user.id }, relations: { location: true, category: true }, order: { startsAt: 'ASC' } }),
      m.getRepository(Passkey).find({ where: { userId: user.id } }),
      m.getRepository(Session).find({ where: { userId: user.id } }),
      this.notifications.allForUser(user.id),
      this.audit.forUser(user.id),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      profile: toUserDto(user),
      registrations: registrations.map((r) => ({
        eventId: r.eventId,
        eventTitle: r.event.title,
        startsAt: r.event.startsAt.toISOString(),
        location: r.event.location.name,
        registeredAt: r.createdAt.toISOString(),
      })),
      eventsOrganized: events.map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        startsAt: e.startsAt.toISOString(),
        endsAt: e.endsAt.toISOString(),
        location: e.location.name,
        category: e.category?.name ?? null,
        capacity: e.capacity,
      })),
      passkeys: passkeys.map((p) => ({ name: p.name, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null })),
      activeSessions: sessions.map((s) => ({ createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), ip: s.ip, userAgent: s.userAgent })),
      notifications,
      activityLog: audit,
    };
  }

  /**
   * Deletes the account. Refused while the user owns events that haven't ended (hand them over or delete them
   * first) and for the last admin. Past events stay, credited to "Deleted user"; personal data is removed.
   */
  async delete(user: User, password: string, code: string | undefined, res: Response, ip: string | null): Promise<void> {
    const withHash = await this.dataSource
      .getRepository(User)
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id: user.id })
      .getOneOrFail();
    if (!(await this.passwords.verify(password, withHash.passwordHash))) throw fieldError('password', 'Your password is not correct.');
    if (user.totpEnabled) {
      if (!code) throw fieldError('code', 'Enter a code from your authenticator app.');
      await this.mfa.verifySecondFactor(user, code);
    }

    await this.dataSource.transaction(async (m) => {
      await lockAdminChanges(m);
      if (user.role === Role.ADMIN && (await countOtherAdmins(m, user.id)) === 0) {
        throw new ConflictException({ message: 'You are the only admin. Promote someone else to admin before deleting your account.', code: 'LAST_ADMIN' });
      }
      const upcoming = await m
        .getRepository(EventEntity)
        .createQueryBuilder('e')
        .where('e.ownerId = :id AND e.endsAt > now()', { id: user.id })
        .getCount();
      if (upcoming) {
        throw new ConflictException({
          message: `You still organize ${upcoming} event(s) that haven't ended. Hand them over to another organizer or delete them first.`,
          code: 'OWNS_UPCOMING_EVENTS',
        });
      }

      const label = `deleted-${user.id.slice(0, 8)}`;
      for (const entity of [Registration, Notification, Passkey, RecoveryCode, OrganizerRequest, WebauthnChallenge]) {
        await m.getRepository(entity).delete({ userId: user.id });
      }
      await this.sessions.revokeAllForUser(user.id, undefined, m);
      await m.getRepository(User).update(
        { id: user.id },
        {
          username: label,
          passwordHash: '!',
          status: UserStatus.DELETED,
          role: Role.PARTICIPANT,
          mustChangePassword: false,
          totpEnabled: false,
          totpSecretEnc: null,
          totpLastStep: null,
          themeId: null,
          calendarFeedTokenHash: null,
        },
      );
      await this.audit.anonymiseActor(user.id, 'Deleted user', m);
      await this.audit.record({ actor: { id: null, username: 'Deleted user' }, action: 'account.deleted', targetType: 'user', targetId: user.id, ip }, m);
    });
    this.sessions.clearCookie(res);
  }
}
