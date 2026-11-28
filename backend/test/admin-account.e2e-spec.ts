import { generate } from 'otplib';
import { LIGHT_THEME } from '../src/themes/theme-tokens.js';
import { ADMIN, type Client, inHours, ORGANIZER, startApp, type TestApp } from './helpers/app.js';

describe('admin, 2FA, passkeys, themes and account privacy', () => {
  let t: TestApp;
  let admin: Client;
  let adminId: string;

  const idOf = async (c: Client) => (await c.get('/api/auth/me')).body.user.id as string;

  beforeAll(async () => {
    t = await startApp();
    admin = await t.signIn(ADMIN.username, ADMIN.password);
    adminId = await idOf(admin);
  }, 120_000);
  afterAll(() => t.close());

  describe('roles', () => {
    it('lists and searches users without secrets', async () => {
      const res = await admin.get('/api/admin/users?q=org').expect(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({ username: ORGANIZER.username, role: 'ORGANIZER' });
      expect(JSON.stringify(res.body)).not.toMatch(/argon2|password_hash/);
    });

    it('promotes and demotes; the change applies to open sessions at once', async () => {
      const p = await t.participant('promo');
      const id = await idOf(p);
      await p.post('/api/locations', { name: 'Not yet' }).expect(403);
      await admin.patch(`/api/admin/users/${id}/role`, { role: 'ORGANIZER' }).expect(204);
      await p.post('/api/locations', { name: 'Now allowed' }).expect(201);
      await admin.patch(`/api/admin/users/${id}/role`, { role: 'PARTICIPANT' }).expect(204);
      await p.post('/api/locations', { name: 'Not any more' }).expect(403);
      const notes = await p.get('/api/notifications').expect(200);
      expect(notes.body.items[0].message).toMatch(/no longer create or edit events/);
    });

    it('never removes the last admin', async () => {
      const res = await admin.patch(`/api/admin/users/${adminId}/role`, { role: 'ORGANIZER' }).expect(409);
      expect(res.body.code).toBe('LAST_ADMIN');
    });

    it('two admins demoting each other at the same time leaves one admin', async () => {
      const second = await t.participant('second_admin');
      const secondId = await idOf(second);
      await admin.patch(`/api/admin/users/${secondId}/role`, { role: 'ADMIN' }).expect(204);
      const [a, b] = await Promise.all([
        admin.patch(`/api/admin/users/${secondId}/role`, { role: 'PARTICIPANT' }),
        second.patch(`/api/admin/users/${adminId}/role`, { role: 'PARTICIPANT' }),
      ]);
      // One wins. The other gets 409 (last-admin rule) or 403 (it was already demoted when its request ran).
      expect([a.status, b.status].filter((s) => s === 204)).toHaveLength(1);
      expect([a.status, b.status].every((s) => [204, 403, 409].includes(s))).toBe(true);
      const admins = await t.db.query(`SELECT count(*)::int AS n FROM users WHERE role = 'ADMIN'`);
      expect(admins[0].n).toBe(1);
      // Restore the main admin if the race demoted it.
      if (b.status === 204) {
        await second.patch(`/api/admin/users/${adminId}/role`, { role: 'ADMIN' }).expect(204);
        await admin.patch(`/api/admin/users/${secondId}/role`, { role: 'PARTICIPANT' }).expect(204);
      }
    });

    it('bulk-transfers events before someone leaves', async () => {
      const leaver = await t.participant('leaver');
      const leaverId = await idOf(leaver);
      await admin.patch(`/api/admin/users/${leaverId}/role`, { role: 'ORGANIZER' }).expect(204);
      const loc = (await leaver.post('/api/locations', { name: 'Leaver room' }).expect(201)).body.id;
      for (const h of [10, 20]) {
        await leaver.post('/api/events', { title: `Leaver event ${h}`, description: 'Will be handed over.', startsAt: inHours(h), endsAt: inHours(h + 1), locationId: loc, capacity: 5 }).expect(201);
      }
      const orgaId = (await admin.get('/api/admin/users?q=orga').expect(200)).body.items[0].id;
      const res = await admin.post(`/api/admin/users/${leaverId}/transfer-events`, { toUserId: orgaId }).expect(200);
      expect(res.body.transferred).toBe(2);
      const orga = await t.signIn(ORGANIZER.username, ORGANIZER.password);
      const mine = await orga.get('/api/events?scope=mine').expect(200);
      expect(mine.body.items.map((e: { title: string }) => e.title)).toEqual(['Leaver event 10', 'Leaver event 20']);
    });
  });

  describe('password reset by an admin', () => {
    it('issues a temporary password, ends sessions and forces a change', async () => {
      const victim = await t.participant('forgetful');
      const id = await idOf(victim);
      const { temporaryPassword } = (await admin.post(`/api/admin/users/${id}/reset-password`, {}).expect(200)).body;
      expect(temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
      expect((await victim.get('/api/auth/me')).body.authenticated).toBe(false);

      const fresh = await t.signIn('forgetful', temporaryPassword);
      const me = await fresh.get('/api/auth/me').expect(200);
      expect(me.body.user.mustChangePassword).toBe(true);
      const blocked = await fresh.get('/api/events').expect(403);
      expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
      await fresh.post('/api/auth/change-password', { currentPassword: temporaryPassword, newPassword: 'Remembered-now-1' }).expect(200);
      await fresh.get('/api/events').expect(200);

      const audit = await admin.get('/api/admin/audit-log?action=user.password_reset').expect(200);
      expect(audit.body.items[0]).toMatchObject({ actorLabel: ADMIN.username, targetId: id });
    });

    it("an admin can't reset their own password this way", async () => {
      await admin.post(`/api/admin/users/${adminId}/reset-password`, {}).expect(422);
    });
  });

  describe('two-factor authentication (TOTP)', () => {
    let secret = '';
    let recoveryCodes: string[] = [];

    it('sets up with a QR code and confirms with a code from the app', async () => {
      const u = await t.participant('twofa');
      const setup = (await u.post('/api/auth/mfa/totp/setup').expect(200)).body;
      expect(setup.otpauthUrl).toMatch(/^otpauth:\/\/totp\/EventHub:twofa\?/);
      expect(setup.qrDataUrl).toMatch(/^data:image\/png;base64,/);
      secret = setup.secret;
      await u.post('/api/auth/mfa/totp/confirm', { code: '000000' }).expect(400);
      const confirmed = (await u.post('/api/auth/mfa/totp/confirm', { code: await generate({ secret }) }).expect(200)).body;
      recoveryCodes = confirmed.recoveryCodes;
      expect(recoveryCodes).toHaveLength(10);
      expect(recoveryCodes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    });

    it('password sign-in then needs the second factor', async () => {
      const c = t.client();
      const res = await c.post('/api/auth/login', { username: 'twofa', password: 'Participant-pass-1' }).expect(200);
      expect(res.body).toEqual({ mfaRequired: true, user: null });
      expect((await c.get('/api/auth/me')).body).toMatchObject({ authenticated: false, mfaPending: true });
      const blocked = await c.get('/api/events').expect(401);
      expect(blocked.body.code).toBe('MFA_REQUIRED');
      await c.post('/api/auth/mfa/verify', { code: '123456' }).expect(401);
      // The code used to confirm setup can't be replayed.
      const ok = await c.post('/api/auth/mfa/verify', { code: await generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 }) }).expect(200);
      expect(ok.body.user.username).toBe('twofa');
      await c.get('/api/events').expect(200);
    });

    it('a TOTP code works only once', async () => {
      const code = await generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 });
      const c = t.client();
      await c.post('/api/auth/login', { username: 'twofa', password: 'Participant-pass-1' }).expect(200);
      await c.post('/api/auth/mfa/verify', { code }).expect(401);
    });

    it('a recovery code works once', async () => {
      const a = t.client();
      await a.post('/api/auth/login', { username: 'twofa', password: 'Participant-pass-1' }).expect(200);
      const ok = await a.post('/api/auth/mfa/verify', { code: recoveryCodes[0].toUpperCase() }).expect(200);
      expect(ok.body).toMatchObject({ usedRecoveryCode: true, recoveryCodesLeft: 9 });
      const b = t.client();
      await b.post('/api/auth/login', { username: 'twofa', password: 'Participant-pass-1' }).expect(200);
      await b.post('/api/auth/mfa/verify', { code: recoveryCodes[0] }).expect(401);
    });

    it('the admin can reset 2FA for a lost phone', async () => {
      const id = (await admin.get('/api/admin/users?q=twofa').expect(200)).body.items[0].id;
      const { temporaryPassword } = (await admin.post(`/api/admin/users/${id}/reset-password`, { resetMfa: true }).expect(200)).body;
      const c = t.client();
      const res = await c.post('/api/auth/login', { username: 'twofa', password: temporaryPassword }).expect(200);
      expect(res.body.mfaRequired).toBe(false);
    });
  });

  describe('passkeys', () => {
    it('issues options with a stored, single-use challenge and rejects a forged response', async () => {
      const u = await t.participant('keyholder');
      const reg = (await u.post('/api/auth/passkeys/register/options').expect(200)).body;
      expect(reg.options).toMatchObject({ rp: { id: 'localhost', name: 'EventHub' }, user: { name: 'keyholder' } });
      expect(reg.options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
      const forged = { id: 'abc', rawId: 'abc', type: 'public-key', response: { clientDataJSON: 'e30', attestationObject: 'e30' }, clientExtensionResults: {} };
      await u.post('/api/auth/passkeys/register', { challengeId: reg.challengeId, name: 'Laptop', response: forged }).expect(401);
      // The challenge was used up by the failed attempt.
      const again = await u.post('/api/auth/passkeys/register', { challengeId: reg.challengeId, name: 'Laptop', response: forged }).expect(401);
      expect(again.body.message).toMatch(/expired/);

      const login = (await t.client().post('/api/auth/passkeys/login/options').expect(200)).body;
      expect(login.options.userVerification).toBe('required');
      await t.client().post('/api/auth/passkeys/login', { challengeId: login.challengeId, response: forged }).expect(401);
      expect((await u.get('/api/auth/passkeys').expect(200)).body).toEqual([]);
    });
  });

  describe('themes', () => {
    it('lists the built-in themes and the editor schema publicly', async () => {
      const list = await t.client().get('/api/themes').expect(200);
      expect(list.body.map((x: { name: string }) => x.name)).toEqual(['Dark', 'Light']);
      const schema = await t.client().get('/api/themes/schema').expect(200);
      expect(schema.body.colorTokens).toContain('primary');
    });

    it('admins add themes without a restart; values are validated', async () => {
      const p = await t.participant('themer');
      await p.post('/api/themes', { name: 'Ocean', mode: 'light', tokens: LIGHT_THEME }).expect(403);
      const bad = { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: 'url(javascript:alert(1))' } };
      const rejected = await admin.post('/api/themes', { name: 'Evil', mode: 'light', tokens: bad }).expect(400);
      expect(rejected.body.details[0].message).toMatch(/colors.primary/);
      const created = await admin.post('/api/themes', { name: 'Ocean', mode: 'light', tokens: { ...LIGHT_THEME, colors: { ...LIGHT_THEME.colors, primary: '#006a6a' } } }).expect(201);
      expect(created.body.warnings).toEqual([]);
      await admin.post('/api/themes', { name: 'ocean', mode: 'dark', tokens: LIGHT_THEME }).expect(409);
      const list = await p.get('/api/themes').expect(200);
      expect(list.body.map((x: { name: string }) => x.name)).toContain('Ocean');

      await p.put('/api/me/preferences', { themeId: created.body.theme.id }).expect(204);
      expect((await p.get('/api/auth/me')).body.user.themeId).toBe(created.body.theme.id);
      await admin.delete(`/api/themes/${created.body.theme.id}`).expect(204);
      expect((await p.get('/api/auth/me')).body.user.themeId).toBeNull();

      const light = list.body.find((x: { name: string }) => x.name === 'Light');
      await admin.delete(`/api/themes/${light.id}`).expect(409);
    });
  });

  describe('GDPR: export and delete my account', () => {
    it('exports my data without secrets', async () => {
      const u = await t.participant('exporter');
      const res = await u.get('/api/me/export').expect(200);
      expect(res.headers['content-disposition']).toMatch(/attachment/);
      expect(res.body.profile.username).toBe('exporter');
      expect(res.body.activityLog.some((a: { action: string }) => a.action === 'user.registered')).toBe(true);
      expect(JSON.stringify(res.body)).not.toMatch(/argon2|token_hash|passwordHash/);
    });

    it('refuses while I still organize upcoming events, then deletes and anonymises', async () => {
      const u = await t.participant('quitter');
      const id = await idOf(u);
      await admin.patch(`/api/admin/users/${id}/role`, { role: 'ORGANIZER' }).expect(204);
      const loc = (await u.post('/api/locations', { name: 'Quitter room' }).expect(201)).body.id;
      const ev = (await u.post('/api/events', { title: 'Last event', description: 'Before I leave.', startsAt: inHours(5), endsAt: inHours(6), locationId: loc, capacity: 5 }).expect(201)).body.id;

      await u.delete('/api/me', { password: 'wrong' }).expect(400);
      const blocked = await u.delete('/api/me', { password: 'Participant-pass-1' }).expect(409);
      expect(blocked.body.code).toBe('OWNS_UPCOMING_EVENTS');

      await u.delete(`/api/events/${ev}`).expect(204);
      await u.delete('/api/me', { password: 'Participant-pass-1' }).expect(204);
      expect((await u.get('/api/auth/me')).body.authenticated).toBe(false);
      await t.client().post('/api/auth/login', { username: 'quitter', password: 'Participant-pass-1' }).expect(401);
      // The username is free again.
      await t.participant('quitter', 'Brand-new-person-1');
      const audit = await admin.get(`/api/admin/audit-log?q=${id}`).expect(200);
      expect(audit.body.items.every((a: { actorLabel: string }) => a.actorLabel !== 'quitter')).toBe(true);
    });

    it('the last admin cannot delete their account', async () => {
      const res = await admin.delete('/api/me', { password: ADMIN.password }).expect(409);
      expect(res.body.code).toBe('LAST_ADMIN');
    });
  });
});
