import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import type { EventItem } from '../core/models';
import { formatRange } from './format';

@Component({
  selector: 'app-event-card',
  imports: [RouterLink, MatIconModule],
  template: `
    @let e = event();
    <a class="card-link" [routerLink]="['/events', e.id]" [attr.aria-label]="e.title + ', ' + when()">
      <div class="cover" [style.background-image]="e.coverUrl ? 'url(' + e.coverUrl + ')' : null">
        @if (!e.coverUrl) { <mat-icon aria-hidden="true">event</mat-icon> }
        <span class="status chip" [class.ok]="e.status === 'running'">{{ statusLabel() }}</span>
      </div>
      <div class="body">
        <h3>{{ e.title }}</h3>
        <p class="meta"><mat-icon aria-hidden="true">schedule</mat-icon>{{ when() }}</p>
        <p class="meta"><mat-icon aria-hidden="true">location_on</mat-icon>{{ e.location.name }}</p>
        <div class="foot">
          @if (e.category) { <span class="chip primary">{{ e.category.name }}</span> }
          @for (t of e.tags.slice(0, 3); track t) { <span class="chip">#{{ t }}</span> }
          <span class="spots" [class.full]="e.spotsLeft === 0">
            @if (e.viewer.isRegistered) { <mat-icon aria-hidden="true">check_circle</mat-icon> Registered }
            @else if (e.spotsLeft === 0) { Full }
            @else { {{ e.spotsLeft }} of {{ e.capacity }} spots left }
          </span>
        </div>
      </div>
    </a>
  `,
  styles: `
    :host { display: block; }
    .card-link { display: flex; flex-direction: column; height: 100%; text-decoration: none; color: inherit; border-radius: var(--mat-sys-corner-large); overflow: hidden; background: var(--mat-sys-surface-container-low); border: 1px solid var(--mat-sys-outline-variant); transition: box-shadow .15s, transform .15s; }
    .card-link:hover, .card-link:focus-visible { box-shadow: var(--mat-sys-level2); transform: translateY(-2px); }
    .cover { position: relative; aspect-ratio: 16 / 7; background: var(--mat-sys-primary-container) center / cover no-repeat; display: grid; place-items: center; color: var(--mat-sys-on-primary-container); }
    .cover mat-icon { font-size: 40px; width: 40px; height: 40px; opacity: .6; }
    .status { position: absolute; top: 10px; left: 10px; }
    .body { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
    h3 { margin: 0 0 4px; font: var(--mat-sys-title-medium); }
    .meta { margin: 0; display: flex; align-items: center; gap: 6px; color: var(--mat-sys-on-surface-variant); font: var(--mat-sys-body-small); }
    .meta mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .foot { margin-top: auto; padding-top: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .spots { margin-left: auto; font: var(--mat-sys-label-large); color: var(--mat-sys-primary); display: inline-flex; align-items: center; gap: 4px; }
    .spots.full { color: var(--mat-sys-error); }
    .spots mat-icon { font-size: 18px; width: 18px; height: 18px; }
  `,
})
export class EventCard {
  readonly event = input.required<EventItem>();
  protected readonly when = computed(() => formatRange(this.event().startsAt, this.event().endsAt));
  protected readonly statusLabel = computed(() => ({ upcoming: 'Upcoming', running: 'Happening now', past: 'Ended' })[this.event().status]);
}
