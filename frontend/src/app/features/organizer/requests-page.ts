import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../../core/api-error';
import type { OrganizerRequest, Page } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { formatDateTime } from '../../shared/format';

type Status = OrganizerRequest['status'];

/** People who asked for an organizer account. Organizers and admins decide. */
@Component({
  selector: 'app-requests-page',
  imports: [MatButtonModule, MatButtonToggleModule, MatIconModule, MatProgressBarModule],
  template: `
    <header class="page-head">
      <div class="grow">
        <h1 class="page-title">Organizer requests</h1>
        <p class="muted">Approve people you trust to create events. Rejected people can't sign in.</p>
      </div>
    </header>
    <mat-button-toggle-group [value]="status()" (change)="status.set($event.value)" aria-label="Request status" style="margin-bottom: 16px">
      <mat-button-toggle value="PENDING">Pending</mat-button-toggle>
      <mat-button-toggle value="APPROVED">Approved</mat-button-toggle>
      <mat-button-toggle value="REJECTED">Rejected</mat-button-toggle>
    </mat-button-toggle-group>
    @if (loading()) { <mat-progress-bar mode="indeterminate" aria-label="Loading" /> }
    @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }
    @if (page(); as p) {
      @if (p.items.length === 0) {
        <div class="empty-state"><mat-icon aria-hidden="true">inbox</mat-icon><p>No {{ status().toLowerCase() }} requests.</p></div>
      } @else {
        <div class="table-wrap card" style="padding: 0">
          <table class="data">
            <thead><tr><th scope="col">Username</th><th scope="col">Requested</th>@if (status() !== 'PENDING') { <th scope="col">Decided</th> }<th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>
              @for (r of p.items; track r.id) {
                <tr>
                  <td>{{ r.user.username }}</td>
                  <td>{{ fmt(r.createdAt) }}</td>
                  @if (status() !== 'PENDING') { <td>{{ fmt(r.decidedAt) }}</td> }
                  <td class="num">
                    @if (r.status === 'PENDING') {
                      <button matButton="filled" (click)="decide(r, true)"><mat-icon>check</mat-icon>Approve</button>
                      <button matButton class="danger" (click)="decide(r, false)">Reject</button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
})
export class RequestsPage {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  protected readonly status = signal<Status>('PENDING');
  protected readonly page = signal<Page<OrganizerRequest> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fmt = formatDateTime;

  constructor() {
    effect(() => void this.load(this.status()));
  }

  private async load(status: Status) {
    this.loading.set(true);
    try {
      this.page.set(await firstValueFrom(this.http.get<Page<OrganizerRequest>>('/api/organizer-requests', { params: { status, pageSize: 100 } })));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected async decide(r: OrganizerRequest, approve: boolean) {
    if (!approve) {
      const ok = await confirmAction(this.dialog, {
        title: `Reject ${r.user.username}?`,
        message: 'They will not be able to sign in. An administrator can still activate them as a participant later.',
        confirm: 'Reject',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await firstValueFrom(this.http.post(`/api/organizer-requests/${r.id}/${approve ? 'approve' : 'reject'}`, {}));
      this.toast.success(approve ? `${r.user.username} is now an organizer.` : `${r.user.username}'s request was rejected.`);
      await this.load(this.status());
    } catch (e) {
      this.toast.error(e);
      await this.load(this.status());
    }
  }
}
