import { Clipboard } from '@angular/cdk/clipboard';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { startRegistration } from '@simplewebauthn/browser';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { Passkey } from '../../core/models';
import { NotificationsService } from '../../core/notifications.service';
import { ThemeService } from '../../core/theme.service';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { FieldErrors } from '../../shared/field-errors';
import { formatDate, formatDateTime } from '../../shared/format';

interface TotpSetup {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}

/** Everything about my own account: theme, password, 2FA, passkeys, calendar feed, and my data. */
@Component({
  selector: 'app-account-page',
  imports: [ReactiveFormsModule, FormsModule, RouterLink, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, FieldErrors],
  templateUrl: './account-page.html',
  styles: `
    .sections { display: grid; gap: 16px; max-width: 860px; }
    section h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font: var(--mat-sys-title-large); }
    section h2 mat-icon { color: var(--mat-sys-primary); }
    .qr { display: flex; gap: 20px; flex-wrap: wrap; align-items: center; margin: 12px 0; }
    .qr img { width: 180px; height: 180px; background: #fff; border-radius: 12px; padding: 8px; }
    .codes { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin: 12px 0; padding: 16px; border-radius: var(--mat-sys-corner-medium); background: var(--mat-sys-surface-container-high); font-family: ui-monospace, monospace; }
    .secret { font-family: ui-monospace, monospace; word-break: break-all; }
    .danger-zone { border-color: var(--mat-sys-error); }
    ul.plain { list-style: none; padding: 0; margin: 8px 0; }
    ul.plain li { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--mat-sys-outline-variant); }
    ul.plain li .grow { flex: 1; }
    .feed { font-family: ui-monospace, monospace; word-break: break-all; padding: 8px 12px; background: var(--mat-sys-surface-container-high); border-radius: 8px; }
  `,
})
export class AccountPage {
  private readonly http = inject(HttpClient);
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly clipboard = inject(Clipboard);
  private readonly notifications = inject(NotificationsService);
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly fmtDate = formatDate;
  protected readonly fmt = formatDateTime;

  // 2FA
  protected readonly recoveryLeft = signal<number | null>(null);
  protected readonly totpSetup = signal<TotpSetup | null>(null);
  protected readonly recoveryCodes = signal<string[] | null>(null);
  protected readonly confirmForm = this.fb.group({ code: ['', [Validators.required, Validators.pattern(/^\s*\d{6}\s*$/)]] });
  protected readonly disableForm = this.fb.group({ password: ['', Validators.required] });
  protected readonly regenForm = this.fb.group({ code: ['', [Validators.required, Validators.pattern(/^\s*\d{6}\s*$/)]] });
  protected readonly showDisable = signal(false);
  protected readonly showRegen = signal(false);

  // passkeys
  protected readonly passkeys = signal<Passkey[]>([]);
  protected readonly passkeysSupported = typeof window !== 'undefined' && 'PublicKeyCredential' in window;
  protected passkeyName = '';

  // calendar
  protected readonly feedEnabled = signal(false);
  protected readonly feedUrl = signal<string | null>(null);

  // delete
  protected readonly deleteForm = this.fb.group({ password: ['', Validators.required], code: [''] });
  protected readonly showDelete = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  ngOnInit() {
    void this.loadSecurity();
  }

  private async loadSecurity() {
    try {
      const [mfa, passkeys, feed] = await Promise.all([
        firstValueFrom(this.http.get<{ totpEnabled: boolean; recoveryCodesLeft: number }>('/api/auth/mfa/status')),
        firstValueFrom(this.http.get<Passkey[]>('/api/auth/passkeys')),
        firstValueFrom(this.http.get<{ enabled: boolean }>('/api/me/calendar-feed')),
      ]);
      this.recoveryLeft.set(mfa.recoveryCodesLeft);
      this.passkeys.set(passkeys);
      this.feedEnabled.set(feed.enabled);
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected roleLabel() {
    const r = this.auth.user()?.role;
    return r === 'ADMIN' ? 'Admin' : r === 'ORGANIZER' ? 'Organizer' : 'Participant';
  }

  protected async chooseTheme(id: string | null) {
    try {
      await this.theme.choose(id);
      await this.auth.refresh();
      this.toast.success('Theme saved for your account.');
    } catch (e) {
      this.toast.error(e);
    }
  }

  // --- 2FA ---

  protected async beginTotp() {
    try {
      this.totpSetup.set(await firstValueFrom(this.http.post<TotpSetup>('/api/auth/mfa/totp/setup', {})));
      this.confirmForm.reset();
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async confirmTotp() {
    this.confirmForm.markAllAsTouched();
    if (this.confirmForm.invalid) return;
    try {
      const res = await firstValueFrom(this.http.post<{ recoveryCodes: string[] }>('/api/auth/mfa/totp/confirm', { code: this.confirmForm.getRawValue().code.trim() }));
      this.totpSetup.set(null);
      this.recoveryCodes.set(res.recoveryCodes);
      await this.auth.refresh();
      await this.loadSecurity();
      this.toast.success('Two-step verification is on.');
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.confirmForm, err).length || !err.details.length) this.toast.error(err.message);
    }
  }

  protected async disableTotp() {
    this.disableForm.markAllAsTouched();
    if (this.disableForm.invalid) return;
    try {
      await firstValueFrom(this.http.request('DELETE', '/api/auth/mfa/totp', { body: this.disableForm.getRawValue() }));
      this.showDisable.set(false);
      this.disableForm.reset();
      this.recoveryCodes.set(null);
      await this.auth.refresh();
      await this.loadSecurity();
      this.toast.success('Two-step verification is off.');
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.disableForm, err).length || !err.details.length) this.toast.error(err.message);
    }
  }

  protected async regenerate() {
    this.regenForm.markAllAsTouched();
    if (this.regenForm.invalid) return;
    try {
      const res = await firstValueFrom(this.http.post<{ recoveryCodes: string[] }>('/api/auth/mfa/recovery-codes', { code: this.regenForm.getRawValue().code.trim() }));
      this.recoveryCodes.set(res.recoveryCodes);
      this.showRegen.set(false);
      this.regenForm.reset();
      await this.loadSecurity();
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.regenForm, err).length || !err.details.length) this.toast.error(err.message);
    }
  }

  protected copyCodes() {
    if (this.clipboard.copy((this.recoveryCodes() ?? []).join('\n'))) this.toast.success('Recovery codes copied.');
  }

  // --- passkeys ---

  protected async addPasskey() {
    const name = this.passkeyName.trim() || 'My passkey';
    try {
      const { challengeId, options } = await firstValueFrom(
        this.http.post<{ challengeId: string; options: Parameters<typeof startRegistration>[0]['optionsJSON'] }>('/api/auth/passkeys/register/options', {}),
      );
      const response = await startRegistration({ optionsJSON: options });
      await firstValueFrom(this.http.post('/api/auth/passkeys/register', { challengeId, name, response }));
      this.passkeyName = '';
      await this.loadSecurity();
      this.toast.success('Passkey added. You can now sign in with it.');
    } catch (e) {
      if (e instanceof HttpErrorResponse) this.toast.error(e);
      else if (e instanceof Error && e.name === 'InvalidStateError') this.toast.error('This device already has a passkey for your account.');
      else if (e instanceof Error && e.name === 'NotAllowedError') this.toast.error('Adding the passkey was cancelled.');
      else this.toast.error(e instanceof Error ? e.message : 'The passkey could not be added.');
    }
  }

  protected async renamePasskey(p: Passkey, name: string) {
    if (!name.trim() || name.trim() === p.name) return;
    try {
      await firstValueFrom(this.http.patch(`/api/auth/passkeys/${p.id}`, { name: name.trim() }));
      await this.loadSecurity();
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async removePasskey(p: Passkey) {
    const ok = await confirmAction(this.dialog, { title: `Remove "${p.name}"?`, message: 'You will not be able to sign in with this passkey any more.', confirm: 'Remove', danger: true });
    if (!ok) return;
    try {
      await firstValueFrom(this.http.delete(`/api/auth/passkeys/${p.id}`));
      await this.loadSecurity();
    } catch (e) {
      this.toast.error(e);
    }
  }

  // --- calendar ---

  protected async createFeed() {
    if (this.feedEnabled()) {
      const ok = await confirmAction(this.dialog, { title: 'Create a new calendar link?', message: 'The old link stops working. Calendar apps using it must be updated.', confirm: 'Create new link' });
      if (!ok) return;
    }
    try {
      const res = await firstValueFrom(this.http.post<{ url: string }>('/api/me/calendar-feed', {}));
      this.feedUrl.set(res.url);
      this.feedEnabled.set(true);
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async revokeFeed() {
    try {
      await firstValueFrom(this.http.delete('/api/me/calendar-feed'));
      this.feedUrl.set(null);
      this.feedEnabled.set(false);
      this.toast.success('The calendar link no longer works.');
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected copyFeed() {
    if (this.clipboard.copy(this.feedUrl() ?? '')) this.toast.success('Link copied.');
  }

  // --- delete account ---

  protected async deleteAccount() {
    this.deleteError.set(null);
    this.deleteForm.markAllAsTouched();
    if (this.deleteForm.invalid) return;
    const v = this.deleteForm.getRawValue();
    try {
      await firstValueFrom(this.http.request('DELETE', '/api/me', { body: { password: v.password, ...(v.code.trim() ? { code: v.code.trim() } : {}) } }));
      this.notifications.stop();
      this.auth.clear();
      this.toast.success('Your account was deleted. Goodbye!');
      await this.router.navigate(['/login']);
    } catch (e) {
      const err = apiError(e);
      if (applyServerErrors(this.deleteForm, err).length || !err.details.length) this.deleteError.set(err.message);
    }
  }
}
