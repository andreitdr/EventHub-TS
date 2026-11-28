import { Component, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { apiError } from '../../core/api-error';
import type { EventItem, Page } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { formatRange } from '../../shared/format';
import { EventsApi } from '../events/events-api';

/** The events I organize, newest first by default, with quick actions. */
@Component({
  selector: 'app-my-events-page',
  imports: [RouterLink, MatButtonModule, MatButtonToggleModule, MatIconModule, MatMenuModule, MatPaginatorModule, MatProgressBarModule],
  template: `
    <header class="page-head">
      <div class="grow">
        <h1 class="page-title">My events</h1>
        <p class="muted">Events you organize. Only you can edit them.</p>
      </div>
      <a matButton="filled" routerLink="/organizer/events/new"><mat-icon>add</mat-icon>New event</a>
    </header>

    <div class="row" style="margin-bottom: 12px">
      <mat-button-toggle-group [value]="order()" (change)="order.set($event.value); page.set(1)" aria-label="Order by date">
        <mat-button-toggle value="desc">Latest first</mat-button-toggle>
        <mat-button-toggle value="asc">Earliest first</mat-button-toggle>
      </mat-button-toggle-group>
    </div>

    @if (loading()) { <mat-progress-bar mode="indeterminate" aria-label="Loading" /> }
    @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }

    @if (result(); as r) {
      @if (r.items.length === 0) {
        <div class="empty-state">
          <mat-icon aria-hidden="true">edit_calendar</mat-icon>
          <p>You haven't created any events yet.</p>
          <a matButton="filled" routerLink="/organizer/events/new">Create your first event</a>
        </div>
      } @else {
        <div class="table-wrap card" style="padding: 0">
          <table class="data">
            <thead><tr><th scope="col">Event</th><th scope="col">When</th><th scope="col">Location</th><th scope="col" class="num">Registered</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>
              @for (e of r.items; track e.id) {
                <tr>
                  <td>
                    <a [routerLink]="['/events', e.id]">{{ e.title }}</a>
                    @if (e.status !== 'upcoming') { <span class="chip" style="margin-left: 8px">{{ e.status === 'running' ? 'Running' : 'Ended' }}</span> }
                  </td>
                  <td>{{ when(e) }}</td>
                  <td>{{ e.location.name }}</td>
                  <td class="num">{{ e.registrationCount }} / {{ e.capacity }}</td>
                  <td class="num">
                    <button matIconButton [matMenuTriggerFor]="menu" [attr.aria-label]="'Actions for ' + e.title"><mat-icon>more_vert</mat-icon></button>
                    <mat-menu #menu="matMenu">
                      @if (e.viewer.canEdit) { <a mat-menu-item [routerLink]="['/organizer/events', e.id, 'edit']"><mat-icon>edit</mat-icon>Edit or transfer</a> }
                      <a mat-menu-item [routerLink]="['/organizer/events', e.id, 'attendees']"><mat-icon>groups</mat-icon>Attendees</a>
                      <button mat-menu-item (click)="remove(e)"><mat-icon>delete</mat-icon>Delete</button>
                    </mat-menu>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <mat-paginator [length]="r.total" [pageIndex]="r.page - 1" [pageSize]="r.pageSize" [pageSizeOptions]="[12, 24, 48]" (page)="onPage($event)" aria-label="Choose page" />
      }
    }
  `,
})
export class MyEventsPage {
  private readonly api = inject(EventsApi);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly order = signal<'asc' | 'desc'>('desc');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(12);
  protected readonly result = signal<Page<EventItem> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => void this.load(this.order(), this.page(), this.pageSize()));
  }

  private async load(order: 'asc' | 'desc', page: number, pageSize: number) {
    this.loading.set(true);
    try {
      this.result.set(await this.api.list({ scope: 'mine', sort: 'startsAt', order, page, pageSize }));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected when(e: EventItem) {
    return formatRange(e.startsAt, e.endsAt);
  }

  protected onPage(e: PageEvent) {
    this.page.set(e.pageIndex + 1);
    this.pageSize.set(e.pageSize);
  }

  protected async remove(e: EventItem) {
    const ok = await confirmAction(this.dialog, {
      title: 'Delete this event?',
      message: `"${e.title}" and its ${e.registrationCount} registration(s) will be deleted. Registered people will be notified.`,
      confirm: 'Delete event',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.remove(e.id);
      this.toast.success('The event was deleted.');
      await this.load(this.order(), this.page(), this.pageSize());
    } catch (err) {
      this.toast.error(err);
    }
  }
}
