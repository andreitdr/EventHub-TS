import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { apiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import type { Category, EventItem, EventListOptions, Page } from '../../core/models';
import { EventCard } from '../../shared/event-card';
import { EventsApi } from './events-api';

const TITLES: Record<string, { title: string; text: string }> = {
  upcoming: { title: 'Upcoming events', text: 'Events you can still register for.' },
  past: { title: 'Past events', text: 'Events that have already ended.' },
  registered: { title: 'My registrations', text: 'Events you registered for, past and future.' },
};

/** Lists events with sorting, search, filters and pages. All of it lives in the URL, so a view can be shared. */
@Component({
  selector: 'app-events-page',
  imports: [
    FormsModule,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatIconModule,
    MatPaginatorModule,
    MatProgressBarModule,
    EventCard,
  ],
  templateUrl: './events-page.html',
  styles: `
    .filters { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: var(--form-gap); }
    .filters .search { flex: 1 1 260px; }
    .filters mat-form-field { min-width: 160px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; margin-top: 16px; }
    .active-tag { margin: 4px 0 0; }
  `,
})
export class EventsPage {
  /** From the route's data: upcoming, past or registered. */
  readonly scope = input<string>('upcoming');

  private readonly api = inject(EventsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  private readonly params = toSignal(this.route.queryParamMap.pipe(map((p) => p)), { requireSync: true });
  protected readonly sort = computed(() => this.params().get('sort') ?? 'startsAt');
  protected readonly order = computed<'asc' | 'desc'>(() => (this.params().get('order') === 'desc' ? 'desc' : 'asc'));
  protected readonly q = computed(() => this.params().get('q') ?? '');
  protected readonly categoryId = computed(() => this.params().get('categoryId') ?? '');
  protected readonly tag = computed(() => this.params().get('tag') ?? '');
  protected readonly page = computed(() => Math.max(1, Number(this.params().get('page') ?? 1) || 1));
  protected readonly pageSize = computed(() => Number(this.params().get('pageSize') ?? 12) || 12);

  protected readonly options = signal<EventListOptions | null>(null);
  protected readonly categories = signal<Category[]>([]);
  protected readonly result = signal<Page<EventItem> | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly searchText = signal('');
  protected readonly heading = computed(() => TITLES[this.scope()] ?? TITLES['upcoming']);

  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.api.options().then((o) => this.options.set(o)).catch(() => undefined);
    void this.api.categories().then((c) => this.categories.set(c)).catch(() => undefined);
    effect(() => this.searchText.set(this.q()));
    effect(() => {
      const query = {
        scope: this.scope(),
        sort: this.sort(),
        order: this.order(),
        q: this.q() || undefined,
        categoryId: this.categoryId() || undefined,
        tag: this.tag() || undefined,
        page: this.page(),
        pageSize: this.pageSize(),
      };
      void this.load(query);
    });
  }

  private async load(query: Parameters<EventsApi['list']>[0]) {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.result.set(await this.api.list(query));
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }

  protected set(changes: Record<string, string | number | null>) {
    const resetPage = !('page' in changes);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...changes, ...(resetPage ? { page: null } : {}) },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected onSearch(text: string) {
    this.searchText.set(text);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set({ q: text.trim() || null }), 350);
  }

  protected onPage(e: PageEvent) {
    this.set({ page: e.pageIndex + 1, pageSize: e.pageSize });
  }

  protected clear() {
    this.searchText.set('');
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  protected readonly filtered = computed(() => !!(this.q() || this.categoryId() || this.tag()));
}
