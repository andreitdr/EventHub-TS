import { Component, inject, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import type { AppNotification } from '../core/models';
import { NotificationsService } from '../core/notifications.service';
import { ToastService } from '../core/toast.service';
import { formatDateTime } from '../shared/format';

const ICONS: Record<string, string> = {
  EVENT_UPDATED: 'update',
  EVENT_DELETED: 'event_busy',
  EVENT_TRANSFERRED: 'swap_horiz',
  ORGANIZER_REQUEST_NEW: 'person_add',
  ORGANIZER_REQUEST_APPROVED: 'verified',
  ROLE_CHANGED: 'badge',
};

/** The side panel behind the bell. Messages are rendered as plain text. */
@Component({
  selector: 'app-notifications-panel',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  template: `
    <header class="head">
      <h2>Notifications</h2>
      <span class="live" [class.on]="notes.live()" [matTooltip]="notes.live() ? 'Live updates on' : 'Reconnecting… checking every 30 s'">
        <span class="dot"></span>{{ notes.live() ? 'Live' : 'Offline' }}
      </span>
      <button matButton (click)="markAll()" [disabled]="!notes.unread()">Mark all read</button>
      <button matIconButton aria-label="Close notifications" (click)="closed.emit()"><mat-icon>close</mat-icon></button>
    </header>
    @if (notes.items().length === 0) {
      <p class="empty muted">You're all caught up. Changes to events you joined will show up here.</p>
    } @else {
      <ul class="list" role="list">
        @for (n of notes.items(); track n.id) {
          <li [class.unread]="!n.readAt">
            <button class="item" (click)="open(n)">
              <mat-icon aria-hidden="true">{{ icon(n.type) }}</mat-icon>
              <span class="text">
                <span>{{ n.message }}</span>
                <time class="muted small">{{ when(n.createdAt) }}</time>
              </span>
              @if (!n.readAt) { <span class="sr-only">Unread</span><span class="badge" aria-hidden="true"></span> }
            </button>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; }
    .head { display: flex; align-items: center; gap: 8px; padding: 12px 8px 12px 16px; border-bottom: 1px solid var(--mat-sys-outline-variant); }
    .head h2 { margin: 0; flex: 1; font: var(--mat-sys-title-large); }
    .live { display: inline-flex; align-items: center; gap: 4px; font: var(--mat-sys-label-small); color: var(--mat-sys-on-surface-variant); }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mat-sys-outline); }
    .live.on .dot { background: #2e7d32; }
    .empty { padding: 24px 16px; }
    .list { list-style: none; margin: 0; padding: 0; overflow-y: auto; }
    .item { display: flex; gap: 12px; width: 100%; padding: 12px 16px; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; font: inherit; }
    .item:hover, .item:focus-visible { background: var(--mat-sys-surface-container-high); }
    li.unread .item { background: var(--mat-sys-secondary-container); color: var(--mat-sys-on-secondary-container); }
    .text { display: flex; flex-direction: column; gap: 2px; flex: 1; }
    .badge { width: 10px; height: 10px; border-radius: 50%; background: var(--mat-sys-primary); margin-top: 6px; }
  `,
})
export class NotificationsPanel {
  protected readonly notes = inject(NotificationsService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly closed = output<void>();

  protected icon(type: string) {
    return ICONS[type] ?? 'notifications';
  }

  protected when(iso: string) {
    return formatDateTime(iso);
  }

  protected async markAll() {
    try {
      await this.notes.markRead();
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected async open(n: AppNotification) {
    if (!n.readAt) void this.notes.markRead([n.id]).catch(() => undefined);
    const eventId = typeof n.payload['eventId'] === 'string' ? n.payload['eventId'] : null;
    if (eventId) {
      this.closed.emit();
      await this.router.navigate(['/events', eventId]);
    } else if (n.type === 'ORGANIZER_REQUEST_NEW') {
      this.closed.emit();
      await this.router.navigate(['/organizer/requests']);
    }
  }
}
