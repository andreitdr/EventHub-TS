import { GoneException, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { PasswordsService } from '../auth/passwords.service.js';
import { fieldError } from '../common/validation.js';
import { Role, UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';
import type { SetupDto } from './setup.dto.js';
import { SetupTokenHolder, wrongTokenError } from './setup-token.js';

/** Serialises concurrent setup attempts. Any constant works; it only has to be unique to this purpose. */
const SETUP_LOCK = 7_314_001;

/** `database`: no database configured yet (setup mode). `accounts`: database ready, no admin yet. */
export type SetupStage = 'database' | 'accounts' | 'done';

export interface SetupStatus {
  setupRequired: boolean;
  stage: SetupStage;
  database: { connected: boolean; version: string; migrationsApplied: number } | null;
}

/**
 * The accounts step of first-run setup: creates the first admin and, optionally, a separate organizer. Needs the
 * one-time setup token and refuses with 410 once an admin exists. (The database step runs before this app
 * starts, in setup mode: see setup/database.)
 */
@Injectable()
export class SetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SetupService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tokens: SetupTokenHolder,
    private readonly passwords: PasswordsService,
    private readonly audit: AuditService,
  ) {}

  async onApplicationBootstrap() {
    if (await this.isSetupRequired()) this.tokens.issue();
    else this.tokens.revoke();
  }

  async isSetupRequired(): Promise<boolean> {
    const admins = await this.dataSource.getRepository(User).countBy({ role: Role.ADMIN });
    return admins === 0;
  }

  async status(): Promise<SetupStatus> {
    const [{ server_version: serverVersion }] = (await this.dataSource.query('SHOW server_version')) as Array<{
      server_version: string;
    }>;
    const [{ n }] = (await this.dataSource.query('SELECT count(*)::int AS n FROM migrations')) as Array<{ n: number }>;
    const setupRequired = await this.isSetupRequired();
    return {
      setupRequired,
      stage: setupRequired ? 'accounts' : 'done',
      database: { connected: this.dataSource.isInitialized, version: `PostgreSQL ${serverVersion}`, migrationsApplied: n },
    };
  }

  /** Lets the setup page check the token before asking for anything else. */
  verifyToken(token: string): void {
    if (!this.tokens.active) throw new GoneException('EventHub is already set up.');
    if (!this.tokens.matches(token)) throw wrongTokenError();
  }

  async run(dto: SetupDto, ip: string | null): Promise<{ admin: string; organizer: string | null }> {
    if (!(await this.isSetupRequired()) || !this.tokens.active) throw new GoneException('EventHub is already set up.');
    if (!this.tokens.matches(dto.token)) throw wrongTokenError();

    const accounts = dto.organizer ? (['admin', 'organizer'] as const) : (['admin'] as const);
    if (dto.organizer && dto.admin.username.toLowerCase() === dto.organizer.username.toLowerCase()) {
      throw fieldError('organizer.username', 'The organizer needs a different username from the admin.');
    }
    for (const key of accounts) {
      const account = dto[key]!;
      const problem = this.passwords.policyError(account.password, account.username);
      if (problem) throw fieldError(`${key}.password`, problem);
    }

    const [adminHash, organizerHash] = await Promise.all([
      this.passwords.hash(dto.admin.password),
      dto.organizer ? this.passwords.hash(dto.organizer.password) : Promise.resolve(null),
    ]);

    const result = await this.dataSource.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1)', [SETUP_LOCK]);
      const repo = m.getRepository(User);
      if ((await repo.countBy({ role: Role.ADMIN })) > 0) throw new GoneException('EventHub is already set up.');
      for (const key of accounts) {
        const taken = await repo.findOneBy({ username: dto[key]!.username });
        if (taken) throw fieldError(`${key}.username`, `The username "${taken.username}" already exists.`);
      }

      const admin = await repo.save(repo.create({ username: dto.admin.username, passwordHash: adminHash, role: Role.ADMIN, status: UserStatus.ACTIVE }));
      const organizer =
        dto.organizer && organizerHash
          ? await repo.save(repo.create({ username: dto.organizer.username, passwordHash: organizerHash, role: Role.ORGANIZER, status: UserStatus.ACTIVE }))
          : null;
      await this.audit.record(
        {
          actor: { id: admin.id, username: admin.username },
          action: 'setup.completed',
          targetType: 'user',
          targetId: admin.id,
          metadata: { organizer: organizer?.username ?? null },
          ip,
        },
        m,
      );
      return { admin: admin.username, organizer: organizer?.username ?? null };
    });

    this.tokens.revoke();
    this.logger.log('Setup completed. The setup page is now locked.');
    return result;
  }
}
