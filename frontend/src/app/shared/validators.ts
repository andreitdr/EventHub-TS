import { HttpClient } from '@angular/common/http';
import type { AbstractControl, AsyncValidatorFn, ValidationErrors, ValidatorFn } from '@angular/forms';
import { catchError, map, of, switchMap, timer } from 'rxjs';

export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/;
export const USERNAME_HINT = '3–30 characters: letters, digits, dot, dash or underscore.';
export const PASSWORD_MIN = 10;

/** Mirrors the API's username rule, for an instant message. The API stays the authority. */
export const usernameValidator: ValidatorFn = (c) => {
  const v = (c.value ?? '').trim();
  if (!v) return null;
  return USERNAME_PATTERN.test(v) ? null : { username: `Username must be ${USERNAME_HINT.toLowerCase()} It must start with a letter or digit.` };
};

function checkPassword(v: string, username: string): ValidationErrors | null {
  if (!v) return null;
  if (v.length < PASSWORD_MIN) return { password: `Password must be at least ${PASSWORD_MIN} characters.` };
  if (v.length > 128) return { password: 'Password must be at most 128 characters.' };
  if (username && v.toLowerCase().includes(username.toLowerCase())) return { password: 'Password must not contain your username.' };
  if (/^(.)\1+$/.test(v)) return { password: 'Password must not be one repeated character.' };
  return null;
}

/** Mirrors the API's password policy. `usernamePath` is the sibling control holding the username. */
export function passwordPolicy(usernamePath?: string): ValidatorFn {
  return (c) => checkPassword(c.value ?? '', usernamePath ? (c.parent?.get(usernamePath)?.value ?? '').trim() : '');
}

/** The same policy when the username is known from elsewhere (e.g. the signed-in user). */
export function passwordPolicyFor(username: () => string): ValidatorFn {
  return (c) => checkPassword(c.value ?? '', username());
}

/** The value must equal the sibling control's value (e.g. "repeat password"). */
export function sameAs(otherPath: string, message = 'The passwords do not match.'): ValidatorFn {
  return (c) => {
    const other = c.parent?.get(otherPath);
    if (!other || !c.value) return null;
    return c.value === other.value ? null : { sameAs: message };
  };
}

/** Asks the API whether a username is free, after the user pauses typing. */
export function usernameAvailable(http: HttpClient): AsyncValidatorFn {
  return (c: AbstractControl) => {
    const v = (c.value ?? '').trim();
    if (!USERNAME_PATTERN.test(v)) return of(null);
    return timer(400).pipe(
      switchMap(() => http.get<{ available: boolean }>('/api/auth/username-available', { params: { username: v } })),
      map((r): ValidationErrors | null => (r.available ? null : { taken: 'This username is already taken.' })),
      catchError(() => of(null)),
    );
  };
}

/** `datetime-local` value (local time, no zone) → Date. */
export function fromLocalInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Date or ISO string → `datetime-local` value in the browser's time zone. */
export function toLocalInput(value: Date | string): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const futureDate: ValidatorFn = (c) => {
  const d = fromLocalInput(c.value);
  if (!d) return null;
  return d.getTime() > Date.now() ? null : { future: 'The start must be in the future.' };
};

/** Group validator: end after start, and at most `maxDays` long. Sets the error on the end control. */
export function dateRange(startPath: string, endPath: string, maxDays = 30): ValidatorFn {
  return (group) => {
    const startCtl = group.get(startPath);
    const endCtl = group.get(endPath);
    const start = fromLocalInput(startCtl?.value);
    const end = fromLocalInput(endCtl?.value);
    let problem: string | null = null;
    if (start && end && end <= start) problem = 'The end must be after the start.';
    else if (start && end && end.getTime() - start.getTime() > maxDays * 86_400_000) problem = `An event can last at most ${maxDays} days.`;
    if (endCtl) {
      const { range: _drop, ...rest } = endCtl.errors ?? {};
      void _drop;
      const next = problem ? { ...rest, range: problem } : rest;
      endCtl.setErrors(Object.keys(next).length ? next : null, { emitEvent: true });
    }
    return null;
  };
}

/** Whole number within [min, max], with a specific message. */
export function wholeNumber(min: number, max: number, label: string): ValidatorFn {
  return (c) => {
    const raw = c.value;
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    if (!Number.isInteger(n)) return { wholeNumber: `${label} must be a whole number.` };
    if (n < min) return { wholeNumber: `${label} must be at least ${min}.` };
    if (n > max) return { wholeNumber: `${label} must be at most ${max}.` };
    return null;
  };
}
