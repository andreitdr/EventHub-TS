import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { Response } from 'express';
import { type EntityManager, LessThan, Not, Repository } from 'typeorm';
import { randomToken, sha256 } from '../common/crypto.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';
import {
  MFA_PENDING_MS,
  SESSION_ABSOLUTE_MS,
  SESSION_COOKIE,
  SESSION_IDLE_MS,
  SESSION_TOUCH_MS,
} from './auth.constants.js';
import { SessionEvents } from './session-events.js';
import { Session } from './session.entity.js';

export interface SessionContext {
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly events: SessionEvents,
  ) {}

  /** Creates a session and sets its cookie. Returns the session row. */
  async start(res: Response, userId: string, ctx: SessionContext, opts: { mfaPending?: boolean } = {}) {
    const token = randomToken();
    const now = new Date();
    const lifetime = opts.mfaPending ? MFA_PENDING_MS : SESSION_ABSOLUTE_MS;
    const session = await this.sessions.save(
      this.sessions.create({
        userId,
        tokenHash: sha256(token),
        mfaPending: !!opts.mfaPending,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + lifetime),
        ip: ctx.ip,
        userAgent: ctx.userAgent?.slice(0, 300) ?? null,
      }),
    );
    this.setCookie(res, token);
    return session;
  }

  /**
   * Resolves a cookie token to its session and user. Ends sessions that expired, went idle, or whose user
   * is no longer active. The user is read fresh every time, so role changes apply at once.
   */
  async resolve(token: string): Promise<{ session: Session; user: User } | null> {
    if (!token || token.length > 100) return null;
    const session = await this.sessions.findOneBy({ tokenHash: sha256(token) });
    if (!session) return null;

    const now = Date.now();
    const idleExpired = !session.mfaPending && session.lastSeenAt.getTime() + SESSION_IDLE_MS < now;
    if (session.expiresAt.getTime() <= now || idleExpired) {
      await this.revoke(session.id);
      return null;
    }

    const user = await this.users.findOneBy({ id: session.userId });
    if (!user || user.status !== UserStatus.ACTIVE) {
      await this.revoke(session.id);
      return null;
    }

    if (now - session.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
      session.lastSeenAt = new Date(now);
      await this.sessions.update({ id: session.id }, { lastSeenAt: session.lastSeenAt });
    }
    return { session, user };
  }

  /**
   * Replaces a session with a fresh one (new token), e.g. after the second factor or a password change.
   * Prevents fixation: the token used before the privilege change stops working.
   */
  async rotate(res: Response, old: Session, ctx: SessionContext) {
    await this.revoke(old.id);
    return this.start(res, old.userId, ctx);
  }

  async revoke(sessionId: string): Promise<void> {
    await this.sessions.delete({ id: sessionId });
    this.events.emitRevoked([sessionId]);
  }

  /** Ends every session of a user, optionally keeping one. */
  async revokeAllForUser(userId: string, exceptSessionId?: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(Session) : this.sessions;
    const where = exceptSessionId ? { userId, id: Not(exceptSessionId) } : { userId };
    const rows = await repo.find({ select: { id: true }, where });
    if (!rows.length) return;
    await repo.delete(rows.map((r) => r.id));
    this.events.emitRevoked(rows.map((r) => r.id));
  }

  clearCookie(res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: '/api', httpOnly: true, sameSite: 'strict', secure: this.config.cookieSecure });
  }

  private setCookie(res: Response, token: string) {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.config.cookieSecure,
      path: '/api',
      maxAge: SESSION_ABSOLUTE_MS,
    });
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgeExpired() {
    const result = await this.sessions.delete({ expiresAt: LessThan(new Date()) });
    if (result.affected) this.logger.log(`Removed ${result.affected} expired sessions`);
  }
}
