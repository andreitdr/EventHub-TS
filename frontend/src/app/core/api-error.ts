import { HttpErrorResponse } from '@angular/common/http';
import type { AbstractControl, FormGroup } from '@angular/forms';
import type { ApiErrorBody } from './models';

/** Normalises any HTTP failure into the API's error shape, with a readable message. */
export function apiError(err: unknown): ApiErrorBody {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiErrorBody> | null;
    if (body && typeof body === 'object' && typeof body.message === 'string') {
      return {
        statusCode: err.status,
        error: body.error ?? err.statusText,
        message: body.message,
        details: Array.isArray(body.details) ? body.details : [],
        code: body.code,
      };
    }
    if (err.status === 0) {
      return { statusCode: 0, error: 'Network', message: 'Cannot reach the server. Check your connection and try again.', details: [] };
    }
    return { statusCode: err.status, error: err.statusText, message: `The server answered ${err.status}. Please try again.`, details: [] };
  }
  return { statusCode: 0, error: 'Error', message: 'Something went wrong. Please try again.', details: [] };
}

/**
 * Puts server-side field errors on the matching form controls (as `{ server: message }`), so they show next to
 * the field like client-side ones. Dotted paths such as `admin.username` reach nested groups.
 * Returns the messages that matched no control, to show above the form.
 */
export function applyServerErrors(form: FormGroup, error: ApiErrorBody, aliases: Record<string, string> = {}): string[] {
  const unmatched: string[] = [];
  for (const d of error.details) {
    const path = aliases[d.field] ?? d.field;
    const control: AbstractControl | null = form.get(path);
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: d.message });
      control.markAsTouched();
    } else {
      unmatched.push(d.message);
    }
  }
  return unmatched;
}
