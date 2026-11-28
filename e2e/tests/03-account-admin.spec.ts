import { expect, type Page, test } from '@playwright/test';
import { generate } from 'otplib';
import { ADMIN, expectToast, run, signIn } from './helpers';

async function register(page: Page, username: string, password: string) {
  await page.goto('/register');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Repeat password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/events$/);
}

test.describe.serial('account security, admin and privacy', () => {
  const user = `sec${run}`;
  const password = 'Secure-pass-2026';
  let secret = '';

  test('turns on two-step verification and must use it at sign-in', async ({ page, browser }) => {
    await register(page, user, password);
    await page.goto('/account');
    await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
    await expect(page.getByAltText('QR code for your authenticator app')).toBeVisible();
    secret = (await page.locator('.secret').textContent())!.trim();
    await page.getByLabel('6-digit code').fill(await generate({ secret }));
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText('Save these recovery codes')).toBeVisible();

    const other = await (await browser.newContext()).newPage();
    await signIn(other, user, password);
    await expect(other.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
    await other.getByLabel('Code').fill('000000');
    await other.getByRole('button', { name: 'Verify' }).click();
    await expect(other.getByText('That code is not correct.')).toBeVisible();
    await other.getByLabel('Code').fill(await generate({ secret, epoch: Math.floor(Date.now() / 1000) + 30 }));
    await other.getByRole('button', { name: 'Verify' }).click();
    await expect(other).toHaveURL(/\/events$/);
  });

  test('adds a passkey and signs in with it, skipping the password', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });

    // A separate account: the 2FA user's codes are single-use within their 30-second window.
    await register(page, `pk${run}`, 'Passkey-user-2026');

    await page.goto('/account');
    await page.getByLabel('Name (e.g. "Work laptop")').fill('Test key');
    await page.getByRole('button', { name: 'Add a passkey' }).click();
    await expectToast(page, 'Passkey added.');

    await page.context().clearCookies();
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
    await expect(page).toHaveURL(/\/events$/);
  });

  test('an admin resets a password; the user must choose a new one', async ({ page, browser }) => {
    const victim = `lost${run}`;
    const vPage = await (await browser.newContext()).newPage();
    await register(vPage, victim, 'Forgotten-pass-1');

    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin/users');
    await page.getByLabel('Search username').fill(victim);
    await page.getByRole('button', { name: `Actions for ${victim}` }).click();
    await page.getByRole('menuitem', { name: 'Reset password…' }).click();
    await page.getByRole('button', { name: 'Generate temporary password' }).click();
    const temp = (await page.getByRole('dialog').locator('code').textContent())!.trim();
    await page.getByRole('button', { name: 'Done' }).click();

    // The old session ended.
    await vPage.reload();
    await expect(vPage).toHaveURL(/\/login/);

    await signIn(vPage, victim, temp);
    await expect(vPage).toHaveURL(/\/change-password/);
    await vPage.getByLabel('Temporary password').fill(temp);
    await vPage.getByLabel('New password', { exact: true }).fill('Remembered-now-22');
    await vPage.getByLabel('Repeat new password').fill('Remembered-now-22');
    await vPage.getByRole('button', { name: 'Save new password' }).click();
    await expect(vPage).toHaveURL(/\/events$/);

    await page.goto('/admin/audit-log');
    await expect(page.getByRole('row').filter({ hasText: 'user.password_reset' }).first()).toBeVisible();
  });

  test('an admin adds a theme and an open page picks it up without a reload', async ({ page, browser }, testInfo) => {
    // Unique per attempt, so retries and --repeat-each don't collide with names created earlier.
    const tag = `${run}${testInfo.repeatEachIndex}${testInfo.retry}`;
    const viewer = await (await browser.newContext()).newPage();
    await register(viewer, `viewer${tag}`, 'Watching-theme-1');

    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/admin/themes');
    await page.getByRole('button', { name: 'New theme' }).click();
    await page.getByLabel('Name').fill(`Sunset ${tag}`);
    await page.getByLabel('primary hex value', { exact: true }).fill('#c2410c');
    await page.getByLabel('primary hex value', { exact: true }).press('Tab');
    await page.getByRole('button', { name: 'Save theme' }).click();
    await expectToast(page, /Theme saved|Saved, with/);

    await viewer.getByRole('button', { name: 'Choose a theme' }).click();
    await expect(viewer.getByRole('menuitem', { name: `Sunset ${tag}` })).toBeVisible();
    await viewer.getByRole('menuitem', { name: `Sunset ${tag}` }).click();
    await expect.poll(() => viewer.evaluate(() => document.documentElement.style.getPropertyValue('--mat-sys-primary'))).toBe('#c2410c');
    // The choice must stick: still applied a moment later and after a reload (it was saved to the account).
    await viewer.waitForTimeout(1500);
    expect(await viewer.evaluate(() => document.documentElement.style.getPropertyValue('--mat-sys-primary'))).toBe('#c2410c');
    await viewer.reload();
    await expect.poll(() => viewer.evaluate(() => document.documentElement.style.getPropertyValue('--mat-sys-primary'))).toBe('#c2410c');
  });

  test('downloads my data and deletes my account', async ({ page }) => {
    const leaver = `bye${run}`;
    await register(page, leaver, 'Leaving-soon-123');
    await page.goto('/account');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download my data' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('eventhub-my-data.json');

    await page.getByRole('button', { name: 'Delete my account…' }).click();
    await page.getByLabel('Your password').fill('wrong-password');
    await page.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.getByText('Your password is not correct.')).toBeVisible();
    await page.getByLabel('Your password').fill('Leaving-soon-123');
    await page.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, leaver, 'Leaving-soon-123');
    await expect(page.getByRole('alert')).toContainText('Incorrect username or password.');
  });
});
