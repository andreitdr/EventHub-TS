import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { EventItem, RegistrationStats } from '../../core/models';
import { EventCard } from '../../shared/event-card';
import { formatDateTime, percent } from '../../shared/format';

type StatsScope = 'upcoming' | 'running' | 'past' | 'all';

/** What's on right now, and how full every event is. */
@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, MatIconModule, MatButtonToggleModule, MatPaginatorModule, MatProgressBarModule, EventCard],
  templateUrl: './dashboard-page.html',
  styles: `
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 32px; }
    .tile { padding: 16px 20px; }
    .tile .value { font: var(--mat-sys-display-small); color: var(--mat-sys-primary); }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
    h2 { font: var(--mat-sys-title-large); margin: 32px 0 12px; }
    .controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 12px; }
    td a { text-decoration: none; font-weight: 500; }
    .fill { display: flex; align-items: center; gap: 8px; }
  `,
})
export class DashboardPage {
  private readonly http = inject(HttpClient);
  protected readonly auth = inject(AuthService);

  protected readonly running = signal<EventItem[] | null>(null);
  protected readonly stats = signal<RegistrationStats | null>(null);
  protected readonly scope = signal<StatsScope>('upcoming');
  protected readonly owner = signal<'mine' | 'all'>(this.auth.isOrganizer() ? 'mine' : 'all');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);

  protected readonly fmt = formatDateTime;
  protected readonly pct = percent;

  constructor() {
    void firstValueFrom(this.http.get<EventItem[]>('/api/dashboard/running'))
      .then((r) => this.running.set(r))
      .catch((e) => this.error.set(apiError(e).message));
    effect(() => {
      const params = { scope: this.scope(), owner: this.owner(), page: this.page(), pageSize: this.pageSize() };
      void this.loadStats(params);
    });
  }

  private async loadStats(params: Record<string, string | number>) {
    this.loading.set(true);
    try {
      this.stats.set(await firstValueFrom(this.http.get<RegistrationStats>('/api/dashboard/registrations', { params })));
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected setScope(s: StatsScope) {
    this.scope.set(s);
    this.page.set(1);
  }

  protected setOwner(o: 'mine' | 'all') {
    this.owner.set(o);
    this.page.set(1);
  }

  protected onPage(e: PageEvent) {
    this.page.set(e.pageIndex + 1);
    this.pageSize.set(e.pageSize);
  }
}
