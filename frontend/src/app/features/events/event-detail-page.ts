import { Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { apiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { EventItem } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { formatRange, registrationLabel } from '../../shared/format';
import { EventsApi } from './events-api';

@Component({
  selector: 'app-event-detail-page',
  imports: [RouterLink, MatButtonModule, MatIconModule, MatProgressBarModule, MatTooltipModule],
  templateUrl: './event-detail-page.html',
  styles: `
    .hero { border-radius: var(--mat-sys-corner-extra-large); overflow: hidden; aspect-ratio: 16 / 6; background: var(--mat-sys-primary-container) center / cover no-repeat; margin-bottom: 24px; display: grid; place-items: center; color: var(--mat-sys-on-primary-container); }
    .hero mat-icon { font-size: 64px; width: 64px; height: 64px; opacity: .5; }
    .layout { display: grid; grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr); gap: 24px; align-items: start; }
    @media (max-width: 800px) { .layout { grid-template-columns: 1fr; } }
    .description { white-space: pre-line; line-height: 1.6; }
    .facts { list-style: none; padding: 0; margin: 0 0 16px; display: flex; flex-direction: column; gap: 12px; }
    .facts li { display: flex; gap: 12px; }
    .facts mat-icon { color: var(--mat-sys-primary); }
    .big { font: var(--mat-sys-headline-small); }
    .actions { display: flex; flex-direction: column; gap: 8px; }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; margin: 12px 0; }
    .tags a { text-decoration: none; }
  `,
})
export class EventDetailPage {
  readonly id = input.required<string>();

  private readonly api = inject(EventsApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  protected readonly auth = inject(AuthService);

  protected readonly event = signal<EventItem | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly when = computed(() => {
    const e = this.event();
    return e ? formatRange(e.startsAt, e.endsAt) : '';
  });
  protected readonly blockLabel = computed(() => registrationLabel(this.event()?.viewer.registrationBlock ?? null));
  protected readonly fill = computed(() => {
    const e = this.event();
    return e ? Math.min(100, Math.round((e.registrationCount / e.capacity) * 100)) : 0;
  });
  protected readonly canCancel = computed(() => {
    const e = this.event();
    return !!e && e.viewer.isRegistered && e.status === 'upcoming';
  });
  protected readonly canDelete = computed(() => {
    const e = this.event();
    return !!e && (e.viewer.isOwner ? this.auth.isOrganizer() : this.auth.isAdmin());
  });

  ngOnInit() {
    void this.load();
  }

  private async load() {
    this.loading.set(true);
    try {
      this.event.set(await this.api.get(this.id()));
    } catch (e) {
      this.error.set(apiError(e).statusCode === 404 ? 'This event does not exist or was removed.' : apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected async register() {
    this.busy.set(true);
    try {
      this.event.set(await this.api.register(this.id()));
      this.toast.success('You are registered. See you there!');
    } catch (e) {
      this.toast.error(e);
      await this.load();
    } finally {
      this.busy.set(false);
    }
  }

  protected async cancel() {
    const ok = await confirmAction(this.dialog, {
      title: 'Cancel registration?',
      message: 'Your spot will be given to someone else if the event fills up.',
      confirm: 'Cancel registration',
      danger: true,
    });
    if (!ok) return;
    this.busy.set(true);
    try {
      await this.api.cancel(this.id());
      this.toast.success('Your registration was cancelled.');
      await this.load();
    } catch (e) {
      this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove() {
    const e = this.event();
    if (!e) return;
    const ok = await confirmAction(this.dialog, {
      title: 'Delete this event?',
      message: `"${e.title}" and its ${e.registrationCount} registration(s) will be deleted. Registered people will be notified. This cannot be undone.`,
      confirm: 'Delete event',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.remove(e.id);
      this.toast.success('The event was deleted.');
      await this.router.navigate([e.viewer.isOwner ? '/organizer/events' : '/events']);
    } catch (err) {
      this.toast.error(err);
    }
  }
}
