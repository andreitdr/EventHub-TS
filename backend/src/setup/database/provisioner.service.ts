import { ConflictException, HttpException, Inject, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { fieldUnprocessable } from '../../common/validation.js';
import { CONFIG_STORE, type ConfigStore, type DbConfig } from '../../config/config-store.js';
import { dataSourceOptions, sslOption } from '../../database/connection.js';
import { BUNDLED_LOGIN_FAILED, BundledDatabase } from './bundled-database.js';
import type { DatabaseSetupDto } from './database-setup.dto.js';
import { isPrintableAscii, scramVerifier } from './scram.js';

/** citext and btree_gist are "trusted" from PostgreSQL 13, so the database owner can create them. */
export const MIN_SERVER_VERSION = 130000;
const EXTENSIONS = ['citext', 'btree_gist'];

export interface Problem {
  /** The form field it belongs to, or null for the whole form. */
  field: string | null;
  message: string;
}

export interface ConnectionReport {
  version: string;
  /** create mode: whether the account may create roles and databases. */
  canProvision: boolean | null;
  /** existing mode: an EventHub schema is already there, with this many admins. */
  existingInstall: { admins: number } | null;
  /** Problems that block setup. */
  problems: Problem[];
  /** Worth knowing, but setup can go on. */
  warnings: string[];
}

interface Login {
  user: string;
  password: string;
  /** Which form fields a failed sign-in belongs to. */
  fields: { user: string; password: string };
}

type Connection = Pick<DatabaseSetupDto, 'host' | 'port' | 'ssl'>;

interface PgLikeError {
  code?: string;
  message?: string;
}

/**
 * Connects to a PostgreSQL server for the setup page: checks it (dry run), and creates the app's own role and
 * database (mode "create") or takes over an existing pair (mode "existing"), then runs the migrations as the
 * app's role and saves the connection in the config file.
 */
@Injectable()
export class ProvisionerService {
  private readonly logger = new Logger('DatabaseSetup');
  private busy = false;

  constructor(
    private readonly bundled: BundledDatabase,
    @Inject(CONFIG_STORE) private readonly store: ConfigStore,
  ) {}

  async test(dto: DatabaseSetupDto): Promise<ConnectionReport> {
    return dto.mode === 'create' ? this.testCreate(dto) : this.testExisting(dto);
  }

  /** Does the work and saves the connection. Returns the next setup stage. */
  async provision(dto: DatabaseSetupDto): Promise<{ stage: 'accounts' | 'done'; database: Omit<DbConfig, 'password'> }> {
    if (this.busy) throw new ConflictException('The database is already being set up. Wait a moment.');
    this.busy = true;
    try {
      const report = await this.test(dto);
      if (report.problems.length) throw problemsError(report.problems);
      const db: DbConfig = { host: dto.host, port: dto.port, ssl: dto.ssl, name: dto.database, user: dto.username, password: dto.password };
      const admins = dto.mode === 'create' ? await this.create(dto, db) : await this.migrate(db, 'running the migrations');
      this.store.update((c) => ({ ...c, database: db }));
      this.logger.log(`Database configured: ${db.user}@${db.host}:${db.port}/${db.name} (${dto.mode}).`);
      if (dto.mode === 'create' && dto.useBundledCredentials) await this.lockBundledSuperuser(dto);
      const { password: _password, ...shown } = db;
      return { stage: admins > 0 ? 'done' : 'accounts', database: shown };
    } finally {
      this.busy = false;
    }
  }

  // --- create mode ---------------------------------------------------------------------------------------------

  private async testCreate(dto: DatabaseSetupDto): Promise<ConnectionReport> {
    const su = this.superuserLogin(dto);
    const ds = await this.open(dto, 'postgres', su);
    try {
      const [me] = (await ds.query(
        `SELECT current_setting('server_version_num')::int AS num, current_setting('server_version') AS version,
                r.rolsuper AS super, r.rolcreaterole AS createrole, r.rolcreatedb AS createdb
           FROM pg_roles r WHERE r.rolname = current_user`,
      )) as Array<{ num: number; version: string; super: boolean; createrole: boolean; createdb: boolean }>;
      const [{ role_exists: roleExists, db_exists: dbExists }] = (await ds.query(
        `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS role_exists,
                EXISTS (SELECT 1 FROM pg_database WHERE datname = $2) AS db_exists`,
        [dto.username, dto.database],
      )) as Array<{ role_exists: boolean; db_exists: boolean }>;

      const canProvision = me.super || (me.createrole && me.createdb);
      const problems: Problem[] = [];
      if (me.num < MIN_SERVER_VERSION) problems.push({ field: null, message: `PostgreSQL ${me.version} is too old. EventHub needs version 13 or newer.` });
      if (!canProvision) {
        problems.push({
          field: dto.useBundledCredentials ? null : 'superuser.username',
          message: `"${su.user}" may not create roles and databases. Use a superuser, or choose "Use an existing database".`,
        });
      }
      if (roleExists) problems.push({ field: 'username', message: `A role named "${dto.username}" already exists. Choose another name, or use it with "Use an existing database".` });
      if (dbExists) problems.push({ field: 'database', message: `A database named "${dto.database}" already exists. Choose another name, or use it with "Use an existing database".` });
      return { version: `PostgreSQL ${me.version}`, canProvision, existingInstall: null, problems, warnings: [] };
    } finally {
      await ds.destroy();
    }
  }

  /** Creates the role and database, then migrates as the new role. Undoes what it made if a step fails. */
  private async create(dto: DatabaseSetupDto, db: DbConfig): Promise<number> {
    const su = this.superuserLogin(dto);
    const ds = await this.open(dto, 'postgres', su);
    const made = { role: false, database: false };
    let step = 'connecting';
    try {
      const [{ super: isSuper }] = (await ds.query('SELECT rolsuper AS super FROM pg_roles WHERE rolname = current_user')) as Array<{ super: boolean }>;

      step = 'creating the role';
      // A SCRAM verifier instead of the password, so the password itself never reaches the server's logs.
      const secret = isPrintableAscii(db.password) ? scramVerifier(db.password) : db.password;
      await exec(ds, 'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD %L', db.user, secret);
      made.role = true;

      step = 'creating the database';
      // A non-superuser (e.g. a cloud "admin" role) must be a member of the owner to create a database for it.
      if (!isSuper) await exec(ds, 'GRANT %I TO CURRENT_USER', db.user);
      await exec(ds, 'CREATE DATABASE %I OWNER %I', db.name, db.user);
      made.database = true;
      if (!isSuper) await exec(ds, 'REVOKE %I FROM CURRENT_USER', db.user);
      await exec(ds, 'REVOKE ALL ON DATABASE %I FROM PUBLIC', db.name);

      if (isSuper) {
        step = 'securing the schema';
        const inDb = await this.open(dto, db.name, su);
        try {
          await exec(inDb, 'ALTER SCHEMA public OWNER TO %I', db.user);
          await inDb.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
        } finally {
          await inDb.destroy();
        }
      }

      step = 'running the migrations';
      return await this.migrate(db, step);
    } catch (error) {
      await this.undo(ds, db, made);
      throw error instanceof HttpException ? error : new UnprocessableEntityException(`Setting up the database failed while ${step}: ${errorMessage(error)}`);
    } finally {
      await ds.destroy();
    }
  }

  private async undo(ds: DataSource, db: DbConfig, made: { role: boolean; database: boolean }): Promise<void> {
    try {
      if (made.database) await exec(ds, 'DROP DATABASE IF EXISTS %I WITH (FORCE)', db.name);
      if (made.role) await exec(ds, 'DROP ROLE IF EXISTS %I', db.user);
    } catch (error) {
      this.logger.error(`Could not remove the half-created database "${db.name}" or role "${db.user}": ${errorMessage(error)}`);
    }
  }

  /** The bundled superuser is only needed for setup: removing its password stops network sign-in for good. */
  private async lockBundledSuperuser(dto: DatabaseSetupDto): Promise<void> {
    try {
      const su = this.superuserLogin(dto);
      const ds = await this.open(dto, 'postgres', su);
      try {
        await exec(ds, 'ALTER ROLE %I PASSWORD NULL', su.user);
      } finally {
        await ds.destroy();
      }
      this.logger.log(`The bundled superuser "${su.user}" can no longer sign in over the network.`);
    } catch (error) {
      this.logger.warn(`Could not remove the bundled superuser's password: ${errorMessage(error)}`);
    }
  }

  // --- existing mode -------------------------------------------------------------------------------------------

  private async testExisting(dto: DatabaseSetupDto): Promise<ConnectionReport> {
    const ds = await this.open(dto, dto.database, { user: dto.username, password: dto.password, fields: { user: 'username', password: 'password' } });
    try {
      const [row] = (await ds.query(
        `SELECT current_setting('server_version_num')::int AS num, current_setting('server_version') AS version,
                has_database_privilege(current_database(), 'CREATE') AS db_create,
                has_schema_privilege('public', 'CREATE') AS schema_create,
                ARRAY(SELECT extname::text FROM pg_extension WHERE extname = ANY($1)) AS extensions,
                to_regclass('public.migrations') IS NOT NULL AS has_migrations,
                to_regclass('public.users') IS NOT NULL AS has_users,
                (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public') AS tables`,
        [EXTENSIONS],
      )) as Array<{ num: number; version: string; db_create: boolean; schema_create: boolean; extensions: string[]; has_migrations: boolean; has_users: boolean; tables: number }>;

      const problems: Problem[] = [];
      const warnings: string[] = [];
      if (row.num < MIN_SERVER_VERSION) problems.push({ field: null, message: `PostgreSQL ${row.version} is too old. EventHub needs version 13 or newer.` });
      if (!row.schema_create) problems.push({ field: 'username', message: `"${dto.username}" may not create tables in the schema "public" of "${dto.database}".` });
      const missing = EXTENSIONS.filter((e) => !row.extensions.includes(e));
      if (missing.length && !row.db_create) {
        problems.push({
          field: null,
          message: `The extensions ${missing.join(' and ')} are missing and "${dto.username}" may not create them. Ask a superuser to run: ${missing.map((e) => `CREATE EXTENSION ${e};`).join(' ')}`,
        });
      }

      let existingInstall: ConnectionReport['existingInstall'] = null;
      if (row.has_migrations && row.has_users) {
        const [{ n }] = (await ds.query(`SELECT count(*)::int AS n FROM users WHERE role = 'ADMIN'`)) as Array<{ n: number }>;
        existingInstall = { admins: n };
        warnings.push(n > 0 ? `This database already holds EventHub data with ${n} admin account(s). EventHub will use it as it is.` : 'This database already holds the EventHub schema. EventHub will continue with it.');
      } else if (row.tables > 0) {
        warnings.push(`This database already has ${row.tables} table(s) that are not EventHub's. EventHub adds its tables beside them, but a database of its own is better.`);
      }
      return { version: `PostgreSQL ${row.version}`, canProvision: null, existingInstall, problems, warnings };
    } finally {
      await ds.destroy();
    }
  }

  /** Runs the migrations as the app's own role (which also proves its credentials work). Returns the admin count. */
  private async migrate(db: DbConfig, step: string): Promise<number> {
    const ds = new DataSource({ ...dataSourceOptions(db, { max: 1 }), connectTimeoutMS: 10_000 } as DataSourceOptions);
    try {
      await ds.initialize();
    } catch (error) {
      throw connectionError(error, { host: db.host, port: db.port }, { user: 'username', password: 'password' });
    }
    try {
      await ds.runMigrations({ transaction: 'all' });
      const [{ n }] = (await ds.query(`SELECT count(*)::int AS n FROM users WHERE role = 'ADMIN'`)) as Array<{ n: number }>;
      return n;
    } catch (error) {
      throw new UnprocessableEntityException(`Setting up the database failed while ${step}: ${errorMessage(error)}`);
    } finally {
      await ds.destroy();
    }
  }

  // --- connections ---------------------------------------------------------------------------------------------

  private superuserLogin(dto: DatabaseSetupDto): Login {
    if (dto.useBundledCredentials) {
      const password = this.bundled.password();
      if (!this.bundled.matches(dto.host, dto.port) || !password) {
        throw fieldUnprocessable('host', `The built-in credentials only work for the bundled database (${this.bundled.host ?? 'not configured'}:${this.bundled.port}).`);
      }
      return { user: this.bundled.superuser, password, fields: { user: 'useBundledCredentials', password: 'useBundledCredentials' } };
    }
    return { user: dto.superuser!.username, password: dto.superuser!.password, fields: { user: 'superuser.username', password: 'superuser.password' } };
  }

  private async open(conn: Connection, database: string, login: Login): Promise<DataSource> {
    const ds = new DataSource({
      type: 'postgres',
      host: conn.host,
      port: conn.port,
      database,
      username: login.user,
      password: login.password,
      ssl: sslOption(conn.ssl),
      connectTimeoutMS: 5_000,
      extra: { max: 1 },
    });
    try {
      return await ds.initialize();
    } catch (error) {
      const bundledLocked = login.fields.user === 'useBundledCredentials' && pgCode(error) === '28P01';
      if (bundledLocked) {
        throw new UnprocessableEntityException(BUNDLED_LOGIN_FAILED);
      }
      throw connectionError(error, conn, login.fields, database);
    }
  }
}

/** Runs a statement built with PostgreSQL's own format() (%I identifiers, %L literals), so nothing is quoted by hand. */
async function exec(ds: DataSource, template: string, ...args: string[]): Promise<void> {
  const params = args.map((_, i) => `$${i + 2}::text`).join(', ');
  const [{ sql }] = (await ds.query(`SELECT format($1${params ? `, ${params}` : ''}) AS sql`, [template, ...args])) as Array<{ sql: string }>;
  await ds.query(sql);
}

function pgCode(error: unknown): string | undefined {
  return (error as PgLikeError | undefined)?.code;
}

function errorMessage(error: unknown): string {
  return (error as PgLikeError | undefined)?.message ?? String(error);
}

/** Turns a failed connection into an error on the form field that is most likely wrong. */
export function connectionError(
  error: unknown,
  conn: { host: string; port: number },
  fields: { user: string; password: string },
  database?: string,
): HttpException {
  const code = pgCode(error);
  const message = errorMessage(error);
  if (code === '28P01') return fieldUnprocessable(fields.password, 'Wrong user name or password.');
  if (code === '28000') return fieldUnprocessable(fields.user, `The server refused this sign-in: ${message}`);
  if (code === '3D000') return fieldUnprocessable('database', `The database "${database ?? ''}" does not exist.`);
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EHOSTUNREACH' || code === 'ETIMEDOUT' || /timeout/i.test(message)) {
    return fieldUnprocessable('host', `Cannot reach ${conn.host}:${conn.port}.`);
  }
  if (/does not support SSL/i.test(message)) return fieldUnprocessable('ssl', 'This server does not accept SSL. Set SSL to "Off".');
  if (/certificate|self[- ]signed/i.test(message)) {
    return fieldUnprocessable('ssl', 'The server certificate could not be verified. Choose "Require" to encrypt without checking it.');
  }
  if (/no encryption|SSL off/i.test(message)) return fieldUnprocessable('ssl', 'This server requires SSL. Set SSL to "Require".');
  return new UnprocessableEntityException(`Cannot connect: ${message}`);
}

function problemsError(problems: Problem[]): UnprocessableEntityException {
  const general = problems.find((p) => !p.field);
  const details = problems.filter((p) => p.field).map((p) => ({ field: p.field!, message: p.message }));
  return new UnprocessableEntityException({ message: general?.message ?? 'Please correct the highlighted fields.', details });
}
