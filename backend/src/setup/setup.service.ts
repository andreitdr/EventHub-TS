import { ForbiddenException, GoneException, Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { PasswordsService } from '../auth/passwords.service.js';
import { randomToken, safeEqual } from '../common/crypto.js';
import { fieldError } from '../common/validation.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { Role, UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';
import type { SetupDto } from './setup.dto.js';

/** Serialises concurrent setup attempts. Any constant works; it only has to be unique to this purpose. */
const SETUP_LOCK = 7_314_001;

export interface SetupStatus {
  setupRequired: boolean;
  database: { connected: boolean; version: string; migrationsApplied: number };
}

/**
 * First-run setup: creates the first admin and the first organizer. Needs a one-time token (from SETUP_TOKEN
 * or printed in the logs) and refuses with 410 once an admin exists.
 */
@Injectable()
export class SetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SetupService.name);
  private token: string | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly passwords: PasswordsService,
    private readonly audit: AuditService,
  ) {}

  async onApplicationBootstrap() {
    if (!(await this.isSetupRequired())) return;
    this.token = this.config.setupToken ?? randomToken(18);
    const source = this.config.setupToken ? 'from SETUP_TOKEN' : 'generated for this start';
    this.logger.warn(`EventHub is not set up yet. Setup token (${source}): ${this.token}`);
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
    return {
      setupRequired: await this.isSetupRequired(),
      database: { connected: this.dataSource.isInitialized, version: `PostgreSQL ${serverVersion}`, migrationsApplied: n },
    };
  }

  async run(dto: SetupDto, ip: string | null): Promise<{ admin: string; organizer: string }> {
    if (!(await this.isSetupRequired()) || !this.token) throw new GoneException('EventHub is already set up.');
    if (!safeEqual(dto.token, this.token)) {
      throw new ForbiddenException({
        message: 'The setup token is not correct. Copy it from the backend logs.',
        details: [{ field: 'token', message: 'The setup token is not correct.' }],
      });
    }
    if (dto.admin.username.toLowerCase() === dto.organizer.username.toLowerCase()) {
      throw fieldError('organizer.username', 'The organizer needs a different username from the admin.');
    }
    for (const key of ['admin', 'organizer'] as const) {
      const problem = this.passwords.policyError(dto[key].password, dto[key].username);
      if (problem) throw fieldError(`${key}.password`, problem);
    }

    const [adminHash, organizerHash] = await Promise.all([
      this.passwords.hash(dto.admin.password),
      this.passwords.hash(dto.organizer.password),
    ]);

    const result = await this.dataSource.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock($1)', [SETUP_LOCK]);
      const repo = m.getRepository(User);
      if ((await repo.countBy({ role: Role.ADMIN })) > 0) throw new GoneException('EventHub is already set up.');
      const taken = await repo.findOneBy([{ username: dto.admin.username }, { username: dto.organizer.username }]);
      if (taken) throw fieldError('admin.username', `The username "${taken.username}" already exists.`);

      const admin = await repo.save(repo.create({ username: dto.admin.username, passwordHash: adminHash, role: Role.ADMIN, status: UserStatus.ACTIVE }));
      const organizer = await repo.save(
        repo.create({ username: dto.organizer.username, passwordHash: organizerHash, role: Role.ORGANIZER, status: UserStatus.ACTIVE }),
      );
      await this.audit.record(
        { actor: { id: admin.id, username: admin.username }, action: 'setup.completed', targetType: 'user', targetId: admin.id, metadata: { organizer: organizer.username }, ip },
        m,
      );
      return { admin: admin.username, organizer: organizer.username };
    });

    this.token = null;
    this.logger.log('Setup completed. The setup page is now locked.');
    return result;
  }
}
