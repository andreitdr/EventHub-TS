import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { type AbstractControl, FormBuilder, ReactiveFormsModule, type ValidatorFn, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiError, applyServerErrors } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { ApiErrorBody, DatabaseReport, DiscoveredServer, SetupStatus, SslMode } from '../../core/models';
import { SetupState } from '../../core/setup-state';
import { ThemeService } from '../../core/theme.service';
import { ToastService } from '../../core/toast.service';
import { AuthShell } from '../../shared/auth-shell';
import { FieldErrors } from '../../shared/field-errors';
import { passwordPolicy, sameAs, usernameValidator, USERNAME_HINT } from '../../shared/validators';

type Step = 0 | 1 | 2;
type DbMode = 'create' | 'existing';
type Busy = 'token' | 'scan' | 'test' | 'provision' | 'switching' | 'accounts' | null;

/** Mirrors the API: names the setup page creates are plain lower-case identifiers. */
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A random password for EventHub's database role. Nobody types it: it goes to the config file. */
export function generatePassword(length = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length]).join('');
}

/** Builds a libpq-style connection string, with the password masked unless `reveal`. */
export function connectionString(v: { host: string; port: number | string; database: string; username: string; password: string; ssl: SslMode }, reveal = false): string {
  const host = v.host.includes(':') && !v.host.startsWith('[') ? `[${v.host}]` : v.host || 'host';
  const password = v.password ? (reveal ? encodeURIComponent(v.password) : '••••••••') : '';
  const user = encodeURIComponent(v.username || 'user') + (password ? `:${password}` : '');
  const query = v.ssl === 'disable' ? '' : `?sslmode=${v.ssl}`;
  return `postgresql://${user}@${host}:${v.port || 5432}/${encodeURIComponent(v.database || 'database')}${query}`;
}

/** A rule that only applies while the page creates the role and database. */
function whenCreating(rule: ValidatorFn): ValidatorFn {
  return (c: AbstractControl) => (c.parent?.get('mode')?.value === 'create' ? rule(c) : null);
}

const identifier: ValidatorFn = (c) =>
  !c.value || IDENTIFIER.test(c.value.trim()) ? null : { identifier: 'Use lower-case letters, digits and underscores, not starting with a digit.' };
const strongDbPassword: ValidatorFn = (c) => (!c.value || c.value.length >= 12 ? null : { short: 'Use at least 12 characters.' });

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * First run, as a wizard: the one-time setup token, then the database (pick a detected PostgreSQL server or enter
 * one; create EventHub's own role and database, or use existing ones), then the administrator and, optionally, a
 * separate organizer.
 */
@Component({
  selector: 'app-setup-page',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    FieldErrors,
    AuthShell,
  ],
  templateUrl: './setup-page.html',
  styleUrl: './setup-page.scss',
})
export class SetupPage {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  protected readonly setup = inject(SetupState);
  protected readonly hint = USERNAME_HINT;

  protected readonly steps = [{ title: 'Setup token' }, { title: 'Database' }, { title: 'Administrator' }];
  protected readonly step = signal<Step>(0);
  protected readonly busy = signal<Busy>(null);
  protected readonly formError = signal<string[]>([]);
  private token = '';

  // --- step 1: token ---
  protected readonly tokenForm = this.fb.group({ token: ['', Validators.required] });

  // --- step 2: database ---
  protected readonly servers = signal<DiscoveredServer[]>([]);
  protected readonly scanned = signal(false);
  /** `host:port` of the chosen server, or 'new' for a connection entered by hand. */
  protected readonly selected = signal<string>('new');
  protected readonly report = signal<DatabaseReport | null>(null);
  protected readonly revealPassword = signal(false);
  protected readonly showScan = signal(false);

  protected readonly scanForm = this.fb.group({
    host: ['', Validators.required],
    ports: ['5432-5440', Validators.required],
  });

  protected readonly dbForm = this.fb.group({
    host: ['', Validators.required],
    port: [5432, [Validators.required, Validators.min(1), Validators.max(65535)]],
    ssl: ['disable' as SslMode],
    mode: ['create' as DbMode],
    superuser: this.fb.group({
      username: ['postgres', Validators.required],
      password: ['', Validators.required],
    }),
    database: ['eventhub', [Validators.required, whenCreating(identifier)]],
    username: ['eventhub', [Validators.required, whenCreating(identifier)]],
    password: [generatePassword(), [Validators.required, whenCreating(strongDbPassword)]],
  });

  private readonly dbValue = toSignal(this.dbForm.valueChanges, { initialValue: this.dbForm.value });
  protected readonly mode = computed(() => this.dbValue().mode ?? 'create');

  /** The bundled server is chosen and left as found: the backend has its credentials. */
  protected readonly useBundled = computed(() => {
    const v = this.dbValue();
    const server = this.servers().find((s) => this.key(s) === this.selected());
    return !!server?.bundled && v.mode === 'create' && v.host === server.host && Number(v.port) === server.port;
  });

  protected readonly connection = computed(() => {
    const v = { ...this.dbForm.getRawValue(), ...this.dbValue() };
    return connectionString({ host: v.host.trim(), port: v.port, database: v.database.trim(), username: v.username.trim(), password: v.password, ssl: v.ssl }, this.revealPassword());
  });

  // --- step 3: accounts ---
  protected readonly accountsForm = this.fb.group({
    admin: this.account(),
    withOrganizer: [false],
    organizer: this.account(),
  });
  protected readonly withOrganizer = toSignal(this.accountsForm.controls.withOrganizer.valueChanges, { initialValue: false });

  constructor() {
    this.accountsForm.controls.organizer.disable();
    this.accountsForm.controls.withOrganizer.valueChanges.pipe(takeUntilDestroyed()).subscribe((on) => {
      const organizer = this.accountsForm.controls.organizer;
      if (on) organizer.enable();
      else organizer.disable();
    });

    this.dbForm.controls.mode.valueChanges.pipe(takeUntilDestroyed()).subscribe((mode) => {
      // A generated password only makes sense for a role EventHub creates; an existing role has its own.
      this.dbForm.controls.password.setValue(mode === 'create' ? generatePassword() : '');
      this.revealPassword.set(mode === 'existing');
      for (const c of [this.dbForm.controls.database, this.dbForm.controls.username, this.dbForm.controls.password]) c.updateValueAndValidity();
    });
    // Any change makes an earlier test result stale; the superuser fields are only needed without built-in credentials.
    this.dbForm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.report.set(null);
      this.syncSuperuser();
    });
  }

  protected key(s: { host: string; port: number }): string {
    return `${s.host}:${s.port}`;
  }

  private account() {
    return this.fb.group({
      username: ['', [Validators.required, usernameValidator]],
      password: ['', [Validators.required, passwordPolicy('username')]],
      confirm: ['', [Validators.required, sameAs('password')]],
    });
  }

  private get headers(): HttpHeaders {
    return new HttpHeaders({ 'X-Setup-Token': this.token });
  }

  // --- step 1 ---------------------------------------------------------------------------------------------------

  protected async checkToken() {
    this.formError.set([]);
    this.tokenForm.markAllAsTouched();
    if (this.tokenForm.invalid) return;
    this.busy.set('token');
    const token = this.tokenForm.controls.token.value.trim();
    try {
      await firstValueFrom(this.http.post('/api/setup/token', { token }));
      this.token = token;
      if (this.setup.status()?.stage === 'database') {
        this.step.set(1);
        void this.scan();
      } else {
        this.step.set(2);
      }
    } catch (e) {
      await this.handleError(e, this.tokenForm);
    } finally {
      this.busy.set(null);
    }
  }

  // --- step 2 ---------------------------------------------------------------------------------------------------

  protected async scan() {
    this.busy.set('scan');
    try {
      const res = await firstValueFrom(this.http.post<{ servers: DiscoveredServer[] }>('/api/setup/database/discover', {}, { headers: this.headers }));
      this.servers.set(res.servers);
      if (this.selected() === 'new' && !this.dbForm.controls.host.value) {
        const preferred = res.servers.find((s) => s.bundled) ?? res.servers[0];
        if (preferred) this.pick(preferred);
      }
    } catch (e) {
      await this.handleError(e);
    } finally {
      this.scanned.set(true);
      this.busy.set(null);
    }
  }

  protected async scanHost() {
    this.scanForm.markAllAsTouched();
    if (this.scanForm.invalid) return;
    this.busy.set('scan');
    try {
      const v = this.scanForm.getRawValue();
      const res = await firstValueFrom(
        this.http.post<{ servers: DiscoveredServer[] }>('/api/setup/database/discover', { host: v.host.trim(), ports: v.ports.trim() }, { headers: this.headers }),
      );
      const known = new Set(this.servers().map((s) => this.key(s)));
      const added = res.servers.filter((s) => !known.has(this.key(s))).map((s) => ({ ...s, label: s.label === s.host ? 'Custom' : s.label }));
      this.servers.update((list) => [...list, ...added]);
      if (res.servers.length) {
        this.pick(res.servers[0]);
        this.showScan.set(false);
        this.toast.success(`Found ${res.servers.length} PostgreSQL server(s) on ${v.host.trim()}.`);
      } else {
        this.scanForm.controls.ports.setErrors({ server: `No PostgreSQL server answered on ${v.host.trim()} at these ports.` });
      }
    } catch (e) {
      await this.handleError(e, this.scanForm);
    } finally {
      this.busy.set(null);
    }
  }

  protected pick(server: DiscoveredServer | 'new') {
    if (server === 'new') {
      this.selected.set('new');
      this.dbForm.patchValue({ host: '', port: 5432, ssl: 'disable' });
      return;
    }
    this.selected.set(this.key(server));
    this.dbForm.patchValue({ host: server.host, port: server.port, ssl: server.ssl && !server.bundled ? 'require' : 'disable' });
  }

  protected regeneratePassword() {
    this.dbForm.controls.password.setValue(generatePassword());
  }

  private syncSuperuser() {
    const group = this.dbForm.controls.superuser;
    const needed = this.mode() === 'create' && !this.useBundled();
    if (needed && group.disabled) group.enable({ emitEvent: false });
    if (!needed && group.enabled) group.disable({ emitEvent: false });
  }

  private dbPayload() {
    const v = this.dbForm.getRawValue();
    const body: Record<string, unknown> = {
      host: v.host.trim(),
      port: Number(v.port),
      ssl: v.ssl,
      mode: v.mode,
      database: v.database.trim(),
      username: v.username.trim(),
      password: v.password,
    };
    if (v.mode === 'create') {
      if (this.useBundled()) body['useBundledCredentials'] = true;
      else body['superuser'] = { username: v.superuser.username.trim(), password: v.superuser.password };
    }
    return body;
  }

  private dbFormValid(): boolean {
    this.formError.set([]);
    this.syncSuperuser();
    this.dbForm.markAllAsTouched();
    return this.dbForm.valid;
  }

  protected async test() {
    if (!this.dbFormValid()) return;
    this.busy.set('test');
    try {
      const report = await firstValueFrom(this.http.post<DatabaseReport>('/api/setup/database/test', this.dbPayload(), { headers: this.headers }));
      this.report.set(report);
      for (const p of report.problems) {
        const control = p.field ? this.dbForm.get(p.field) : null;
        control?.setErrors({ ...(control.errors ?? {}), server: p.message });
      }
    } catch (e) {
      await this.handleError(e, this.dbForm);
    } finally {
      this.busy.set(null);
    }
  }

  protected async provision() {
    if (!this.dbFormValid()) return;
    this.busy.set('provision');
    try {
      await firstValueFrom(this.http.post<{ stage: string }>('/api/setup/database', this.dbPayload(), { headers: this.headers }));
    } catch (e) {
      this.busy.set(null);
      await this.handleError(e, this.dbForm);
      return;
    }

    // The backend now restarts with the new database; wait until it answers again.
    this.busy.set('switching');
    try {
      const status = await this.waitForApp();
      await Promise.all([this.auth.refresh().catch(() => undefined), this.theme.load().catch(() => undefined)]);
      if (status.stage === 'done') {
        this.toast.success('EventHub is connected to its database and was already set up. Sign in.');
        await this.router.navigate(['/login']);
      } else {
        this.step.set(2);
      }
    } catch (e) {
      this.formError.set([(e as Error).message]);
    } finally {
      this.busy.set(null);
    }
  }

  private async waitForApp(): Promise<SetupStatus> {
    for (let i = 0; i < 90; i++) {
      await delay(1000);
      try {
        const status = await this.setup.load();
        if (status.stage !== 'database') return status;
      } catch {
        // Restarting: the API is briefly unreachable.
      }
    }
    throw new Error('The database was configured, but EventHub did not start with it. Check the backend logs, then reload this page.');
  }

  // --- step 3 ---------------------------------------------------------------------------------------------------

  protected async createAccounts() {
    this.formError.set([]);
    this.accountsForm.markAllAsTouched();
    for (const g of [this.accountsForm.controls.admin, this.accountsForm.controls.organizer]) g.controls.confirm.updateValueAndValidity();
    if (this.accountsForm.invalid) return;
    this.busy.set('accounts');
    const v = this.accountsForm.getRawValue();
    const body: Record<string, unknown> = {
      token: this.token,
      admin: { username: v.admin.username.trim(), password: v.admin.password },
    };
    if (v.withOrganizer) body['organizer'] = { username: v.organizer.username.trim(), password: v.organizer.password };
    try {
      await firstValueFrom(this.http.post('/api/setup', body));
      this.setup.required.set(false);
      this.toast.success('EventHub is ready. Sign in with the admin account.');
      await this.router.navigate(['/login']);
    } catch (e) {
      await this.handleError(e, this.accountsForm);
    } finally {
      this.busy.set(null);
    }
  }

  // --- errors ---------------------------------------------------------------------------------------------------

  /** Field errors go next to their fields; a wrong token sends the user back to step 1; 410 means setup is done. */
  private async handleError(e: unknown, form?: Parameters<typeof applyServerErrors>[0]) {
    const err: ApiErrorBody = apiError(e);
    if (err.statusCode === 410) {
      this.setup.required.set(false);
      await this.router.navigate(['/login']);
      return;
    }
    if (err.statusCode === 403 && err.details.some((d) => d.field === 'token')) {
      // On a later step the token stopped working (e.g. it was changed): ask for it again.
      if (this.step() !== 0) this.formError.set([err.message]);
      this.step.set(0);
      this.tokenForm.controls.token.setErrors({ server: 'The setup token is not correct.' });
      this.tokenForm.controls.token.markAsTouched();
      return;
    }
    const rest = form ? applyServerErrors(form, err) : err.details.map((d) => d.message);
    this.formError.set(rest.length ? rest : err.details.length ? [] : [err.message]);
  }
}
