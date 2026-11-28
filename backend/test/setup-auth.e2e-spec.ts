import { ADMIN, ORGANIZER, SETUP_TOKEN, startApp, type TestApp } from './helpers/app.js';

describe('setup and authentication', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp({ setup: false });
  }, 120_000);
  afterAll(() => t.close());

  describe('setup', () => {
    it('reports that setup is needed and the database is connected', async () => {
      const res = await t.client().get('/api/setup/status').expect(200);
      expect(res.body.setupRequired).toBe(true);
      expect(res.body.database).toMatchObject({ connected: true, migrationsApplied: 1 });
      expect(res.body.database.version).toMatch(/^PostgreSQL 17/);
    });

    it('rejects a wrong token with 403', async () => {
      const res = await t.client().post('/api/setup', { token: 'wrong-token', admin: ADMIN, organizer: ORGANIZER }).expect(403);
      expect(res.body.details[0].field).toBe('token');
    });

    it('validates both accounts with field errors', async () => {
      const res = await t
        .client()
        .post('/api/setup', { token: SETUP_TOKEN, admin: { username: 'a', password: 'x' }, organizer: { username: 'b!', password: '' } })
        .expect(400);
      const fields = res.body.details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['admin.username', 'organizer.username']));
    });

    it('rejects the same username for both accounts', async () => {
      const res = await t
        .client()
        .post('/api/setup', { token: SETUP_TOKEN, admin: ADMIN, organizer: { ...ORGANIZER, username: 'ADMIN' } })
        .expect(400);
      expect(res.body.details[0].field).toBe('organizer.username');
    });

    it('creates the admin and the first organizer once, then locks with 410', async () => {
      await t.client().post('/api/setup', { token: SETUP_TOKEN, admin: ADMIN, organizer: ORGANIZER }).expect(201);
      await t.client().post('/api/setup', { token: SETUP_TOKEN, admin: ADMIN, organizer: ORGANIZER }).expect(410);
      const status = await t.client().get('/api/setup/status').expect(200);
      expect(status.body.setupRequired).toBe(false);

      const admin = await t.signIn(ADMIN.username, ADMIN.password);
      expect((await admin.get('/api/auth/me')).body.user.role).toBe('ADMIN');
      const orga = await t.signIn(ORGANIZER.username, ORGANIZER.password);
      expect((await orga.get('/api/auth/me')).body.user.role).toBe('ORGANIZER');
    });
  });

  describe('register, login, logout', () => {
    it('registers a participant and signs them in', async () => {
      const c = t.client();
      const res = await c.post('/api/auth/register', { username: 'alice', password: 'Wonderland-42', accountType: 'PARTICIPANT' }).expect(201);
      expect(res.body).toMatchObject({ pendingApproval: false, user: { username: 'alice', role: 'PARTICIPANT' } });
      expect(res.body.user.passwordHash).toBeUndefined();
      const me = await c.get('/api/auth/me').expect(200);
      expect(me.body.authenticated).toBe(true);
    });

    it('keeps usernames unique, ignoring case', async () => {
      const res = await t.client().post('/api/auth/register', { username: 'ALICE', password: 'Another-pass-1', accountType: 'PARTICIPANT' }).expect(409);
      expect(res.body.details).toEqual([{ field: 'username', message: 'This username is already taken.' }]);
      const available = await t.client().get('/api/auth/username-available?username=Alice').expect(200);
      expect(available.body.available).toBe(false);
    });

    it('enforces the password policy with a clear message', async () => {
      const short = await t.client().post('/api/auth/register', { username: 'bob', password: 'short', accountType: 'PARTICIPANT' }).expect(400);
      expect(short.body.details[0]).toEqual({ field: 'password', message: 'Password must be at least 10 characters.' });
      const withName = await t.client().post('/api/auth/register', { username: 'bobby', password: 'xxbobbyxx123', accountType: 'PARTICIPANT' }).expect(400);
      expect(withName.body.details[0].message).toMatch(/username/);
    });

    it('rejects unknown fields (no mass assignment)', async () => {
      const res = await t.client().post('/api/auth/register', { username: 'mallory', password: 'Mallory-pass-1', accountType: 'PARTICIPANT', role: 'ADMIN' }).expect(400);
      expect(res.body.details[0].field).toBe('role');
    });

    it('gives the same error for an unknown user and a wrong password', async () => {
      const a = await t.client().post('/api/auth/login', { username: 'nobody', password: 'whatever-1234' }).expect(401);
      const b = await t.client().post('/api/auth/login', { username: 'alice', password: 'wrong-password' }).expect(401);
      expect(a.body.message).toBe(b.body.message);
    });

    it('requires sign-in (401) and the right role (403)', async () => {
      await t.client().get('/api/events').expect(401);
      const alice = await t.signIn('alice', 'Wonderland-42');
      await alice.post('/api/locations', { name: 'Room 1' }).expect(403);
      await alice.get('/api/admin/users').expect(403);
    });

    it('refuses state-changing requests without the XSRF token', async () => {
      const c = t.client();
      await c.get('/api/auth/me');
      const res = await c.send('post', '/api/auth/login', { username: 'alice', password: 'Wonderland-42' }, { xsrf: false }).expect(403);
      expect(res.body.message).toMatch(/security token/);
    });

    it('logs out and the old session no longer works', async () => {
      const alice = await t.signIn('alice', 'Wonderland-42');
      const stolen = alice.cookies.get('eh_session');
      await alice.post('/api/auth/logout').expect(204);
      expect((await alice.get('/api/auth/me')).body.authenticated).toBe(false);
      const replay = t.client();
      replay.cookies.set('eh_session', stolen as string);
      expect((await replay.get('/api/auth/me')).body.authenticated).toBe(false);
    });
  });

  describe('organizer sign-up needs approval', () => {
    it('blocks login until approved, then the user is an organizer', async () => {
      const reg = await t.client().post('/api/auth/register', { username: 'olivia', password: 'Sunny-days-77', accountType: 'ORGANIZER' }).expect(201);
      expect(reg.body).toEqual({ pendingApproval: true, user: null });

      const blocked = await t.client().post('/api/auth/login', { username: 'olivia', password: 'Sunny-days-77' }).expect(403);
      expect(blocked.body.code).toBe('ACCOUNT_PENDING');

      const orga = await t.signIn(ORGANIZER.username, ORGANIZER.password);
      const notes = await orga.get('/api/notifications').expect(200);
      expect(notes.body.items[0]).toMatchObject({ type: 'ORGANIZER_REQUEST_NEW' });

      const list = await orga.get('/api/organizer-requests').expect(200);
      const request = list.body.items.find((r: { user: { username: string } }) => r.user.username === 'olivia');
      await orga.post(`/api/organizer-requests/${request.id}/approve`).expect(200);
      await orga.post(`/api/organizer-requests/${request.id}/approve`).expect(409);

      const olivia = await t.signIn('olivia', 'Sunny-days-77');
      const me = await olivia.get('/api/auth/me');
      expect(me.body.user.role).toBe('ORGANIZER');
      const welcome = await olivia.get('/api/notifications');
      expect(welcome.body.items[0].type).toBe('ORGANIZER_REQUEST_APPROVED');
    });

    it('a rejected applicant is told so at login', async () => {
      await t.client().post('/api/auth/register', { username: 'rick', password: 'Blue-ocean-0001', accountType: 'ORGANIZER' }).expect(201);
      const admin = await t.signIn(ADMIN.username, ADMIN.password);
      const list = await admin.get('/api/organizer-requests').expect(200);
      const request = list.body.items.find((r: { user: { username: string } }) => r.user.username === 'rick');
      await admin.post(`/api/organizer-requests/${request.id}/reject`).expect(200);
      const res = await t.client().post('/api/auth/login', { username: 'rick', password: 'Blue-ocean-0001' }).expect(403);
      expect(res.body.code).toBe('ACCOUNT_REJECTED');
    });

    it('participants cannot decide on requests', async () => {
      const alice = await t.signIn('alice', 'Wonderland-42');
      await alice.get('/api/organizer-requests').expect(403);
    });
  });

  describe('change password', () => {
    it('checks the current password, applies the policy and ends other sessions', async () => {
      await t.participant('carol', 'Secret-pass-123');
      const one = await t.signIn('carol', 'Secret-pass-123');
      const two = await t.signIn('carol', 'Secret-pass-123');
      const wrong = await one.post('/api/auth/change-password', { currentPassword: 'nope', newPassword: 'Carol-new-pass-9' }).expect(400);
      expect(wrong.body.details[0].field).toBe('currentPassword');
      await one.post('/api/auth/change-password', { currentPassword: 'Secret-pass-123', newPassword: 'Secret-pass-123' }).expect(400);
      await one.post('/api/auth/change-password', { currentPassword: 'Secret-pass-123', newPassword: 'Totally-new-77' }).expect(200);
      expect((await one.get('/api/auth/me')).body.authenticated).toBe(true);
      expect((await two.get('/api/auth/me')).body.authenticated).toBe(false);
      await t.signIn('carol', 'Totally-new-77');
    });
  });
});
