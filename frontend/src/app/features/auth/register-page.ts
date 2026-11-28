import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ShowOnDirtyErrorStateMatcher } from '@angular/material/core';
import { Router, RouterLink } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { NotificationsService } from '../../core/notifications.service';
import { AuthShell } from '../../shared/auth-shell';
import { FieldErrors } from '../../shared/field-errors';
import { passwordPolicy, sameAs, usernameAvailable, usernameValidator, USERNAME_HINT } from '../../shared/validators';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatButtonModule, MatButtonToggleModule, MatIconModule, MatProgressBarModule, MatProgressSpinnerModule, FieldErrors, AuthShell],
  templateUrl: './register-page.html',
  styles: `
    .type { width: 100%; margin: 4px 0 6px; }
    .type mat-button-toggle { flex: 1; }
    .type-label { font: var(--mat-sys-label-large); color: var(--mat-sys-on-surface-variant); }
    .type-hint { margin: 0 0 18px; }
  `,
})
export class RegisterPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationsService);
  protected readonly hint = USERNAME_HINT;
  /** "Already taken" should show while typing, not only after leaving the field. */
  protected readonly whileTyping = new ShowOnDirtyErrorStateMatcher();

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly pending = signal(false);

  protected readonly form = this.fb.group({
    accountType: this.fb.control<'PARTICIPANT' | 'ORGANIZER'>('PARTICIPANT'),
    username: this.fb.control('', {
      validators: [Validators.required, usernameValidator],
      asyncValidators: [usernameAvailable(inject(HttpClient))],
    }),
    password: ['', [Validators.required, passwordPolicy('username')]],
    confirm: ['', [Validators.required, sameAs('password')]],
  });

  constructor() {
    // The password rule depends on the username, and "repeat" on the password.
    this.form.controls.username.valueChanges.subscribe(() => this.form.controls.password.updateValueAndValidity({ emitEvent: false }));
    this.form.controls.password.valueChanges.subscribe(() => this.form.controls.confirm.updateValueAndValidity({ emitEvent: false }));
  }

  protected async submit() {
    this.formError.set(null);
    this.form.markAllAsTouched();
    // The username check may still be running: wait for it instead of ignoring the click.
    if (this.form.pending) {
      await firstValueFrom(this.form.statusChanges.pipe(filter((s) => s !== 'PENDING')));
    }
    if (this.form.invalid) return;
    this.busy.set(true);
    const v = this.form.getRawValue();
    try {
      const res = await this.auth.register(v.username.trim(), v.password, v.accountType);
      if (res.pendingApproval) {
        this.pending.set(true);
      } else {
        void this.notifications.start().catch(() => undefined);
        await this.router.navigate(['/events']);
      }
    } catch (e) {
      const err = apiError(e);
      const rest = applyServerErrors(this.form, err);
      if (rest.length || !err.details.length) this.formError.set(rest[0] ?? err.message);
    } finally {
      this.busy.set(false);
    }
  }
}
