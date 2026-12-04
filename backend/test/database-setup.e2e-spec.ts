import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/bootstrap.js';
import { loadAppConfig } from '../src/config/app-config.js';
import { ConfigStore } from '../src/config/config-store.js';
import { SetupCompletion } from '../src/setup/database/setup-completion.js';
import { SetupModeModule } from '../src/setup/database/setup-mode.module.js';
import { ADMIN, Client, SETUP_TOKEN } from './helpers/app.js';

/**
 * The database step of setup against a real PostgreSQL: the setup-mode app creates a role and database (or takes
 * over existing ones), migrates as the new role and saves the connection; the full app then starts from that file.
 */
describe('database setup (setup mode)', () => {
  let pg: StartedPostgreSqlContainer;
  let su: DataSource;
  let app: INestApplication;
  let store: ConfigStore;
  let completion: SetupCompletion;

  const server = () => ({ host: pg.getHost(), port: pg.getPort(), ssl: 'disable' as const });
  const superuser = () => ({ username: pg.getUsername(), password: pg.getPassword() });
  const client = (token: string | null = SETUP_TOKEN) => {
    const c = new Client(app);
    if (token) c.headers['x-setup-token'] = token;
    return c;
  };
  const query = async <T>(sql: string, params: unknown[] = []) => (await su.query(sql, params)) as T[];

  async function startSetupMode() {
    if (app) await app.close();
    completion = new SetupCompletion();
    const config = loadAppConfig({ MFA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'), SETUP_TOKEN, APP_ORIGIN: 'http://localhost:8080' }, store.read());
    const moduleRef = await Test.createTestingModule({ imports: [SetupModeModule.register(config, store, completion)] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
  }

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:17-alpine').start();
    su = await new DataSource({ type: 'postgres', host: pg.getHost(), port: pg.getPort(), username: pg.getUsername(), password: pg.getPassword(), database: 'postgres' }).initialize();
    store = new ConfigStore(mkdtempSync(join(tmpdir(), 'eventhub-setup-test-')));
    process.env.SETUP_TOKEN = SETUP_TOKEN;
    await startSetupMode();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await su?.destroy();
    await pg?.stop();
  });

  it('reports the database stage and answers the health check', async () => {
    const status = await client(null).get('/api/setup/status').expect(200);
    expect(status.body).toEqual({ setupRequired: true, stage: 'database', database: null });
    await client(null).get('/api/health').expect(200);
  });

  it('checks the setup token, and requires it for every database route', async () => {
    await client(null).post('/api/setup/token', { token: 'wrong-token' }).expect(403);
    await client(null).post('/api/setup/token', { token: SETUP_TOKEN }).expect(204);
    await client(null).post('/api/setup/database/discover', {}).expect(403);
    const res = await client('wrong-token').post('/api/setup/database/test', { ...server(), mode: 'create' }).expect(403);
    expect(res.body.details[0].field).toBe('token');
  });

  it('finds the server in a custom scan and validates the range', async () => {
    const res = await client().post('/api/setup/database/discover', { host: pg.getHost(), ports: `${pg.getPort()}` }).expect(200);
    expect(res.body.servers).toEqual([expect.objectContaining({ host: pg.getHost(), port: pg.getPort(), bundled: false })]);
    const bad = await client().post('/api/setup/database/discover', { host: pg.getHost(), ports: '1-5000' }).expect(400);
    expect(bad.body.details[0].field).toBe('ports');
  });

  it('validates the form and reports wrong credentials on the right field', async () => {
    const invalid = await client().post('/api/setup/database/test', { ...server(), mode: 'create', database: 'Bad-Name', username: 'eh', password: 'short' }).expect(400);
    const fields = invalid.body.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['superuser', 'database', 'password']));

    const wrong = await client()
      .post('/api/setup/database/test', { ...server(), mode: 'create', superuser: { ...superuser(), password: 'nope' }, database: 'eh', username: 'eh_app', password: 'Long-enough-pass-1' })
      .expect(422);
    expect(wrong.body.details).toEqual([{ field: 'superuser.password', message: 'Wrong user name or password.' }]);

    const unreachable = await client()
      .post('/api/setup/database/test', { host: pg.getHost(), port: 1, ssl: 'disable', mode: 'create', superuser: superuser(), database: 'eh', username: 'eh_app', password: 'Long-enough-pass-1' })
      .expect(422);
    expect(unreachable.body.details[0].field).toBe('host');
  });

  it('undoes the role and database when a step fails', async () => {
    // A table in template1 is copied into the new database and makes the first migration fail.
    // (The connection to template1 must be closed while CREATE DATABASE copies it.)
    const template1 = () =>
      new DataSource({ type: 'postgres', host: pg.getHost(), port: pg.getPort(), username: pg.getUsername(), password: pg.getPassword(), database: 'template1' }).initialize();
    const t1 = await template1();
    await t1.query('CREATE TABLE users (id int)');
    await t1.destroy();
    try {
      const res = await client()
        .post('/api/setup/database', { ...server(), mode: 'create', superuser: superuser(), database: 'broken', username: 'broken_app', password: 'Long-enough-pass-1' })
        .expect(422);
      expect(res.body.message).toMatch(/running the migrations/);
    } finally {
      const again = await template1();
      await again.query('DROP TABLE users');
      await again.destroy();
    }
    expect(await query(`SELECT 1 FROM pg_roles WHERE rolname = 'broken_app'`)).toHaveLength(0);
    expect(await query(`SELECT 1 FROM pg_database WHERE datname = 'broken'`)).toHaveLength(0);
    expect(store.read().database).toBeUndefined();
  }, 30_000);

  it('creates a non-superuser role and its database, migrates as that role and saves the connection', async () => {
    const body = { ...server(), mode: 'create', superuser: superuser(), database: 'eventhub', username: 'eventhub_app', password: 'Long-enough-pass-1' };
    const dry = await client().post('/api/setup/database/test', body).expect(200);
    expect(dry.body).toMatchObject({ canProvision: true, problems: [] });
    expect(dry.body.version).toMatch(/^PostgreSQL 17/);

    const res = await client().post('/api/setup/database', body).expect(202);
    expect(res.body).toEqual({ stage: 'accounts', database: { host: pg.getHost(), port: pg.getPort(), ssl: 'disable', name: 'eventhub', user: 'eventhub_app' } });
    await completion.done; // the answer was sent, so main.ts would now switch to the full app

    const [role] = await query<{ rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean; rolpassword: string }>(
      `SELECT rolsuper, rolcreatedb, rolcreaterole, rolpassword FROM pg_authid WHERE rolname = 'eventhub_app'`,
    );
    expect(role).toMatchObject({ rolsuper: false, rolcreatedb: false, rolcreaterole: false });
    expect(role.rolpassword).toMatch(/^SCRAM-SHA-256\$/);
    const [db] = await query<{ owner: string }>(`SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = 'eventhub'`);
    expect(db.owner).toBe('eventhub_app');
    expect(store.read().database).toMatchObject({ name: 'eventhub', user: 'eventhub_app', password: 'Long-enough-pass-1' });
  }, 30_000);

  it('refuses to create a role or database that already exists', async () => {
    await startSetupMode();
    const res = await client()
      .post('/api/setup/database/test', { ...server(), mode: 'create', superuser: superuser(), database: 'eventhub', username: 'eventhub_app', password: 'Long-enough-pass-1' })
      .expect(200);
    expect(res.body.problems.map((p: { field: string }) => p.field)).toEqual(['username', 'database']);
    await client()
      .post('/api/setup/database', { ...server(), mode: 'create', superuser: superuser(), database: 'eventhub', username: 'eventhub_app', password: 'Long-enough-pass-1' })
      .expect(422);
  });

  it('takes over an existing role and database', async () => {
    await su.query(`CREATE ROLE shop_app LOGIN PASSWORD 'Shop-pass-0123'`);
    await su.query('CREATE DATABASE shop OWNER shop_app');
    const body = { ...server(), mode: 'existing', database: 'shop', username: 'shop_app', password: 'Shop-pass-0123' };

    const wrong = await client().post('/api/setup/database/test', { ...body, password: 'nope' }).expect(422);
    expect(wrong.body.details[0].field).toBe('password');
    const dry = await client().post('/api/setup/database/test', body).expect(200);
    expect(dry.body).toMatchObject({ problems: [], existingInstall: null });

    const res = await client().post('/api/setup/database', body).expect(202);
    expect(res.body.stage).toBe('accounts');
    expect(store.read().database).toMatchObject({ name: 'shop', user: 'shop_app' });
  }, 30_000);

  describe('then the full app', () => {
    let full: INestApplication;
    const saved: Record<string, string | undefined> = {};

    beforeAll(async () => {
      await app.close();
      for (const k of ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'CONFIG_DIR', 'MFA_ENCRYPTION_KEY']) saved[k] = process.env[k];
      for (const k of ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) delete process.env[k];
      process.env.CONFIG_DIR = join(store.file, '..');
      process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
      const { AppModule } = await import('../src/app.module.js');
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(ThrottlerGuard)
        .useValue({ canActivate: () => true })
        .compile();
      full = moduleRef.createNestApplication({ logger: ['error'] });
      configureApp(full);
      await full.init();
    }, 60_000);

    afterAll(async () => {
      await full?.close();
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });

    it('starts from the saved connection and creates the admin without an organizer', async () => {
      const status = await new Client(full).get('/api/setup/status').expect(200);
      expect(status.body).toMatchObject({ setupRequired: true, stage: 'accounts', database: { connected: true, migrationsApplied: 1 } });

      await new Client(full).post('/api/setup/token', { token: SETUP_TOKEN }).expect(204);
      const res = await new Client(full).post('/api/setup', { token: SETUP_TOKEN, admin: ADMIN }).expect(201);
      expect(res.body).toEqual({ admin: ADMIN.username, organizer: null });

      const after = await new Client(full).get('/api/setup/status').expect(200);
      expect(after.body.stage).toBe('done');
      await new Client(full).post('/api/setup/token', { token: SETUP_TOKEN }).expect(410);

      const shop = await new DataSource({ type: 'postgres', host: pg.getHost(), port: pg.getPort(), username: 'shop_app', password: 'Shop-pass-0123', database: 'shop' }).initialize();
      const rows = (await shop.query('SELECT username, role FROM users')) as Array<{ username: string; role: string }>;
      await shop.destroy();
      expect(rows).toEqual([{ username: ADMIN.username, role: 'ADMIN' }]);
    }, 30_000);
  });
});
