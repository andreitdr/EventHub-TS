import sharp from 'sharp';
import { EventEntity } from '../src/events/event.entity.js';
import { ADMIN, type Client, inHours, ORGANIZER, startApp, type TestApp } from './helpers/app.js';

describe('events, locations and registrations', () => {
  let t: TestApp;
  let orga: Client;
  let admin: Client;
  let roomA: string;
  let roomB: string;
  let hall: string;

  const event = (over: Record<string, unknown> = {}) => ({
    title: 'Angular meetup',
    description: 'Talks about signals and forms.',
    startsAt: inHours(24),
    endsAt: inHours(26),
    locationId: roomA,
    capacity: 10,
    ...over,
  });

  beforeAll(async () => {
    t = await startApp();
    orga = await t.signIn(ORGANIZER.username, ORGANIZER.password);
    admin = await t.signIn(ADMIN.username, ADMIN.password);
    roomA = (await orga.post('/api/locations', { name: 'Room A', address: 'Main street 1', maxCapacity: 50 }).expect(201)).body.id;
    roomB = (await orga.post('/api/locations', { name: 'Room B' }).expect(201)).body.id;
    hall = (await orga.post('/api/locations', { name: 'Great Hall', maxCapacity: 500 }).expect(201)).body.id;
  }, 120_000);
  afterAll(() => t.close());

  describe('locations', () => {
    it('keeps names unique (case-insensitive) and lists active ones', async () => {
      await orga.post('/api/locations', { name: 'room a' }).expect(409);
      const list = await orga.get('/api/locations').expect(200);
      expect(list.body.map((l: { name: string }) => l.name)).toEqual(['Great Hall', 'Room A', 'Room B']);
    });

    it('only admins edit and archive; archived locations disappear from the list', async () => {
      const id = (await orga.post('/api/locations', { name: 'Old basement' }).expect(201)).body.id;
      await orga.patch(`/api/locations/${id}`, { name: 'Basement' }).expect(403);
      await admin.post(`/api/locations/${id}/archive`).expect(200);
      const list = await orga.get('/api/locations').expect(200);
      expect(list.body.find((l: { id: string }) => l.id === id)).toBeUndefined();
      await orga.post('/api/events', event({ locationId: id })).expect(400);
    });
  });

  describe('creating events', () => {
    it('creates an event and returns the full view', async () => {
      const res = await orga.post('/api/events', event({ tags: ['Web', ' angular ', 'web'] })).expect(201);
      expect(res.body).toMatchObject({
        title: 'Angular meetup',
        status: 'upcoming',
        location: { name: 'Room A' },
        tags: ['angular', 'web'],
        registrationCount: 0,
        spotsLeft: 10,
        owner: { username: ORGANIZER.username },
        viewer: { isOwner: true, canEdit: true, canRegister: false, registrationBlock: 'OWNER' },
      });
    });

    it('validates times, capacity and fields with clear messages', async () => {
      const past = await orga.post('/api/events', event({ startsAt: inHours(-1), endsAt: inHours(1) })).expect(400);
      expect(past.body.details[0]).toEqual({ field: 'startsAt', message: 'The start must be in the future.' });
      const backwards = await orga.post('/api/events', event({ startsAt: inHours(50), endsAt: inHours(49) })).expect(400);
      expect(backwards.body.details[0].field).toBe('endsAt');
      const tooBig = await orga.post('/api/events', event({ capacity: 51, startsAt: inHours(100), endsAt: inHours(101) })).expect(422);
      expect(tooBig.body.details[0]).toEqual({ field: 'capacity', message: 'Room A holds at most 50 people.' });
      const missing = await orga.post('/api/events', { title: 'x' }).expect(400);
      const fields = missing.body.details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['title', 'description', 'startsAt', 'endsAt', 'locationId', 'capacity']));
    });

    it('participants cannot create events', async () => {
      const p = await t.participant('pat');
      await p.post('/api/events', event()).expect(403);
    });
  });

  describe('no overlapping events at one location', () => {
    it('refuses an overlap with 409 naming the other event, but allows back-to-back and other rooms', async () => {
      await orga.post('/api/events', event({ title: 'Morning talk', startsAt: inHours(200), endsAt: inHours(202) })).expect(201);
      const overlap = await orga.post('/api/events', event({ title: 'Clash', startsAt: inHours(201), endsAt: inHours(203) })).expect(409);
      expect(overlap.body.code).toBe('LOCATION_OVERLAP');
      expect(overlap.body.message).toContain('Morning talk');
      // [start, end): an event may start exactly when the previous one ends.
      await orga.post('/api/events', event({ title: 'Right after', startsAt: inHours(202), endsAt: inHours(203) })).expect(201);
      await orga.post('/api/events', event({ title: 'Other room', locationId: roomB, startsAt: inHours(201), endsAt: inHours(203) })).expect(201);
    });

    it('the availability check names the conflict before saving', async () => {
      const res = await orga.get(`/api/events/availability?locationId=${roomA}&startsAt=${inHours(201)}&endsAt=${inHours(201.5)}`).expect(200);
      expect(res.body.available).toBe(false);
      expect(res.body.conflict.title).toBe('Morning talk');
    });

    it('holds under concurrent requests: exactly one of ten identical bookings succeeds', async () => {
      const body = event({ title: 'Race', locationId: hall, startsAt: inHours(300), endsAt: inHours(301) });
      const results = await Promise.all(Array.from({ length: 10 }, () => orga.post('/api/events', body)));
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(1);
      expect(statuses.filter((s) => s === 409)).toHaveLength(9);
    });
  });

  describe('editing', () => {
    it('only the owner edits; admins cannot edit content', async () => {
      const id = (await orga.post('/api/events', event({ startsAt: inHours(400), endsAt: inHours(401) })).expect(201)).body.id;
      await admin.patch(`/api/events/${id}`, { title: 'Hijacked' }).expect(403);
      const other = await t.signIn(ADMIN.username, ADMIN.password);
      await other.patch(`/api/events/${id}`, { title: 'Nope' }).expect(403);
      const ok = await orga.patch(`/api/events/${id}`, { title: 'Renamed meetup', tags: ['x'] }).expect(200);
      expect(ok.body).toMatchObject({ title: 'Renamed meetup', tags: ['x'] });
    });

    it("can't lower capacity below registrations, and registrants hear about time changes", async () => {
      const id = (await orga.post('/api/events', event({ capacity: 5, startsAt: inHours(500), endsAt: inHours(501) })).expect(201)).body.id;
      const a = await t.participant('reg_a');
      const b = await t.participant('reg_b');
      await a.post(`/api/events/${id}/registrations`).expect(201);
      await b.post(`/api/events/${id}/registrations`).expect(201);
      const low = await orga.patch(`/api/events/${id}`, { capacity: 1 }).expect(422);
      expect(low.body.details[0].field).toBe('capacity');
      await orga.patch(`/api/events/${id}`, { startsAt: inHours(510), endsAt: inHours(511) }).expect(200);
      const notes = await a.get('/api/notifications?unreadOnly=true').expect(200);
      expect(notes.body.items[0]).toMatchObject({ type: 'EVENT_UPDATED', payload: { eventId: id } });
      expect((await a.get('/api/notifications/unread-count')).body.count).toBe(1);
      await a.post('/api/notifications/read', {}).expect(204);
      expect((await a.get('/api/notifications/unread-count')).body.count).toBe(0);
    });

    it("can't edit an event that already started", async () => {
      const id = await insertEvent({ title: 'Started', startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000) });
      await orga.patch(`/api/events/${id}`, { title: 'Too late' }).expect(422);
    });
  });

  describe('registrations', () => {
    it('registers once, refuses duplicates, and cancelling frees the seat', async () => {
      const id = (await orga.post('/api/events', event({ capacity: 1, startsAt: inHours(600), endsAt: inHours(601) })).expect(201)).body.id;
      const p1 = await t.participant('seat_one');
      const p2 = await t.participant('seat_two');
      const res = await p1.post(`/api/events/${id}/registrations`).expect(201);
      expect(res.body).toMatchObject({ registrationCount: 1, spotsLeft: 0, viewer: { isRegistered: true, registrationBlock: 'REGISTERED' } });
      await p1.post(`/api/events/${id}/registrations`).expect(409);
      const full = await p2.post(`/api/events/${id}/registrations`).expect(409);
      expect(full.body.code).toBe('EVENT_FULL');
      await p1.delete(`/api/events/${id}/registrations/me`).expect(204);
      await p1.delete(`/api/events/${id}/registrations/me`).expect(404);
      await p2.post(`/api/events/${id}/registrations`).expect(201);
    });

    it("the owner can't register for their own event", async () => {
      const id = (await orga.post('/api/events', event({ startsAt: inHours(700), endsAt: inHours(701) })).expect(201)).body.id;
      await orga.post(`/api/events/${id}/registrations`).expect(422);
    });

    it('refuses registration for events that started or ended', async () => {
      const running = await insertEvent({ title: 'Running', startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000) });
      const ended = await insertEvent({ title: 'Ended', startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() - 3_600_000) });
      const p = await t.participant('late_comer');
      await p.post(`/api/events/${running}/registrations`).expect(422);
      await p.post(`/api/events/${ended}/registrations`).expect(422);
    });

    it('holds under concurrency: 20 people race for 3 seats, exactly 3 get in', async () => {
      const id = (await orga.post('/api/events', event({ capacity: 3, locationId: roomB, startsAt: inHours(800), endsAt: inHours(801) })).expect(201)).body.id;
      const people = await Promise.all(Array.from({ length: 20 }, (_, i) => t.participant(`racer${i}`)));
      const results = await Promise.all(people.map((p) => p.post(`/api/events/${id}/registrations`)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(3);
      expect(results.filter((r) => r.status === 409)).toHaveLength(17);
      const view = await orga.get(`/api/events/${id}`).expect(200);
      expect(view.body.registrationCount).toBe(3);
    });

    it('the same person double-clicking registers once', async () => {
      const id = (await orga.post('/api/events', event({ capacity: 10, locationId: roomB, startsAt: inHours(900), endsAt: inHours(901) })).expect(201)).body.id;
      const p = await t.participant('double_click');
      const results = await Promise.all(Array.from({ length: 5 }, () => p.post(`/api/events/${id}/registrations`)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    });

    it('attendee names are for the owner and admins only', async () => {
      const id = (await orga.post('/api/events', event({ startsAt: inHours(1000), endsAt: inHours(1001) })).expect(201)).body.id;
      const p = await t.participant('attendee1');
      await p.post(`/api/events/${id}/registrations`).expect(201);
      const list = await orga.get(`/api/events/${id}/attendees`).expect(200);
      expect(list.body.items.map((a: { username: string }) => a.username)).toEqual(['attendee1']);
      await admin.get(`/api/events/${id}/attendees`).expect(200);
      await p.get(`/api/events/${id}/attendees`).expect(403);
      const otherOrga = await makeOrganizer('other_orga');
      await otherOrga.get(`/api/events/${id}/attendees`).expect(403);
    });
  });

  describe('listing, sorting, searching', () => {
    let lister: Client;
    beforeAll(async () => {
      const o = await makeOrganizer('lister');
      lister = o;
      const loc = (await o.post('/api/locations', { name: 'Zeta Lab' }).expect(201)).body.id;
      const locB = (await o.post('/api/locations', { name: 'Alpha Lab' }).expect(201)).body.id;
      await o.post('/api/events', event({ title: 'banana workshop', locationId: loc, startsAt: inHours(2000), endsAt: inHours(2001), tags: ['food'] })).expect(201);
      await o.post('/api/events', event({ title: 'Apple talk', locationId: locB, startsAt: inHours(2002), endsAt: inHours(2003) })).expect(201);
      await o.post('/api/events', event({ title: 'Cherry party', locationId: loc, startsAt: inHours(1999), endsAt: inHours(1999.5), tags: ['food', 'party'] })).expect(201);
    });

    const titles = (res: { body: { items: Array<{ title: string }> } }) => res.body.items.map((e) => e.title);

    it('sorts by date, title (case-insensitive) and location', async () => {
      expect(titles(await lister.get('/api/events?scope=mine&sort=startsAt').expect(200))).toEqual(['Cherry party', 'banana workshop', 'Apple talk']);
      expect(titles(await lister.get('/api/events?scope=mine&sort=title').expect(200))).toEqual(['Apple talk', 'banana workshop', 'Cherry party']);
      expect(titles(await lister.get('/api/events?scope=mine&sort=title&order=desc').expect(200))).toEqual(['Cherry party', 'banana workshop', 'Apple talk']);
      expect(titles(await lister.get('/api/events?scope=mine&sort=location').expect(200))).toEqual(['Apple talk', 'Cherry party', 'banana workshop']);
    });

    it('searches, filters by tag and paginates', async () => {
      expect(titles(await lister.get('/api/events?scope=mine&q=BANANA').expect(200))).toEqual(['banana workshop']);
      expect(titles(await lister.get('/api/events?scope=mine&q=alpha').expect(200))).toEqual(['Apple talk']);
      expect(titles(await lister.get('/api/events?scope=mine&tag=Party').expect(200))).toEqual(['Cherry party']);
      const page = await lister.get('/api/events?scope=mine&pageSize=2&page=2').expect(200);
      expect(page.body).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
      expect(page.body.items).toHaveLength(1);
      // A LIKE wildcard is searched for literally.
      expect(titles(await lister.get('/api/events?scope=mine&q=%25').expect(200))).toEqual([]);
    });

    it('rejects unknown sort fields instead of passing them to SQL', async () => {
      await lister.get('/api/events?sort=password_hash').expect(400);
      await lister.get('/api/events?scope=everything').expect(400);
    });

    it('splits upcoming, running and past', async () => {
      const upcoming = await lister.get('/api/events?scope=upcoming&pageSize=100').expect(200);
      expect(upcoming.body.items.every((e: { status: string }) => e.status === 'upcoming')).toBe(true);
      const running = await lister.get('/api/events?scope=running').expect(200);
      expect(running.body.items.every((e: { status: string }) => e.status === 'running')).toBe(true);
      expect(titles(running)).toContain('Running');
      const past = await lister.get('/api/events?scope=past').expect(200);
      expect(titles(past)).toContain('Ended');
    });
  });

  describe('delete, transfer, covers', () => {
    it('admins can delete any event; registrants and the owner are told', async () => {
      const id = (await orga.post('/api/events', event({ title: 'To delete', startsAt: inHours(3000), endsAt: inHours(3001) })).expect(201)).body.id;
      const p = await t.participant('deleted_fan');
      await p.post(`/api/events/${id}/registrations`).expect(201);
      const someoneElse = await makeOrganizer('not_owner');
      await someoneElse.delete(`/api/events/${id}`).expect(403);
      await admin.delete(`/api/events/${id}`).expect(204);
      await orga.get(`/api/events/${id}`).expect(404);
      expect((await p.get('/api/notifications')).body.items[0].type).toBe('EVENT_DELETED');
      expect((await orga.get('/api/notifications')).body.items[0].message).toMatch(/administrator removed/);
    });

    it('transfers an event to another organizer, who is notified and can edit', async () => {
      const id = (await orga.post('/api/events', event({ title: 'Handover', startsAt: inHours(3100), endsAt: inHours(3101) })).expect(201)).body.id;
      const p = await t.participant('not_an_organizer');
      const pId = (await p.get('/api/auth/me')).body.user.id;
      await orga.post(`/api/events/${id}/transfer`, { toUserId: pId }).expect(400);
      const heir = await makeOrganizer('heir');
      const heirId = (await heir.get('/api/auth/me')).body.user.id;
      const res = await orga.post(`/api/events/${id}/transfer`, { toUserId: heirId }).expect(200);
      expect(res.body.owner.username).toBe('heir');
      await orga.patch(`/api/events/${id}`, { title: 'Mine again?' }).expect(403);
      await heir.patch(`/api/events/${id}`, { title: 'Handover (new owner)' }).expect(200);
      expect((await heir.get('/api/notifications')).body.items[0].type).toBe('EVENT_TRANSFERRED');
    });

    it('accepts real images only, re-encodes them, and serves them back', async () => {
      const id = (await orga.post('/api/events', event({ title: 'With cover', startsAt: inHours(3200), endsAt: inHours(3201) })).expect(201)).body.id;
      const png = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#336699' } }).png().toBuffer();
      const fake = Buffer.from('<svg onload="alert(1)"></svg>');
      expect((await orga.upload(`/api/events/${id}/cover`, 'file', fake, 'x.png')).status).toBe(415);
      expect((await admin.upload(`/api/events/${id}/cover`, 'file', png, 'x.png')).status).toBe(403);
      expect((await orga.upload(`/api/events/${id}/cover`, 'file', png, 'cover.png')).status).toBe(204);
      const view = await orga.get(`/api/events/${id}`).expect(200);
      expect(view.body.coverUrl).toMatch(new RegExp(`^/api/events/${id}/cover\\?v=\\d+$`));
      const img = await orga.get(`/api/events/${id}/cover`).expect(200);
      expect(img.headers['content-type']).toBe('image/webp');
      const meta = await sharp(img.body as Buffer).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBe(1600);
      const huge = Buffer.concat([png, Buffer.alloc(6 * 1024 * 1024)]);
      expect((await orga.upload(`/api/events/${id}/cover`, 'file', huge, 'big.png')).status).toBe(413);
    });
  });

  describe('dashboard and calendar', () => {
    it('lists running events and registration counts per event', async () => {
      const running = await orga.get('/api/dashboard/running').expect(200);
      expect(running.body.map((e: { title: string }) => e.title)).toContain('Running');
      const stats = await orga.get('/api/dashboard/registrations?scope=upcoming&pageSize=100').expect(200);
      expect(stats.body.summary.events).toBeGreaterThan(0);
      const row = stats.body.page.items.find((r: { registrationCount: number }) => r.registrationCount === 3);
      expect(row).toMatchObject({ capacity: 3, fillRate: 1 });
      expect(stats.body.page.items.every((r: { owner: { username: string } }) => r.owner.username === ORGANIZER.username)).toBe(true);
    });

    it('exports .ics for one event and for my registrations, plus a revocable feed', async () => {
      const id = (await orga.post('/api/events', event({ title: 'Calendar test', startsAt: inHours(4000), endsAt: inHours(4001) })).expect(201)).body.id;
      const p = await t.participant('cal_user');
      await p.post(`/api/events/${id}/registrations`).expect(201);
      const one = await p.get(`/api/events/${id}/calendar.ics`).expect(200);
      expect(one.headers['content-type']).toMatch(/text\/calendar/);
      expect(one.text).toContain('SUMMARY:Calendar test');
      const mine = await p.get('/api/me/calendar.ics').expect(200);
      expect(mine.text).toContain('SUMMARY:Calendar test');

      const { url } = (await p.post('/api/me/calendar-feed').expect(200)).body;
      const path = new URL(url).pathname;
      const feed = await t.client().get(path).expect(200);
      expect(feed.text).toContain('BEGIN:VCALENDAR');
      await p.delete('/api/me/calendar-feed').expect(204);
      await t.client().get(path).expect(404);
    });
  });

  // --- helpers ---

  async function insertEvent(over: Partial<EventEntity>): Promise<string> {
    const me = (await orga.get('/api/auth/me')).body.user.id;
    const room = (await orga.post('/api/locations', { name: `Room ${Math.random().toString(36).slice(2, 8)}` }).expect(201)).body.id;
    const saved = await t.db.getRepository(EventEntity).save(
      t.db.getRepository(EventEntity).create({ ownerId: me, description: 'Inserted directly by the test.', locationId: room, capacity: 10, ...over } as EventEntity),
    );
    return saved.id;
  }

  async function makeOrganizer(username: string): Promise<Client> {
    const c = await t.participant(username);
    const id = (await c.get('/api/auth/me')).body.user.id;
    await admin.patch(`/api/admin/users/${id}/role`, { role: 'ORGANIZER' }).expect(204);
    return c;
  }
});
