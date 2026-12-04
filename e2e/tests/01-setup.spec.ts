import { expect, test } from '@playwright/test';
import { ADMIN, ORGANIZER, SETUP_TOKEN } from './helpers';

test.describe('first-run setup', () => {
  test('connects the bundled database, creates the admin and an organizer, then locks', async ({ page, request }) => {
    test.setTimeout(180_000);
    const status = await (await request.get('/api/setup/status')).json();
    test.skip(!status.setupRequired, 'This stack is already set up.');

    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);

    // Step 1: the token.
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('The setup token is required.')).toBeVisible();
    await page.getByLabel('Setup token').fill('wrong-token-000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('The setup token is not correct.')).toBeVisible();
    await page.getByLabel('Setup token').fill(SETUP_TOKEN);
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 2: the database, when the stack starts without one (Docker Compose).
    if (status.stage === 'database') {
      const bundled = page.getByRole('radio', { name: /Bundled \(Docker Compose\)/ });
      await expect(bundled).toBeVisible({ timeout: 20_000 });
      await expect(bundled).toHaveAttribute('aria-checked', 'true');
      // The bundled server needs no administrator password.
      await expect(page.getByText('you don\'t need a password')).toBeVisible();
      await expect(page.getByLabel('Administrator password')).toHaveCount(0);
      await expect(page.getByTestId('connection-string')).toContainText('postgresql://eventhub:••••••••@db:5432/eventhub');

      await page.getByLabel('Database name').fill('Bad-Name');
      await page.getByRole('button', { name: 'Test connection' }).click();
      await expect(page.getByText('Use lower-case letters, digits and underscores')).toBeVisible();
      await page.getByLabel('Database name').fill('eventhub');

      await page.getByRole('button', { name: 'Test connection' }).click();
      await expect(page.getByText('Connection works')).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: 'Create database' }).click();
      await expect(page.getByText('Database connected')).toBeVisible({ timeout: 120_000 });
    }

    // Step 3: the administrator, plus the optional organizer the other suites use.
    const admin = page.getByRole('group', { name: 'Administrator' });
    await admin.getByLabel('Username').fill(ADMIN.username);
    await admin.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await admin.getByLabel('Repeat password').fill(ADMIN.password);
    await expect(page.getByRole('group', { name: 'Organizer' })).toHaveCount(0);
    await page.getByLabel('Also create a separate organizer account').check();
    const orga = page.getByRole('group', { name: 'Organizer' });
    await orga.getByLabel('Username').fill(ORGANIZER.username);
    await orga.getByLabel('Password', { exact: true }).fill('short');
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await expect(orga.getByText('Password must be at least 10 characters.')).toBeVisible();

    await orga.getByLabel('Password', { exact: true }).fill(ORGANIZER.password);
    await orga.getByLabel('Repeat password').fill(ORGANIZER.password);
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await expect(page).toHaveURL(/\/login/);

    const after = await (await request.get('/api/setup/status')).json();
    expect(after).toMatchObject({ setupRequired: false, stage: 'done' });
    await page.goto('/setup');
    await expect(page).toHaveURL(/\/login/);
  });
});
