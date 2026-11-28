import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import { SetupState } from '../../core/setup-state';
import { ToastService } from '../../core/toast.service';
import { AuthShell } from '../../shared/auth-shell';
import { FieldErrors } from '../../shared/field-errors';
import { passwordPolicy, sameAs, usernameValidator, USERNAME_HINT } from '../../shared/validators';

/** First run: confirms the database is reachable and creates the admin and the first organizer. */
@Component({
  selector: 'app-setup-page',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressBarModule, FieldErrors, AuthShell],
  templateUrl: './setup-page.html',
  styles: `
    .status { display: flex; gap: 12px; align-items: center; margin: 0 0 24px; }
    .status mat-icon { color: #2e7d32; }
    fieldset { border: 1px solid var(--mat-sys-outline-variant); border-radius: var(--mat-sys-corner-large); padding: 12px 16px 4px; margin: 0 0 16px; background: var(--mat-sys-surface-container-low); }
    legend { padding: 0 8px; font: var(--mat-sys-title-medium); }
    .hint { margin: 0 0 12px; }
  `,
})
export class SetupPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly setup = inject(SetupState);
  protected readonly hint = USERNAME_HINT;

  protected readonly busy = signal(false);
  protected readonly formError = signal<string[]>([]);

  protected readonly form = this.fb.group({
    token: ['', Validators.required],
    admin: this.account(),
    organizer: this.account(),
  });

  private account() {
    return this.fb.group({
      username: ['', [Validators.required, usernameValidator]],
      password: ['', [Validators.required, passwordPolicy('username')]],
      confirm: ['', [Validators.required, sameAs('password')]],
    });
  }

  protected async submit() {
    this.formError.set([]);
    this.form.markAllAsTouched();
    for (const g of [this.form.controls.admin, this.form.controls.organizer]) g.controls.confirm.updateValueAndValidity();
    if (this.form.invalid) return;
    this.busy.set(true);
    const v = this.form.getRawValue();
    try {
      await firstValueFrom(
        this.http.post('/api/setup', {
          token: v.token.trim(),
          admin: { username: v.admin.username.trim(), password: v.admin.password },
          organizer: { username: v.organizer.username.trim(), password: v.organizer.password },
        }),
      );
      this.setup.required.set(false);
      this.toast.success('EventHub is ready. Sign in with the admin account.');
      await this.router.navigate(['/login']);
    } catch (e) {
      const err = apiError(e);
      if (err.statusCode === 410) {
        this.setup.required.set(false);
        await this.router.navigate(['/login']);
        return;
      }
      const rest = applyServerErrors(this.form, err);
      this.formError.set(rest.length ? rest : err.details.length ? [] : [err.message]);
    } finally {
      this.busy.set(false);
    }
  }
}
