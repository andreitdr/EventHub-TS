import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { PasswordsService } from '../auth/passwords.service.js';
import { SessionsService } from '../auth/sessions.service.js';
import { randomPassword } from '../common/crypto.js';
import { likePattern, type Page, toPage } from '../common/pagination.js';
import { EventsService } from '../events/events.service.js';
import { RecoveryCode } from '../mfa/recovery-code.entity.js';
import { NotificationType } from '../notifications/notification.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Passkey } from '../passkeys/passkey.entity.js';
import { countOtherAdmins, lockAdminChanges } from '../users/admin-lock.js';
import { hasRole, Role, UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';

export interface AdminUserDto {
  id: string;
  username: string;
  role: Role;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  passkeyCount: number;
  ownedEventCount: number;
  lastSeenAt: string | null;
  createdAt: string;
}

const ROLE_LABEL: Record<Role, string> = { PARTICIPANT: 'Participant', ORGANIZER: 'Organizer', ADMIN: 'Admin' };

@Injectable()
export class AdminService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly passwords: PasswordsService,
    private readonly sessions: SessionsService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async listUsers(opts: { q?: string; role?: Role; status?: UserStatus; page: number; pageSize: number }): Promise<Page<AdminUserDto>> {
    const where: string[] = ["u.status <> 'DELETED'"];
    const params: unknown[] = [];
    if (opts.q) {
      params.push(likePattern(opts.q));
      where.push(`u.username ILIKE $${params.length}`);
    }
    if (opts.role) {
      params.push(opts.role);
      where.push(`u.role = $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      where.push(`u.status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const [{ total }] = (await this.dataSource.query(`SELECT COUNT(*)::int AS total FROM users u WHERE ${whereSql}`, params)) as Array<{ total: number }>;
    const rows = (await this.dataSource.query(
      `SELECT u.id, u.username, u.role, u.status, u.must_change_password, u.totp_enabled, u.created_at,
              (SELECT COUNT(*)::int FROM passkeys p WHERE p.user_id = u.id) AS passkeys,
              (SELECT COUNT(*)::int FROM events e WHERE e.owner_id = u.id) AS events,
              (SELECT MAX(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen
       FROM users u WHERE ${whereSql}
       ORDER BY u.username ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, opts.pageSize, (opts.page - 1) * opts.pageSize],
    )) as Array<{
      id: string;
      username: string;
      role: Role;
      status: UserStatus;
      must_change_password: boolean;
      totp_enabled: boolean;
      created_at: Date;
      passkeys: number;
      events: number;
      last_seen: Date | null;
    }>;
    return toPage(
      rows.map((r) => ({
        id: r.id,
        username: r.username,
        role: r.role,
        status: r.status,
        mustChangePassword: r.must_change_password,
        totpEnabled: r.totp_enabled,
        passkeyCount: r.passkeys,
        ownedEventCount: r.events,
        lastSeenAt: r.last_seen?.toISOString() ?? null,
        createdAt: r.created_at.toISOString(),
      })),
      total,
      opts.page,
      opts.pageSize,
    );
  }

  /**
   * Changes a role. There is always at least one active admin: the last one can't be demoted (they promote a
   * successor first). Organizers keep their events when demoted, but can't create or edit any more.
   */
  async changeRole(userId: string, role: Role, actor: User, ip: string | null): Promise<void> {
    const { user, previous } = await this.dataSource.transaction(async (m) => {
      await lockAdminChanges(m);
      const user = await m.getRepository(User).findOneBy({ id: userId });
      if (!user || user.status === UserStatus.DELETED) throw new NotFoundException('User not found.');
      if (user.status !== UserStatus.ACTIVE) {
        throw new UnprocessableEntityException('Only active accounts can change role. Decide on the organizer request first.');
      }
      if (user.role === role) return { user, previous: role };
      if (user.role === Role.ADMIN && (await countOtherAdmins(m, user.id)) === 0) {
        throw new ConflictException({
          message: 'EventHub needs at least one admin. Promote someone else to admin first.',
          code: 'LAST_ADMIN',
        });
      }
      await m.getRepository(User).update({ id: userId }, { role });
      await this.audit.record({ actor, action: 'user.role_changed', targetType: 'user', targetId: userId, metadata: { username: user.username, from: user.role, to: role }, ip }, m);
      return { user, previous: user.role };
    });
    if (previous === role) return;

    const demotedFromOrganizer = hasRole(previous, Role.ORGANIZER) && !hasRole(role, Role.ORGANIZER);
    const extra = demotedFromOrganizer ? ' Your existing events stay, but you can no longer create or edit events.' : '';
    await this.notifications.notify(
      [user.id],
      NotificationType.ROLE_CHANGED,
      `${actor.username} changed your role from ${ROLE_LABEL[previous]} to ${ROLE_LABEL[role]}.${extra}`,
      { from: previous, to: role },
    );
  }

  /** Lets a rejected organizer applicant use the app as a participant. */
  async activateAsParticipant(userId: string, actor: User, ip: string | null): Promise<void> {
    const user = await this.dataSource.getRepository(User).findOneBy({ id: userId });
    if (!user || user.status === UserStatus.DELETED) throw new NotFoundException('User not found.');
    if (user.status !== UserStatus.REJECTED) throw new ConflictException('Only rejected accounts can be activated this way.');
    await this.dataSource.getRepository(User).update({ id: userId }, { status: UserStatus.ACTIVE, role: Role.PARTICIPANT });
    await this.audit.record({ actor, action: 'user.activated', targetType: 'user', targetId: userId, metadata: { username: user.username }, ip });
  }

  /**
   * Account recovery: a temporary password the user must replace at their next sign-in. All their sessions end.
   * With `resetMfa`, their authenticator app and passkeys are removed too (for a lost phone).
   */
  async resetPassword(userId: string, resetMfa: boolean, actor: User, ip: string | null): Promise<{ temporaryPassword: string }> {
    if (userId === actor.id) throw new UnprocessableEntityException('Use "Change password" on your own account page.');
    const user = await this.dataSource.getRepository(User).findOneBy({ id: userId });
    if (!user || user.status === UserStatus.DELETED) throw new NotFoundException('User not found.');

    const temporaryPassword = randomPassword(16);
    const passwordHash = await this.passwords.hash(temporaryPassword);
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(User).update(
        { id: userId },
        resetMfa
          ? { passwordHash, mustChangePassword: true, totpEnabled: false, totpSecretEnc: null }
          : { passwordHash, mustChangePassword: true },
      );
      if (resetMfa) {
        await m.getRepository(RecoveryCode).delete({ userId });
        await m.getRepository(Passkey).delete({ userId });
      }
      await this.sessions.revokeAllForUser(userId, undefined, m);
      await this.audit.record({ actor, action: 'user.password_reset', targetType: 'user', targetId: userId, metadata: { username: user.username, resetMfa }, ip }, m);
    });
    return { temporaryPassword };
  }

  transferEvents(fromUserId: string, toUserId: string, actor: User, ip: string | null): Promise<number> {
    return this.events.transferAll(fromUserId, toUserId, actor, ip);
  }
}
