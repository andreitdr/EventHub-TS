import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';

export const SETUP_TOKEN = 'test-setup-token-0123456789';
export const ADMIN = { username: 'admin', password: 'Strong-root-2026!' };
export const ORGANIZER = { username: 'orga', password: 'Events-plan-2026!' };

export interface TestApp {
  app: INestApplication;
  db: DataSource;
  client(): Client;
  /** Signs a client in through the real login route. */
  signIn(username: string, password: string): Promise<Client>;
  /** Registers a participant and returns their signed-in client. */
  participant(username: string, password?: string): Promise<Client>;
  close(): Promise<void>;
}

/**
 * Starts the real app against a fresh PostgreSQL in Docker (one per test file), with the real migrations and
 * the same middleware as production (configureApp). Only the rate limiter is switched off.
 */
export async function startApp(opts: { setup?: boolean; throttle?: boolean } = {}): Promise<TestApp> {
  const pg: StartedPostgreSqlContainer = await new PostgreSqlContainer('postgres:17-alpine').start();
  Object.assign(process.env, {
    DB_HOST: pg.getHost(),
    DB_PORT: String(pg.getPort()),
    DB_NAME: pg.getDatabase(),
    DB_USER: pg.getUsername(),
    DB_PASSWORD: pg.getPassword(),
    MFA_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    SETUP_TOKEN,
    // Keep the config file the app writes (setup token, generated secrets) out of the developer's backend/.data.
    CONFIG_DIR: mkdtempSync(join(tmpdir(), 'eventhub-test-config-')),
    APP_ORIGIN: 'http://localhost:8080',
    WEBAUTHN_RP_ID: 'localhost',
  });

  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/bootstrap.js');
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (!opts.throttle) builder = builder.overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true });
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ logger: ['error'] });
  configureApp(app);
  await app.init();

  const t: TestApp = {
    app,
    db: app.get(DataSource),
    client: () => new Client(app),
    async signIn(username, password) {
      const c = new Client(app);
      const res = await c.post('/api/auth/login', { username, password });
      if (res.status !== 200) throw new Error(`sign-in failed for ${username}: ${res.status} ${JSON.stringify(res.body)}`);
      return c;
    },
    async participant(username, password = 'Participant-pass-1') {
      const c = new Client(app);
      const res = await c.post('/api/auth/register', { username, password, accountType: 'PARTICIPANT' });
      if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
      return c;
    },
    async close() {
      await app.close();
      await pg.stop();
    },
  };

  if (opts.setup !== false) {
    const res = await t.client().post('/api/setup', { token: SETUP_TOKEN, admin: ADMIN, organizer: ORGANIZER });
    if (res.status !== 201) throw new Error(`setup failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return t;
}

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/** A browser-like client: keeps cookies and sends the XSRF header like Angular's HttpClient. */
export class Client {
  readonly cookies = new Map<string, string>();
  /** Sent with every request (e.g. X-Setup-Token). */
  readonly headers: Record<string, string> = {};

  constructor(private readonly app: INestApplication) {}

  get(url: string) {
    return this.send('get', url);
  }
  post(url: string, body?: object) {
    return this.send('post', url, body);
  }
  patch(url: string, body?: object) {
    return this.send('patch', url, body);
  }
  put(url: string, body?: object) {
    return this.send('put', url, body);
  }
  delete(url: string, body?: object) {
    return this.send('delete', url, body);
  }

  /** Multipart upload of one file field. */
  async upload(url: string, field: string, file: Buffer, filename: string) {
    await this.ensureXsrf();
    const res = await request(this.app.getHttpServer())
      .put(url)
      .set('Cookie', this.cookieHeader())
      .set('x-xsrf-token', this.cookies.get('XSRF-TOKEN') ?? '')
      .attach(field, file, filename);
    this.store(res.headers['set-cookie']);
    return res;
  }

  /** Returns the response promise plus `.expect(status)`, which fails with the body when the status differs. */
  send(method: Method, url: string, body?: object, opts: { xsrf?: boolean } = {}) {
    const promise = this.run(method, url, body, opts);
    return Object.assign(promise, {
      expect: (status: number) =>
        promise.then((res) => {
          if (res.status !== status) {
            throw new Error(`${method.toUpperCase()} ${url}: expected ${status}, got ${res.status} ${JSON.stringify(res.body)}`);
          }
          return res;
        }),
    });
  }

  private async run(method: Method, url: string, body: object | undefined, opts: { xsrf?: boolean }) {
    if (method !== 'get' && opts.xsrf !== false) await this.ensureXsrf();
    let r = request(this.app.getHttpServer())[method](url).set('Cookie', this.cookieHeader()).set(this.headers);
    if (method !== 'get' && opts.xsrf !== false) r = r.set('x-xsrf-token', this.cookies.get('XSRF-TOKEN') ?? '');
    if (body !== undefined) r = r.send(body);
    const res = await r;
    this.store(res.headers['set-cookie']);
    return res;
  }

  private async ensureXsrf() {
    if (!this.cookies.has('XSRF-TOKEN')) await this.run('get', '/api/auth/me', undefined, {});
  }

  private cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  private store(header: string | string[] | undefined) {
    const list = Array.isArray(header) ? header : header ? [header] : [];
    for (const raw of list) {
      const [pair, ...attrs] = raw.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = decodeURIComponent(pair.slice(eq + 1).trim());
      const expired = attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a.trim()));
      if (!value || expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
}

/** ISO time `hours` from now. */
export function inHours(hours: number): string {
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}
