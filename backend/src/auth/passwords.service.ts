import { Injectable, type OnModuleInit } from '@nestjs/common';
import argon2 from 'argon2';

const COMMON_PASSWORDS = new Set([
  'password123',
  'password1234',
  'qwertyuiop',
  '1234567890',
  '12345678910',
  'iloveyou123',
  'letmein1234',
  'welcome1234',
  'administrator',
  'passw0rd123',
  'eventhub123',
  'eventhub2026',
]);

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** argon2id hashing plus the password policy. */
@Injectable()
export class PasswordsService implements OnModuleInit {
  private dummyHash = '';

  async onModuleInit() {
    // Verified against when a username doesn't exist, so the response takes as long as for a wrong password.
    this.dummyHash = await this.hash('not-a-real-password-just-for-timing');
  }

  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  /** Always runs one verification, even without a stored hash. */
  async verify(password: string, hash: string | null | undefined): Promise<boolean> {
    try {
      const ok = await argon2.verify(hash || this.dummyHash, password);
      return ok && !!hash;
    } catch {
      return false;
    }
  }

  /** Returns the problem with a new password, or null when it is acceptable. */
  policyError(password: string, username: string): string | null {
    if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`;
    if (password.length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters.`;
    if (password.toLowerCase().includes(username.toLowerCase())) return 'Password must not contain your username.';
    if (COMMON_PASSWORDS.has(password.toLowerCase())) return 'This password is too common. Choose another one.';
    if (/^(.)\1+$/.test(password)) return 'Password must not be one repeated character.';
    return null;
  }
}
