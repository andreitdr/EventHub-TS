import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomToken, safeEqual } from '../common/crypto.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { CONFIG_STORE, type ConfigStore } from '../config/config-store.js';

export const SETUP_TOKEN_HEADER = 'x-setup-token';

/**
 * The one-time setup token. It comes from SETUP_TOKEN, or is generated once and kept in the config file, so it
 * stays the same across restarts (and across the switch from the database step to the accounts step) until the
 * first admin exists.
 */
@Injectable()
export class SetupTokenHolder {
  private readonly logger = new Logger('Setup');
  private token: string | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CONFIG_STORE) private readonly store: ConfigStore,
  ) {}

  /** Makes the token available and prints it (setup is still needed). */
  issue(): void {
    let source: string;
    if (process.env.SETUP_TOKEN?.trim()) {
      this.token = process.env.SETUP_TOKEN.trim();
      source = 'from SETUP_TOKEN';
    } else if (this.config.setupToken) {
      this.token = this.config.setupToken;
      source = 'saved in the config file';
    } else {
      const token = randomToken(18);
      this.store.update((c) => ({ ...c, setup: { token } }));
      this.token = token;
      source = 'new, saved in the config file until setup is done';
    }
    this.logger.warn(`EventHub is not set up yet. Setup token (${source}): ${this.token}`);
  }

  get active(): boolean {
    return this.token !== null;
  }

  matches(value: unknown): boolean {
    return this.token !== null && typeof value === 'string' && safeEqual(value.trim(), this.token);
  }

  /** Setup is complete: the token stops working and is removed from the config file. */
  revoke(): void {
    this.token = null;
    if (this.store.read().setup) this.store.update((c) => ({ ...c, setup: null }));
  }
}

export function wrongTokenError(): ForbiddenException {
  return new ForbiddenException({
    message: 'The setup token is not correct. Copy it from the start script output or the backend logs.',
    details: [{ field: 'token', message: 'The setup token is not correct.' }],
  });
}

/** Requires the setup token in the X-Setup-Token header. */
@Injectable()
export class SetupTokenGuard implements CanActivate {
  constructor(private readonly holder: SetupTokenHolder) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.holder.active) throw new GoneException('EventHub is already set up.');
    const header = context.switchToHttp().getRequest<Request>().headers[SETUP_TOKEN_HEADER];
    if (!this.holder.matches(header)) throw wrongTokenError();
    return true;
  }
}
