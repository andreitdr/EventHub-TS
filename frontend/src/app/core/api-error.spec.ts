import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, FormGroup } from '@angular/forms';
import { apiError, applyServerErrors } from './api-error';

describe('apiError / applyServerErrors', () => {
  it('reads the API error shape', () => {
    const err = new HttpErrorResponse({
      status: 409,
      error: { statusCode: 409, error: 'Conflict', message: 'Taken', details: [{ field: 'username', message: 'Taken' }], code: 'X' },
    });
    expect(apiError(err)).toEqual({ statusCode: 409, error: 'Conflict', message: 'Taken', details: [{ field: 'username', message: 'Taken' }], code: 'X' });
  });

  it('explains a network failure', () => {
    expect(apiError(new HttpErrorResponse({ status: 0 })).message).toMatch(/Cannot reach the server/);
  });

  it('puts field errors on nested controls and returns the rest', () => {
    const form = new FormGroup({ admin: new FormGroup({ username: new FormControl('a') }) });
    const rest = applyServerErrors(form, {
      statusCode: 400,
      error: 'Bad Request',
      message: 'x',
      details: [
        { field: 'admin.username', message: 'Already exists.' },
        { field: 'unknown', message: 'Other problem.' },
      ],
    });
    expect(form.get('admin.username')?.errors).toEqual({ server: 'Already exists.' });
    expect(form.get('admin.username')?.touched).toBe(true);
    expect(rest).toEqual(['Other problem.']);
  });
});
