import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router } from '@angular/router';
import { apiError, applyServerErrors } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { AuthShell } from '../../shared/auth-shell';
import { FieldErrors } from '../../shared/field-errors';
import { passwordPolicyFor, sameAs } from '../../shared/validators';

/** Used after an admin reset (forced) and from the account page (voluntary). */
@Component({
  selector: 'app-change-password-page',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressBarModule, FieldErrors, AuthShell],
  template: `
    <app-auth-shell heading="Choose a new password" subtitle="Changing it signs you out on your other devices.">
      @if (forced()) {
        <div class="form-ok" role="status"><mat-icon>key</mat-icon>
          <div>An administrator gave you a temporary password. Choose your own password to continue.</div>
        </div>
      }
      @if (formError()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ formError() }}</div></div> }
      <form class="auth-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <input type="text" autocomplete="username" [value]="auth.user()?.username ?? ''" hidden readonly />
        <mat-form-field>
          <mat-label>{{ forced() ? 'Temporary password' : 'Current password' }}</mat-label>
          <mat-icon matPrefix>key</mat-icon>
          <input matInput type="password" formControlName="currentPassword" autocomplete="current-password" required />
          <mat-error><app-field-errors [control]="form.controls.currentPassword" label="Current password" /></mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>New password</mat-label>
          <mat-icon matPrefix>lock</mat-icon>
          <input matInput type="password" formControlName="newPassword" autocomplete="new-password" required />
          <mat-hint>At least 10 characters, not containing your username.</mat-hint>
          <mat-error><app-field-errors [control]="form.controls.newPassword" label="New password" /></mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Repeat new password</mat-label>
          <mat-icon matPrefix>lock_reset</mat-icon>
          <input matInput type="password" formControlName="confirm" autocomplete="new-password" required />
          <mat-error><app-field-errors [control]="form.controls.confirm" label="Repeat password" /></mat-error>
        </mat-form-field>
        @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
        <button matButton="filled" class="primary-action" type="submit" [disabled]="busy()">Save new password</button>
        @if (!forced()) { <button matButton type="button" class="secondary-action" (click)="back()">Cancel</button> }
      </form>
    </app-auth-shell>
  `,
})
export class ChangePasswordPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly forced = computed(() => !!this.auth.user()?.mustChangePassword);
  private readonly forcedAtStart = this.forced();
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly form = this.fb.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, passwordPolicyFor(() => this.auth.user()?.username ?? '')]],
    confirm: ['', [Validators.required, sameAs('newPassword')]],
  });

  constructor() {
    if (!this.auth.authenticated()) void this.router.navigate(['/login']);
    this.form.controls.newPassword.valueChanges.subscribe(() => this.form.controls.confirm.updateValueAndValidity({ emitEvent: false }));
  }

  protected async submit() {
    this.formError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    try {
      const v = this.form.getRawValue();
      await this.auth.changePassword(v.currentPassword, v.newPassword);
      this.toast.success('Your password was changed. Other devices were signed out.');
      await this.router.navigate([this.forcedAtStart ? '/events' : '/account']);
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.form, err).length || !err.details.length) this.formError.set(err.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected back() {
    void this.router.navigate(['/account']);
  }
}
