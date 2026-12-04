import { Clipboard } from '@angular/cdk/clipboard';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { AdminUser, Page, Role, UserSummary } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { formatDateTime } from '../../shared/format';
import { EventsApi } from '../events/events-api';
import { AdminNav } from './admin-nav';

const ROLE_LABELS: Record<string, string> = { PARTICIPANT: 'Participant', ORGANIZER: 'Organizer', ADMIN: 'Admin' };
const STATUS_LABELS: Record<string, string> = { ACTIVE: 'Active', PENDING_APPROVAL: 'Waiting for approval', REJECTED: 'Rejected' };

@Component({
  selector: 'app-users-page',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatMenuModule, MatPaginatorModule, MatProgressBarModule, MatDialogModule, AdminNav],
  template: `
    <header class="page-head">
      <div class="grow">
        <h1 class="page-title">Administration</h1>
        <p class="muted">Change roles, recover accounts and hand work over when someone leaves.</p>
      </div>
    </header>
    <app-admin-nav>
      <div class="field-row toolbar">
        <mat-form-field subscriptSizing="dynamic" style="flex: 1; min-width: 220px">
          <mat-label>Search username</mat-label>
          <mat-icon matPrefix>search</mat-icon>
          <input matInput [ngModel]="q()" (ngModelChange)="search($event)" />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic">
          <mat-label>Role</mat-label>
          <mat-select [value]="role()" (selectionChange)="role.set($event.value); page.set(1)">
            <mat-option value="">All roles</mat-option>
            @for (r of roles(); track r) { <mat-option [value]="r">{{ roleLabel(r) }}</mat-option> }
          </mat-select>
        </mat-form-field>
      </div>
      @if (loading()) { <mat-progress-bar mode="indeterminate" aria-label="Loading" /> }
      @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }
      @if (result(); as r) {
        <div class="table-wrap card" style="padding: 0">
          <table class="data">
            <thead><tr><th scope="col">User</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Security</th><th scope="col" class="num">Events</th><th scope="col">Last seen</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>
              @for (u of r.items; track u.id) {
                <tr>
                  <td><strong>{{ u.username }}</strong>@if (u.id === auth.user()?.id) { <span class="chip primary" style="margin-left: 6px">You</span> }</td>
                  <td>
                    <mat-select [value]="u.role" (selectionChange)="changeRole(u, $event.value)" [disabled]="u.status !== 'ACTIVE'" [attr.aria-label]="'Role of ' + u.username" style="min-width: 130px">
                      @for (role of roles(); track role) { <mat-option [value]="role">{{ roleLabel(role) }}</mat-option> }
                    </mat-select>
                  </td>
                  <td><span class="chip" [class.warn]="u.status !== 'ACTIVE'">{{ statusLabel(u.status) }}</span>@if (u.mustChangePassword) { <span class="chip" style="margin-left: 4px">Temp. password</span> }</td>
                  <td class="small">{{ u.totpEnabled ? '2FA' : '—' }}@if (u.passkeyCount) { · {{ u.passkeyCount }} passkey(s) }</td>
                  <td class="num">{{ u.ownedEventCount }}</td>
                  <td class="small">{{ fmt(u.lastSeenAt) }}</td>
                  <td class="num">
                    <button matIconButton [matMenuTriggerFor]="menu" [attr.aria-label]="'Actions for ' + u.username"><mat-icon>more_vert</mat-icon></button>
                    <mat-menu #menu="matMenu">
                      @if (u.id !== auth.user()?.id) {
                        <button mat-menu-item (click)="reset(u)"><mat-icon>lock_reset</mat-icon>Reset password…</button>
                      }
                      @if (u.ownedEventCount) {
                        <button mat-menu-item (click)="transfer(u)"><mat-icon>swap_horiz</mat-icon>Hand over their events…</button>
                      }
                      @if (u.status === 'REJECTED') {
                        <button mat-menu-item (click)="activate(u)"><mat-icon>how_to_reg</mat-icon>Activate as participant</button>
                      }
                    </mat-menu>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="muted">No users match.</td></tr>
              }
            </tbody>
          </table>
        </div>
        <mat-paginator [length]="r.total" [pageIndex]="r.page - 1" [pageSize]="r.pageSize" [pageSizeOptions]="[20, 50, 100]" (page)="onPage($event)" aria-label="Choose page" />
      }
    </app-admin-nav>
  `,
})
export class UsersPage {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly events = inject(EventsApi);
  protected readonly auth = inject(AuthService);

  protected readonly roles = signal<Role[]>([]);
  protected readonly q = signal('');
  protected readonly role = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly result = signal<Page<AdminUser> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fmt = formatDateTime;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly query = signal('');

  constructor() {
    void firstValueFrom(this.http.get<Role[]>('/api/users/roles')).then((r) => this.roles.set(r));
    effect(() => void this.load(this.query(), this.role(), this.page(), this.pageSize()));
  }

  protected roleLabel(r: string) {
    return ROLE_LABELS[r] ?? r;
  }

  protected statusLabel(s: string) {
    return STATUS_LABELS[s] ?? s;
  }

  protected search(text: string) {
    this.q.set(text);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.page.set(1);
      this.query.set(text.trim());
    }, 300);
  }

  protected onPage(e: PageEvent) {
    this.page.set(e.pageIndex + 1);
    this.pageSize.set(e.pageSize);
  }

  private async reload() {
    await this.load(this.query(), this.role(), this.page(), this.pageSize());
  }

  private async load(q: string, role: string, page: number, pageSize: number) {
    this.loading.set(true);
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (q) params = params.set('q', q);
    if (role) params = params.set('role', role);
    try {
      this.result.set(await firstValueFrom(this.http.get<Page<AdminUser>>('/api/admin/users', { params })));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected async changeRole(u: AdminUser, role: Role) {
    const self = u.id === this.auth.user()?.id;
    const ok = await confirmAction(this.dialog, {
      title: `Make ${u.username} ${this.roleLabel(role).toLowerCase()}?`,
      message:
        u.role !== 'PARTICIPANT' && role === 'PARTICIPANT' && u.ownedEventCount
          ? `${u.username} keeps their ${u.ownedEventCount} event(s) but can no longer edit them. You can hand them to another organizer from the actions menu.`
          : self
            ? 'You are changing your own role. You may lose access to this page.'
            : 'The change applies immediately, also on devices where they are signed in.',
      confirm: 'Change role',
      danger: self,
    });
    if (!ok) {
      await this.reload();
      return;
    }
    try {
      await firstValueFrom(this.http.patch(`/api/admin/users/${u.id}/role`, { role }));
      this.toast.success(`${u.username} is now ${this.roleLabel(role).toLowerCase()}.`);
      if (self) await this.auth.refresh();
    } catch (e) {
      this.toast.error(e);
    }
    await this.reload();
  }

  protected async reset(u: AdminUser) {
    const ref = this.dialog.open(ResetPasswordDialog, { data: u, width: '480px', maxWidth: '95vw' });
    if (await firstValueFrom(ref.afterClosed())) await this.reload();
  }

  protected async transfer(u: AdminUser) {
    const ref = this.dialog.open(TransferDialog, { data: { user: u, api: this.events }, width: '460px', maxWidth: '95vw' });
    const target = (await firstValueFrom(ref.afterClosed())) as UserSummary | undefined;
    if (!target) return;
    try {
      const res = await firstValueFrom(this.http.post<{ transferred: number }>(`/api/admin/users/${u.id}/transfer-events`, { toUserId: target.id }));
      this.toast.success(`${res.transferred} event(s) handed over to ${target.username}.`);
      await this.reload();
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async activate(u: AdminUser) {
    try {
      await firstValueFrom(this.http.post(`/api/admin/users/${u.id}/activate`, {}));
      this.toast.success(`${u.username} can now sign in as a participant.`);
      await this.reload();
    } catch (e) {
      this.toast.error(e);
    }
  }
}

/** Generates a temporary password and shows it once. */
@Component({
  selector: 'app-reset-password-dialog',
  imports: [MatDialogModule, MatButtonModule, MatCheckboxModule, MatIconModule, FormsModule],
  template: `
    <h2 mat-dialog-title>Reset password for {{ user.username }}</h2>
    <mat-dialog-content class="form-stack">
      @if (!password()) {
        <p>A temporary password will be generated. {{ user.username }} will be signed out everywhere and must choose a new password at the next sign-in.</p>
        <mat-checkbox [(ngModel)]="resetMfa">Also remove their authenticator app and passkeys (lost phone or security key)</mat-checkbox>
        @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }
      } @else {
        <p>Give this temporary password to {{ user.username }} in person or over a secure channel. It will not be shown again.</p>
        <div class="card row" style="justify-content: space-between">
          <code style="font-size: 1.25rem; letter-spacing: .05em">{{ password() }}</code>
          <button matButton (click)="copy()"><mat-icon>content_copy</mat-icon>Copy</button>
        </div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!password()) {
        <button matButton mat-dialog-close>Cancel</button>
        <button matButton="filled" (click)="run()" [disabled]="busy()">Generate temporary password</button>
      } @else {
        <button matButton="filled" [mat-dialog-close]="true">Done</button>
      }
    </mat-dialog-actions>
  `,
})
export class ResetPasswordDialog {
  protected readonly user = inject<AdminUser>(MAT_DIALOG_DATA);
  private readonly http = inject(HttpClient);
  private readonly clipboard = inject(Clipboard);
  private readonly toast = inject(ToastService);
  protected resetMfa = false;
  protected readonly password = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async run() {
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.http.post<{ temporaryPassword: string }>(`/api/admin/users/${this.user.id}/reset-password`, { resetMfa: this.resetMfa }),
      );
      this.password.set(res.temporaryPassword);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected copy() {
    if (this.clipboard.copy(this.password() ?? '')) this.toast.success('Copied.');
  }
}

/** Picks the organizer who receives all of a user's events. */
@Component({
  selector: 'app-transfer-dialog',
  imports: [MatDialogModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  template: `
    <h2 mat-dialog-title>Hand over {{ data.user.username }}'s events</h2>
    <mat-dialog-content class="form-stack">
      <p>All {{ data.user.ownedEventCount }} event(s) move to the person you choose. They get a notification.</p>
      <mat-form-field class="full">
        <mat-label>New organizer</mat-label>
        <mat-select [value]="selected()" (selectionChange)="selected.set($event.value)">
          @for (o of options(); track o.id) { <mat-option [value]="o">{{ o.username }}</mat-option> }
        </mat-select>
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>Cancel</button>
      <button matButton="filled" [mat-dialog-close]="selected()" [disabled]="!selected()">Hand over</button>
    </mat-dialog-actions>
  `,
})
export class TransferDialog {
  protected readonly data = inject<{ user: AdminUser; api: EventsApi }>(MAT_DIALOG_DATA);
  protected readonly options = signal<UserSummary[]>([]);
  protected readonly selected = signal<UserSummary | null>(null);

  constructor() {
    void this.data.api.organizers('').then((list) => this.options.set(list.filter((o) => o.id !== this.data.user.id)));
  }
}
