import { type APIRequestContext, type BrowserContext, expect, type Page } from '@playwright/test';

/** Test accounts for the E2E stack. Override with env vars when running against a stack set up differently. */
export const ADMIN = { username: process.env.E2E_ADMIN_USER ?? 'admin', password: process.env.E2E_ADMIN_PASSWORD ?? 'Strong-root-2026!' };
export const ORGANIZER = { username: process.env.E2E_ORGANIZER_USER ?? 'orga', password: process.env.E2E_ORGANIZER_PASSWORD ?? 'Events-plan-2026!' };
export const SETUP_TOKEN = process.env.SETUP_TOKEN ?? 'local-compose-token-0123456789';

/** A unique suffix so the suites can run again against the same database. */
export const run = Date.now().toString(36).slice(-5);

/** `datetime-local` value for `days` from now at the given hour, in the browser's time zone. */
export function localDate(days: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function signIn(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  // Wait for the answer, so a following page.goto() doesn't abort the sign-in request.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/auth/login')),
    page.getByRole('button', { name: 'Sign in', exact: true }).click(),
  ]);
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Picks an option in a Material select found by its label. */
export async function choose(page: Page, label: string | RegExp, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

/** Calls the API with the context's cookies and the XSRF header, like the app does. */
export async function api(context: BrowserContext, request: APIRequestContext, method: 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, data?: object) {
  const cookies = await context.cookies();
  const xsrf = cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '';
  return request.fetch(url, { method, data, headers: { 'X-XSRF-TOKEN': decodeURIComponent(xsrf) } });
}

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.locator('mat-snack-bar-container').filter({ hasText: text })).toBeVisible();
}
