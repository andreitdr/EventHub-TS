import { ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { Response } from 'express';
import { Cron, CronExpression } from '@nestjs/schedule';
import { LessThan, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { type SessionContext, SessionsService } from '../auth/sessions.service.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { fieldConflict } from '../common/validation.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { UserStatus } from '../users/role.js';
import { toUserDto, type UserDto } from '../users/user.dto.js';
import { User } from '../users/user.entity.js';
import { Passkey } from './passkey.entity.js';
import { type ChallengeType, WebauthnChallenge } from './webauthn-challenge.entity.js';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface PasskeyDto {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** UUID string → its 16 bytes, used as the stable WebAuthn user handle. */
function uuidBytes(uuid: string): Uint8Array<ArrayBuffer> {
  const hex = uuid.replace(/-/g, '');
  const out = new Uint8Array(new ArrayBuffer(16));
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const PASSKEY_FAILED = 'This passkey could not be verified. Try again, or sign in with your password.';

/**
 * Passkeys (WebAuthn). A passkey sign-in requires user verification (PIN or biometric on the device), so it
 * counts as both factors and skips the TOTP step.
 */
@Injectable()
export class PasskeysService {
  constructor(
    @InjectRepository(Passkey) private readonly passkeys: Repository<Passkey>,
    @InjectRepository(WebauthnChallenge) private readonly challenges: Repository<WebauthnChallenge>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string): Promise<PasskeyDto[]> {
    const rows = await this.passkeys.find({ where: { userId }, order: { createdAt: 'ASC' } });
    return rows.map(toDto);
  }

  async registrationOptions(user: User) {
    const existing = await this.passkeys.find({ where: { userId: user.id } });
    const options = await generateRegistrationOptions({
      rpName: this.config.webauthn.rpName,
      rpID: this.config.webauthn.rpId,
      userName: user.username,
      userID: uuidBytes(user.id),
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports as never })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const challengeId = await this.saveChallenge('registration', options.challenge, user.id);
    return { challengeId, options };
  }

  async register(user: User, challengeId: string, name: string, response: RegistrationResponseJSON, ip: string | null): Promise<PasskeyDto> {
    const challenge = await this.consumeChallenge(challengeId, 'registration', user.id);
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: this.config.appOrigin,
        expectedRPID: this.config.webauthn.rpId,
        requireUserVerification: true,
      });
    } catch {
      throw new UnauthorizedException(PASSKEY_FAILED);
    }
    if (!verification.verified || !verification.registrationInfo) throw new UnauthorizedException(PASSKEY_FAILED);
    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    try {
      const saved = await this.passkeys.save(
        this.passkeys.create({
          userId: user.id,
          credentialId: credential.id,
          publicKey: Buffer.from(credential.publicKey),
          counter: String(credential.counter),
          transports: credential.transports ?? [],
          deviceType: credentialDeviceType,
          backedUp: credentialBackedUp,
          name,
        }),
      );
      await this.audit.record({ actor: user, action: 'passkey.added', targetType: 'user', targetId: user.id, metadata: { name }, ip });
      return toDto(saved);
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'This passkey is already registered.');
      throw e;
    }
  }

  async loginOptions() {
    // No allowCredentials: the browser offers the passkeys it has for this site (discoverable credentials).
    const options = await generateAuthenticationOptions({ rpID: this.config.webauthn.rpId, userVerification: 'required' });
    const challengeId = await this.saveChallenge('authentication', options.challenge, null);
    return { challengeId, options };
  }

  async login(challengeId: string, response: AuthenticationResponseJSON, res: Response, ctx: SessionContext): Promise<UserDto> {
    const challenge = await this.consumeChallenge(challengeId, 'authentication', null);
    const passkey = await this.passkeys.findOneBy({ credentialId: response.id });
    if (!passkey) throw new UnauthorizedException(PASSKEY_FAILED);

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: this.config.appOrigin,
        expectedRPID: this.config.webauthn.rpId,
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(passkey.publicKey),
          counter: Number(passkey.counter),
          transports: passkey.transports as never,
        },
        requireUserVerification: true,
      });
    } catch {
      throw new UnauthorizedException(PASSKEY_FAILED);
    }
    if (!verification.verified) throw new UnauthorizedException(PASSKEY_FAILED);

    const user = await this.users.findOneBy({ id: passkey.userId });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(
        user?.status === UserStatus.PENDING_APPROVAL
          ? 'Your organizer account is waiting for approval by an organizer or administrator.'
          : 'This account cannot sign in.',
      );
    }
    await this.passkeys.update(
      { id: passkey.id },
      { counter: String(verification.authenticationInfo.newCounter), lastUsedAt: new Date(), backedUp: verification.authenticationInfo.credentialBackedUp },
    );
    await this.sessions.start(res, user.id, ctx);
    await this.audit.record({ actor: user, action: 'auth.login', targetType: 'user', targetId: user.id, metadata: { method: 'passkey', passkey: passkey.name }, ip: ctx.ip });
    return toUserDto(user);
  }

  async rename(userId: string, id: string, name: string): Promise<void> {
    const result = await this.passkeys.update({ id, userId }, { name });
    if (!result.affected) throw new NotFoundException('Passkey not found.');
  }

  async remove(user: User, id: string, ip: string | null): Promise<void> {
    const passkey = await this.passkeys.findOneBy({ id, userId: user.id });
    if (!passkey) throw new NotFoundException('Passkey not found.');
    await this.passkeys.delete({ id, userId: user.id });
    await this.audit.record({ actor: user, action: 'passkey.removed', targetType: 'user', targetId: user.id, metadata: { name: passkey.name }, ip });
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgeExpiredChallenges() {
    await this.challenges.delete({ expiresAt: LessThan(new Date()) });
  }

  private async saveChallenge(type: ChallengeType, challenge: string, userId: string | null): Promise<string> {
    const row = await this.challenges.save(
      this.challenges.create({ type, challenge, userId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) }),
    );
    return row.id;
  }

  /** Each challenge works once: it's deleted as it's read. */
  private async consumeChallenge(id: string, type: ChallengeType, userId: string | null): Promise<string> {
    const rows = (await this.challenges.query(
      `DELETE FROM webauthn_challenges WHERE id = $1 AND type = $2 AND user_id IS NOT DISTINCT FROM $3 RETURNING challenge, expires_at`,
      [id, type, userId],
    )) as [Array<{ challenge: string; expires_at: Date }>, number];
    const row = rows[0]?.[0];
    if (!row || row.expires_at.getTime() < Date.now()) {
      throw new UnauthorizedException('This passkey request expired. Please try again.');
    }
    return row.challenge;
  }
}

function toDto(p: Passkey): PasskeyDto {
  return {
    id: p.id,
    name: p.name,
    deviceType: p.deviceType,
    backedUp: p.backedUp,
    createdAt: p.createdAt.toISOString(),
    lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
  };
}
