import { Component, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { apiError } from '../../core/api-error';
import type { Attendee, EventItem, Page } from '../../core/models';
import { formatDateTime, formatRange } from '../../shared/format';
import { EventsApi } from '../events/events-api';

@Component({
  selector: 'app-attendees-page',
  imports: [RouterLink, MatButtonModule, MatIconModule, MatPaginatorModule, MatProgressBarModule],
  template: `
    <a matButton [routerLink]="['/events', id()]"><mat-icon>arrow_back</mat-icon>Back to event</a>
    <header class="page-head">
      <div class="grow">
        <h1 class="page-title">Attendees</h1>
        @if (event(); as e) { <p class="muted">{{ e.title }} · {{ range(e) }} · {{ e.registrationCount }} of {{ e.capacity }} registered</p> }
      </div>
    </header>
    @if (loading()) { <mat-progress-bar mode="indeterminate" aria-label="Loading" /> }
    @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }
    @if (page(); as p) {
      @if (p.items.length === 0) {
        <div class="empty-state"><mat-icon aria-hidden="true">group_off</mat-icon><p>Nobody has registered yet.</p></div>
      } @else {
        <div class="table-wrap card" style="padding: 0">
          <table class="data">
            <thead><tr><th scope="col">#</th><th scope="col">Username</th><th scope="col">Registered at</th></tr></thead>
            <tbody>
              @for (a of p.items; track a.userId; let i = $index) {
                <tr><td>{{ (p.page - 1) * p.pageSize + i + 1 }}</td><td>{{ a.username }}</td><td>{{ fmt(a.registeredAt) }}</td></tr>
              }
            </tbody>
          </table>
        </div>
        <mat-paginator [length]="p.total" [pageIndex]="p.page - 1" [pageSize]="p.pageSize" [pageSizeOptions]="[20, 50, 100]" (page)="onPage($event)" aria-label="Choose page" />
      }
    }
  `,
})
export class AttendeesPage {
  readonly id = input.required<string>();
  private readonly api = inject(EventsApi);
  protected readonly event = signal<EventItem | null>(null);
  protected readonly page = signal<Page<Attendee> | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly fmt = formatDateTime;

  ngOnInit() {
    void this.load(1, 20);
  }

  protected range(e: EventItem) {
    return formatRange(e.startsAt, e.endsAt);
  }

  protected onPage(e: PageEvent) {
    void this.load(e.pageIndex + 1, e.pageSize);
  }

  private async load(page: number, pageSize: number) {
    this.loading.set(true);
    try {
      const [event, attendees] = await Promise.all([this.event() ? Promise.resolve(this.event()!) : this.api.get(this.id()), this.api.attendees(this.id(), page, pageSize)]);
      this.event.set(event);
      this.page.set(attendees);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }
}
