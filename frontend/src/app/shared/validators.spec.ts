import { FormControl, FormGroup } from '@angular/forms';
import { errorMessage } from './field-errors';
import { dateRange, futureDate, passwordPolicy, passwordPolicyFor, sameAs, toLocalInput, usernameValidator, wholeNumber } from './validators';

describe('form validators', () => {
  it('checks usernames like the API', () => {
    expect(usernameValidator(new FormControl('ana.maria-1'))).toBeNull();
    expect(usernameValidator(new FormControl('ab'))).toHaveProperty('username');
    expect(usernameValidator(new FormControl('_starts'))).toHaveProperty('username');
    expect(usernameValidator(new FormControl('has space'))).toHaveProperty('username');
  });

  it('applies the password policy, including the username from a sibling', () => {
    const form = new FormGroup({ username: new FormControl('alice'), password: new FormControl('', passwordPolicy('username')) });
    const pw = form.controls.password;
    pw.setValue('short');
    expect(pw.errors?.['password']).toMatch(/at least 10/);
    pw.setValue('my-alice-password');
    expect(pw.errors?.['password']).toMatch(/username/);
    pw.setValue('aaaaaaaaaaaa');
    expect(pw.errors?.['password']).toMatch(/repeated/);
    pw.setValue('Blue-ocean-0001');
    expect(pw.errors).toBeNull();
    expect(passwordPolicyFor(() => 'bob')(new FormControl('bob-is-great-1'))).toHaveProperty('password');
  });

  it('matches the repeated password', () => {
    const form = new FormGroup({ password: new FormControl('abc'), confirm: new FormControl('abd', sameAs('password')) });
    form.controls.confirm.updateValueAndValidity(); // first run happens before the control has a parent
    expect(form.controls.confirm.errors).toEqual({ sameAs: 'The passwords do not match.' });
    form.controls.confirm.setValue('abc');
    expect(form.controls.confirm.errors).toBeNull();
  });

  it('requires a future start and an end after the start', () => {
    expect(futureDate(new FormControl(toLocalInput(new Date(Date.now() - 60_000))))).toHaveProperty('future');
    expect(futureDate(new FormControl(toLocalInput(new Date(Date.now() + 3_600_000))))).toBeNull();

    const form = new FormGroup(
      { startsAt: new FormControl('2030-01-01T18:00'), endsAt: new FormControl('2030-01-01T17:00') },
      { validators: dateRange('startsAt', 'endsAt') },
    );
    expect(form.controls.endsAt.errors?.['range']).toBe('The end must be after the start.');
    form.controls.endsAt.setValue('2030-03-01T17:00');
    expect(form.controls.endsAt.errors?.['range']).toMatch(/at most 30 days/);
    form.controls.endsAt.setValue('2030-01-01T20:00');
    expect(form.controls.endsAt.errors).toBeNull();
  });

  it('accepts whole numbers in range only', () => {
    const v = wholeNumber(1, 50, 'Capacity');
    expect(v(new FormControl(10))).toBeNull();
    expect(v(new FormControl(2.5))).toEqual({ wholeNumber: 'Capacity must be a whole number.' });
    expect(v(new FormControl(0))).toEqual({ wholeNumber: 'Capacity must be at least 1.' });
    expect(v(new FormControl(51))).toEqual({ wholeNumber: 'Capacity must be at most 50.' });
  });

  it('turns errors into one readable message, server errors first', () => {
    expect(errorMessage({ required: true }, 'Title')).toBe('Title is required.');
    expect(errorMessage({ minlength: { requiredLength: 3 } }, 'Title')).toBe('Title must be at least 3 characters.');
    expect(errorMessage({ required: true, server: 'Taken.' })).toBe('Taken.');
    expect(errorMessage({ custom: 'Custom message.' })).toBe('Custom message.');
    expect(errorMessage(null)).toBeNull();
  });
});
