import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { fieldConflict, fieldError } from '../common/validation.js';
import { NotificationType } from '../notifications/notification.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrganizerRequest } from '../organizer-requests/organizer-request.entity.js';
import { Role, UserStatus } from '../users/role.js';
import { toUserDto, type UserDto } from '../users/user.dto.js';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import type { ChangePasswordDto, LoginDto, RegisterDto } from './auth.dto.js';
import { PasswordsService } from './passwords.service.js';
import type { Session } from './session.entity.js';
import { type SessionContext, SessionsService } from './sessions.service.js';

export interface LoginResult {
  mfaRequired: boolean;
  user: UserDto | null;
}

export interface RegisterResult {
  pendingApproval: boolean;
  user: UserDto | null;
}

const INVALID_LOGIN = 'Incorrect username or password.';

@Injectable()
export class AuthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly passwords: PasswordsService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async isUsernameAvailable(username: string): Promise<boolean> {
    return !(await this.users.usernameExists(username));
  }

  /**
   * Participants are signed in at once. Organizers wait: their account stays blocked until an organizer or
   * admin approves the request.
   */
  async register(dto: RegisterDto, res: Response, ctx: SessionContext): Promise<RegisterResult> {
    const policy = this.passwords.policyError(dto.password, dto.username);
    if (policy) throw fieldError('password', policy);

    const organizer = dto.accountType === 'ORGANIZER';
    const passwordHash = await this.passwords.hash(dto.password);

    let user: User;
    try {
      user = await this.dataSource.transaction(async (m) => {
        const created = await m.getRepository(User).save(
          m.getRepository(User).create({
            username: dto.username,
            passwordHash,
            role: Role.PARTICIPANT,
            status: organizer ? UserStatus.PENDING_APPROVAL : UserStatus.ACTIVE,
          }),
        );
        if (organizer) await m.getRepository(OrganizerRequest).insert({ userId: created.id });
        await this.audit.record(
          { actor: { id: created.id, username: created.username }, action: 'user.registered', targetType: 'user', targetId: created.id, metadata: { accountType: dto.accountType }, ip: ctx.ip },
          m,
        );
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw fieldConflict('username', 'This username is already taken.');
      throw error;
    }

    if (organizer) {
      const approvers = await this.users.activeIdsWithRole([Role.ORGANIZER, Role.ADMIN]);
      await this.notifications.notify(
        approvers,
        NotificationType.ORGANIZER_REQUEST_NEW,
        `${user.username} asked for an organizer account.`,
        { userId: user.id },
      );
      return { pendingApproval: true, user: null };
    }

    await this.sessions.start(res, user.id, ctx);
    const fresh = await this.users.findById(user.id);
    return { pendingApproval: false, user: toUserDto(fresh as User) };
  }

  async login(dto: LoginDto, res: Response, ctx: SessionContext): Promise<LoginResult> {
    const user = await this.users.findByUsernameWithPassword(dto.username);
    // Always verify a hash, so unknown usernames take as long as wrong passwords.
    const ok = await this.passwords.verify(dto.password, user?.passwordHash);
    if (!user || !ok || user.status === UserStatus.DELETED) {
      if (user) await this.audit.record({ actor: { id: user.id, username: user.username }, action: 'auth.login_failed', targetType: 'user', targetId: user.id, ip: ctx.ip });
      throw new UnauthorizedException(INVALID_LOGIN);
    }
    if (user.status === UserStatus.PENDING_APPROVAL) {
      throw new ForbiddenException({
        message: 'Your organizer account is waiting for approval by an organizer or administrator.',
        code: 'ACCOUNT_PENDING',
      });
    }
    if (user.status === UserStatus.REJECTED) {
      throw new ForbiddenException({
        message: 'Your organizer request was rejected. Contact an administrator if you think this is a mistake.',
        code: 'ACCOUNT_REJECTED',
      });
    }

    if (user.totpEnabled) {
      await this.sessions.start(res, user.id, ctx, { mfaPending: true });
      return { mfaRequired: true, user: null };
    }

    await this.sessions.start(res, user.id, ctx);
    await this.audit.record({ actor: { id: user.id, username: user.username }, action: 'auth.login', targetType: 'user', targetId: user.id, metadata: { method: 'password' }, ip: ctx.ip });
    return { mfaRequired: false, user: toUserDto(user) };
  }

  async logout(session: Session | undefined, res: Response): Promise<void> {
    if (session) await this.sessions.revoke(session.id);
    this.sessions.clearCookie(res);
  }

  /** Changes the password, ends the user's other sessions and rotates the current one. */
  async changePassword(user: User, session: Session, dto: ChangePasswordDto, res: Response, ctx: SessionContext): Promise<UserDto> {
    const withHash = await this.users.findByIdWithPassword(user.id);
    if (!withHash || !(await this.passwords.verify(dto.currentPassword, withHash.passwordHash))) {
      throw fieldError('currentPassword', 'Your current password is not correct.');
    }
    const policy = this.passwords.policyError(dto.newPassword, user.username);
    if (policy) throw fieldError('newPassword', policy);
    if (await this.passwords.verify(dto.newPassword, withHash.passwordHash)) {
      throw fieldError('newPassword', 'Choose a password different from the current one.');
    }

    const passwordHash = await this.passwords.hash(dto.newPassword);
    await this.dataSource.getRepository(User).update({ id: user.id }, { passwordHash, mustChangePassword: false });
    await this.sessions.revokeAllForUser(user.id, session.id);
    await this.sessions.rotate(res, session, ctx);
    await this.audit.record({ actor: { id: user.id, username: user.username }, action: 'auth.password_changed', targetType: 'user', targetId: user.id, ip: ctx.ip });
    user.mustChangePassword = false;
    return toUserDto(user);
  }
}
