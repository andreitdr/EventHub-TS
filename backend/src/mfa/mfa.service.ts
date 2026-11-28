import { ConflictException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { generateSecret, generateURI, verify } from 'otplib';
import QRCode from 'qrcode';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { PasswordsService } from '../auth/passwords.service.js';
import { decrypt, encrypt, sha256 } from '../common/crypto.js';
import { fieldError } from '../common/validation.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { User } from '../users/user.entity.js';
import { RecoveryCode } from './recovery-code.entity.js';

const STEP_SECONDS = 30;
const RECOVERY_CODE_COUNT = 10;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function normaliseRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function newRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** Authenticator-app (TOTP) second factor and its one-time recovery codes. */
@Injectable()
export class MfaService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RecoveryCode) private readonly codes: Repository<RecoveryCode>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly passwords: PasswordsService,
    private readonly audit: AuditService,
  ) {}

  async status(userId: string) {
    const user = await this.users.findOneByOrFail({ id: userId });
    const recoveryCodesLeft = await this.codes.countBy({ userId, usedAt: IsNull() });
    return { totpEnabled: user.totpEnabled, recoveryCodesLeft };
  }

  /** Step 1: a new secret, stored encrypted but not active until a code from the app confirms it. */
  async beginSetup(user: User) {
    if (user.totpEnabled) throw new ConflictException('Two-factor authentication is already on. Turn it off first to set it up again.');
    const secret = generateSecret();
    await this.users.update({ id: user.id }, { totpSecretEnc: encrypt(secret, this.config.mfaEncryptionKey), totpLastStep: null });
    const otpauthUrl = generateURI({ issuer: this.config.webauthn.rpName, label: user.username, secret });
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 });
    return { secret, otpauthUrl, qrDataUrl };
  }

  /** Step 2: the first valid code turns 2FA on and returns recovery codes, shown once. */
  async confirmSetup(user: User, code: string, ip: string | null): Promise<{ recoveryCodes: string[] }> {
    if (user.totpEnabled) throw new ConflictException('Two-factor authentication is already on.');
    if (!(await this.checkTotp(user.id, code))) throw fieldError('code', 'That code is not correct. Check the time on your phone and try again.');
    const recoveryCodes = await this.dataSource.transaction(async (m) => {
      await m.getRepository(User).update({ id: user.id }, { totpEnabled: true });
      return this.replaceRecoveryCodes(m.getRepository(RecoveryCode), user.id);
    });
    await this.audit.record({ actor: user, action: 'mfa.totp_enabled', targetType: 'user', targetId: user.id, ip });
    return { recoveryCodes };
  }

  async disable(user: User, password: string, ip: string | null): Promise<void> {
    const withHash = await this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.id = :id', { id: user.id }).getOneOrFail();
    if (!(await this.passwords.verify(password, withHash.passwordHash))) throw fieldError('password', 'Your password is not correct.');
    await this.dataSource.transaction(async (m) => {
      await m.getRepository(User).update({ id: user.id }, { totpEnabled: false, totpSecretEnc: null, totpLastStep: null });
      await m.getRepository(RecoveryCode).delete({ userId: user.id });
    });
    await this.audit.record({ actor: user, action: 'mfa.totp_disabled', targetType: 'user', targetId: user.id, ip });
  }

  async regenerateRecoveryCodes(user: User, code: string, ip: string | null): Promise<{ recoveryCodes: string[] }> {
    if (!user.totpEnabled) throw new ConflictException('Turn on two-factor authentication first.');
    if (!(await this.checkTotp(user.id, code))) throw fieldError('code', 'That code is not correct.');
    const recoveryCodes = await this.replaceRecoveryCodes(this.codes, user.id);
    await this.audit.record({ actor: user, action: 'mfa.recovery_codes_regenerated', targetType: 'user', targetId: user.id, ip });
    return { recoveryCodes };
  }

  /** Second factor at sign-in: a 6-digit app code, or a recovery code (each works once). */
  async verifySecondFactor(user: User, code: string): Promise<'totp' | 'recovery'> {
    const trimmed = code.trim();
    if (/^\d{6}$/.test(trimmed)) {
      if (await this.checkTotp(user.id, trimmed)) return 'totp';
    } else if (await this.useRecoveryCode(user.id, trimmed)) {
      return 'recovery';
    }
    throw new UnauthorizedException({
      message: 'That code is not correct.',
      details: [{ field: 'code', message: 'That code is not correct.' }],
    });
  }

  /** Verifies a TOTP code (±1 step for clock drift) and refuses a step already used. */
  async checkTotp(userId: string, code: string): Promise<boolean> {
    if (!/^\d{6}$/.test(code.trim())) return false;
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect(['u.totpSecretEnc', 'u.totpLastStep'])
      .where('u.id = :id', { id: userId })
      .getOne();
    if (!user?.totpSecretEnc) return false;
    const secret = decrypt(user.totpSecretEnc, this.config.mfaEncryptionKey);
    const result = await verify({ secret, token: code.trim(), epochTolerance: STEP_SECONDS });
    if (!result.valid) return false;
    const step = Math.floor(Date.now() / 1000 / STEP_SECONDS) + (result.delta ?? 0);
    // Conditional update: only one request can claim a given step, even concurrently.
    const claimed = await this.users
      .createQueryBuilder()
      .update(User)
      .set({ totpLastStep: String(step) })
      .where('id = :id AND (totp_last_step IS NULL OR totp_last_step < :step)', { id: userId, step })
      .execute();
    return !!claimed.affected;
  }

  private async useRecoveryCode(userId: string, code: string): Promise<boolean> {
    const hash = sha256(normaliseRecoveryCode(code));
    const result = await this.codes.update({ userId, codeHash: hash, usedAt: IsNull() }, { usedAt: new Date() });
    return !!result.affected;
  }

  private async replaceRecoveryCodes(repo: Repository<RecoveryCode>, userId: string): Promise<string[]> {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
    await repo.delete({ userId });
    await repo.insert(codes.map((c) => ({ userId, codeHash: sha256(normaliseRecoveryCode(c)) })));
    return codes;
  }
}
