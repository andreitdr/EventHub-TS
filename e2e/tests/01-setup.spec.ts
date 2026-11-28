import { expect, test } from '@playwright/test';
import { ADMIN, ORGANIZER, SETUP_TOKEN } from './helpers';

test.describe('first-run setup', () => {
  test('creates the admin and the first organizer, then locks', async ({ page, request }) => {
    const status = await (await request.get('/api/setup/status')).json();
    test.skip(!status.setupRequired, 'This stack is already set up.');

    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByText('Database connected')).toBeVisible();

    // Client-side validation first.
    await page.getByRole('button', { name: 'Create accounts' }).click();
    await expect(page.getByText('The setup token is required.')).toBeVisible();

    await page.getByLabel('Setup token').fill('wrong-token-000');
    const admin = page.getByRole('group', { name: 'Administrator' });
    await admin.getByLabel('Username').fill(ADMIN.username);
    await admin.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await admin.getByLabel('Repeat password').fill(ADMIN.password);
    const orga = page.getByRole('group', { name: 'First organizer' });
    await orga.getByLabel('Username').fill(ORGANIZER.username);
    await orga.getByLabel('Password', { exact: true }).fill('short');
    await page.getByRole('button', { name: 'Create accounts' }).click();
    await expect(orga.getByText('Password must be at least 10 characters.')).toBeVisible();

    await orga.getByLabel('Password', { exact: true }).fill(ORGANIZER.password);
    await orga.getByLabel('Repeat password').fill(ORGANIZER.password);
    await page.getByRole('button', { name: 'Create accounts' }).click();
    await expect(page.getByText('The setup token is not correct.')).toBeVisible();

    await page.getByLabel('Setup token').fill(SETUP_TOKEN);
    await page.getByRole('button', { name: 'Create accounts' }).click();
    await expect(page).toHaveURL(/\/login/);

    const after = await (await request.get('/api/setup/status')).json();
    expect(after.setupRequired).toBe(false);
    await page.goto('/setup');
    await expect(page).toHaveURL(/\/login/);
  });
});
