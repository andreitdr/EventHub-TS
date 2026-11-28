import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { startAuthentication } from '@simplewebauthn/browser';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { User } from '../../core/models';
import { NotificationsService } from '../../core/notifications.service';
import { ToastService } from '../../core/toast.service';
import { AuthShell } from '../../shared/auth-shell';
import { FieldErrors } from '../../shared/field-errors';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatDividerModule, MatProgressBarModule, FieldErrors, AuthShell],
  templateUrl: './login-page.html',
  styles: `.code-input { letter-spacing: 0.3em; font-variant-numeric: tabular-nums; }`,
})
export class LoginPage {
  readonly returnUrl = input<string>();
  readonly step = input<string>();
  readonly expired = input<string>();

  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationsService);
  private readonly toast = inject(ToastService);

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly needsCode = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly passkeysSupported = typeof window !== 'undefined' && 'PublicKeyCredential' in window;

  protected readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.maxLength(30)]],
    password: ['', Validators.required],
  });
  protected readonly codeForm = this.fb.group({ code: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(20)]] });

  ngOnInit() {
    if (this.step() === 'code' && this.auth.mfaPending()) this.needsCode.set(true);
  }

  protected async submit() {
    this.formError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    try {
      const { username, password } = this.form.getRawValue();
      const res = await this.auth.login(username.trim(), password);
      if (res.mfaRequired) this.needsCode.set(true);
      else await this.finish(res.user as User);
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.form, err).length || !err.details.length) this.formError.set(err.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async submitCode() {
    this.formError.set(null);
    this.codeForm.markAllAsTouched();
    if (this.codeForm.invalid) return;
    this.busy.set(true);
    try {
      const res = await this.auth.verifyMfa(this.codeForm.getRawValue().code.trim());
      if (res.usedRecoveryCode) {
        this.toast.info(`You used a recovery code. ${res.recoveryCodesLeft} left — create new ones on your account page if you are running low.`);
      }
      await this.finish(res.user);
    } catch (e) {
      const err = apiError(e);
      // A wrong code comes with a field detail; a 401 without one means the pending sign-in expired.
      if (err.statusCode === 401 && !err.details.length) {
        // The 5-minute window for the second step ran out.
        this.needsCode.set(false);
        this.formError.set('That took too long. Please sign in again.');
        return;
      }
      applyServerErrors(this.codeForm, err);
      if (!err.details.length) this.formError.set(err.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async cancelCode() {
    await this.auth.cancelMfa().catch(() => undefined);
    this.needsCode.set(false);
    this.codeForm.reset();
  }

  protected async passkey() {
    this.formError.set(null);
    this.busy.set(true);
    try {
      const { challengeId, options } = await firstValueFrom(
        this.http.post<{ challengeId: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/api/auth/passkeys/login/options', {}),
      );
      const response = await startAuthentication({ optionsJSON: options });
      const res = await firstValueFrom(this.http.post<{ user: User }>('/api/auth/passkeys/login', { challengeId, response }));
      this.auth.setUser(res.user);
      await this.finish(res.user);
    } catch (e) {
      if (e instanceof HttpErrorResponse) this.formError.set(apiError(e).message);
      else if (e instanceof Error && (e.name === 'NotAllowedError' || e.name === 'AbortError')) this.formError.set('Passkey sign-in was cancelled.');
      else this.formError.set(e instanceof Error ? e.message : 'Passkey sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }

  private async finish(user: User) {
    void this.notifications.start().catch(() => undefined);
    if (user.mustChangePassword) {
      await this.router.navigate(['/change-password']);
      return;
    }
    const target = this.returnUrl();
    // Only follow app-internal paths, never an absolute URL from the query string.
    const safe = target && target.startsWith('/') && !target.startsWith('//') ? target : '/events';
    await this.router.navigateByUrl(safe);
  }
}
