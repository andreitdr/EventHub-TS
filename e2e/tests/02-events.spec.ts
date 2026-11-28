import { type Browser, expect, type Page, test } from '@playwright/test';
import { ADMIN, choose, expectToast, localDate, ORGANIZER, run, signIn, signOut } from './helpers';

const room = `Room ${run}`;
const title = `Signals deep dive ${run}`;

async function newParticipant(browser: Browser, username: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/register');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill('Participant-pass-1');
  await page.getByLabel('Repeat password').fill('Participant-pass-1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/events$/);
  return page;
}

test.describe.serial('events, registrations and notifications', () => {
  test('an organizer sign-up waits for approval by another organizer', async ({ page, browser }) => {
    const name = `newbie${run}`;
    await page.goto('/register');
    await page.getByRole('radio', { name: /Organize events/ }).click();
    await page.getByLabel('Username').fill(ORGANIZER.username);
    await expect(page.getByText('This username is already taken.')).toBeVisible();
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Password', { exact: true }).fill('Sunny-days-0077');
    await page.getByLabel('Repeat password').fill('Sunny-days-0077');
    await page.getByRole('button', { name: 'Request organizer account' }).click();
    await expect(page.getByText('waiting for approval')).toBeVisible();

    await signIn(page, name, 'Sunny-days-0077');
    await expect(page.getByRole('alert')).toContainText('waiting for approval');

    const orga = await (await browser.newContext()).newPage();
    await signIn(orga, ORGANIZER.username, ORGANIZER.password);
    await orga.goto('/organizer/requests');
    const row = orga.locator('tr', { hasText: name });
    await row.getByRole('button', { name: 'Approve' }).click();
    await expectToast(orga, `${name} is now an organizer.`);

    await signIn(page, name, 'Sunny-days-0077');
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole('link', { name: 'My events' })).toBeVisible();
  });

  test('an organizer creates an event, with a new location, validated in the form', async ({ page }) => {
    await signIn(page, ORGANIZER.username, ORGANIZER.password);
    await page.goto('/organizer/events/new');

    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page.getByText('Title is required.')).toBeVisible();

    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Description').fill('Everything about signals, effects and zoneless change detection.');
    await page.getByLabel('Starts').fill(localDate(3, 18));
    await page.getByLabel('Ends').fill(localDate(3, 17));
    await page.getByLabel('Title').click();
    await expect(page.getByText('The end must be after the start.')).toBeVisible();
    await page.getByLabel('Ends').fill(localDate(3, 20));

    await page.getByRole('button', { name: 'New location' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill(room);
    await dialog.getByLabel('Maximum people (optional)').fill('2');
    await dialog.getByRole('button', { name: 'Add location' }).click();
    await expect(dialog).toBeHidden();

    await page.getByLabel('Capacity').fill('5');
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page.getByText(`${room} holds at most 2 people.`)).toBeVisible();
    await page.getByLabel('Capacity').fill('2');

    await page.getByPlaceholder('Add a tag…').fill('frontend, angular');
    await page.getByPlaceholder('Add a tag…').press('Enter');
    await expect(page.getByText('#frontend')).toBeVisible();

    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByText('2 of 2 spots left')).toBeVisible();
  });

  test('a second event at the same place and time is refused, naming the first', async ({ page }) => {
    await signIn(page, ORGANIZER.username, ORGANIZER.password);
    await page.goto('/organizer/events/new');
    await page.getByLabel('Title').fill(`Clash ${run}`);
    await page.getByLabel('Description').fill('This one overlaps and must be refused.');
    await page.getByLabel('Starts').fill(localDate(3, 19));
    await page.getByLabel('Ends').fill(localDate(3, 21));
    await choose(page, 'Location', room);
    await page.getByLabel('Capacity').fill('2');
    await expect(page.getByText(`by "${title}"`)).toBeVisible();
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page.getByRole('alert').first()).toContainText(title);
  });

  test('participants register until the event is full, and can cancel', async ({ browser }) => {
    const a = await newParticipant(browser, `ana${run}`);
    const b = await newParticipant(browser, `bob${run}`);
    const c = await newParticipant(browser, `cyd${run}`);

    for (const p of [a, b]) {
      await p.goto('/events');
      await p.getByRole('link', { name: new RegExp(title) }).click();
      await p.getByRole('button', { name: 'Register' }).click();
      await expectToast(p, 'You are registered.');
      await expect(p.getByText('You are registered', { exact: true })).toBeVisible();
    }

    await c.goto('/events');
    await c.getByRole('link', { name: new RegExp(title) }).click();
    await expect(c.getByText('This event is full')).toBeVisible();
    await expect(c.getByRole('button', { name: 'Register' })).toHaveCount(0);

    await b.getByRole('button', { name: 'Cancel my registration' }).click();
    await b.getByRole('dialog').getByRole('button', { name: 'Cancel registration' }).click();
    await expectToast(b, 'Your registration was cancelled.');

    await c.reload();
    await c.getByRole('button', { name: 'Register' }).click();
    await expect(c.getByText('0 of 2 spots left')).toBeVisible();

    await a.goto('/my-registrations');
    await expect(a.getByRole('link', { name: new RegExp(title) })).toBeVisible();
    const ics = await a.request.get('/api/me/calendar.ics');
    expect(await ics.text()).toContain(`SUMMARY:${title}`);
  });

  test('sorting, searching and the dashboard', async ({ page }) => {
    await signIn(page, ORGANIZER.username, ORGANIZER.password);
    await page.goto('/events');
    await page.getByRole('textbox', { name: 'Search' }).fill(`deep dive ${run}`);
    await expect(page.getByText('1 event', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`q=deep`));
    await choose(page, 'Sort by', 'Title');
    await expect(page).toHaveURL(/sort=title/);

    await page.goto('/dashboard');
    const row = page.locator('tr', { hasText: title });
    await expect(row).toContainText('2 / 2');
    await expect(row).toContainText('100%');
  });

  test('changing the time notifies registered people live', async ({ page, browser }) => {
    const fan = await (await browser.newContext()).newPage();
    await signIn(fan, `ana${run}`, 'Participant-pass-1');
    await expect(fan).toHaveURL(/\/events$/);

    await signIn(page, ORGANIZER.username, ORGANIZER.password);
    await page.goto('/organizer/events');
    await page.getByRole('button', { name: `Actions for ${title}` }).click();
    await page.getByRole('menuitem', { name: 'Edit or transfer' }).click();
    await page.getByLabel('Starts').fill(localDate(4, 18));
    await page.getByLabel('Ends').fill(localDate(4, 20));
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expectToast(page, 'Changes saved.');

    // No reload: the notification arrives over the live stream.
    await expectToast(fan, /changed its date, time or location/);
    await fan.getByRole('button', { name: 'Notifications' }).click();
    await expect(fan.getByText(/changed its date, time or location/).first()).toBeVisible();
  });

  test('the owner sees attendees; participants do not', async ({ page, browser }) => {
    await signIn(page, ORGANIZER.username, ORGANIZER.password);
    await page.goto('/organizer/events');
    await page.getByRole('button', { name: `Actions for ${title}` }).click();
    await page.getByRole('menuitem', { name: 'Attendees' }).click();
    await expect(page.getByRole('cell', { name: `ana${run}` })).toBeVisible();

    const fan = await (await browser.newContext()).newPage();
    await signIn(fan, `ana${run}`, 'Participant-pass-1');
    await fan.goto(page.url());
    await expect(fan).toHaveURL(/\/forbidden/);
  });

  test('an admin can delete any event', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/events');
    await page.getByRole('link', { name: new RegExp(title) }).click();
    await expect(page.getByRole('link', { name: 'Edit event' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete event' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete event' }).click();
    await expectToast(page, 'The event was deleted.');
    await signOut(page);
  });
});
