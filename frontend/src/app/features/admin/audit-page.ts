import { HttpClient, HttpParams } from '@angular/common/http';
import { JsonPipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../../core/api-error';
import type { AuditEntry, Page } from '../../core/models';
import { formatDateTime } from '../../shared/format';
import { AdminNav } from './admin-nav';

@Component({
  selector: 'app-audit-page',
  imports: [FormsModule, JsonPipe, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatPaginatorModule, MatProgressBarModule, AdminNav],
  template: `
    <header class="page-head"><div class="grow"><h1 class="page-title">Administration</h1><p class="muted">Who did what, and when. Entries can't be edited.</p></div></header>
    <app-admin-nav>
      <div class="row" style="margin-bottom: 8px">
        <mat-form-field subscriptSizing="dynamic" style="flex: 1; min-width: 220px">
          <mat-label>Search</mat-label>
          <mat-icon matPrefix>search</mat-icon>
          <input matInput [ngModel]="text()" (ngModelChange)="search($event)" placeholder="User, action, id or details" />
        </mat-form-field>
        <mat-form-field subscriptSizing="dynamic" style="min-width: 220px">
          <mat-label>Action</mat-label>
          <mat-select [value]="action()" (selectionChange)="action.set($event.value); page.set(1)">
            <mat-option value="">All actions</mat-option>
            @for (a of actions(); track a) { <mat-option [value]="a">{{ a }}</mat-option> }
          </mat-select>
        </mat-form-field>
      </div>
      @if (loading()) { <mat-progress-bar mode="indeterminate" aria-label="Loading" /> }
      @if (error()) { <div class="form-error" role="alert"><mat-icon>error</mat-icon><div>{{ error() }}</div></div> }
      @if (result(); as r) {
        <div class="table-wrap card" style="padding: 0">
          <table class="data">
            <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Target</th><th scope="col">Details</th><th scope="col">IP</th></tr></thead>
            <tbody>
              @for (a of r.items; track a.id) {
                <tr>
                  <td class="small">{{ fmt(a.createdAt) }}</td>
                  <td>{{ a.actorLabel }}</td>
                  <td><code>{{ a.action }}</code></td>
                  <td class="small">{{ a.targetType ?? '' }} <span class="muted">{{ a.targetId?.slice(0, 8) }}</span></td>
                  <td class="small"><code class="details">{{ a.metadata | json }}</code></td>
                  <td class="small muted">{{ a.ip ?? '' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="muted">No entries match.</td></tr>
              }
            </tbody>
          </table>
        </div>
        <mat-paginator [length]="r.total" [pageIndex]="r.page - 1" [pageSize]="r.pageSize" [pageSizeOptions]="[25, 50, 100]" (page)="onPage($event)" aria-label="Choose page" />
      }
    </app-admin-nav>
  `,
  styles: `.details { white-space: pre-wrap; word-break: break-word; font-size: 12px; }`,
})
export class AuditPage {
  private readonly http = inject(HttpClient);
  protected readonly actions = signal<string[]>([]);
  protected readonly text = signal('');
  private readonly q = signal('');
  protected readonly action = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(25);
  protected readonly result = signal<Page<AuditEntry> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly fmt = formatDateTime;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void firstValueFrom(this.http.get<string[]>('/api/admin/audit-log/actions')).then((a) => this.actions.set(a));
    effect(() => void this.load(this.q(), this.action(), this.page(), this.pageSize()));
  }

  protected search(text: string) {
    this.text.set(text);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.page.set(1);
      this.q.set(text.trim());
    }, 300);
  }

  protected onPage(e: PageEvent) {
    this.page.set(e.pageIndex + 1);
    this.pageSize.set(e.pageSize);
  }

  private async load(q: string, action: string, page: number, pageSize: number) {
    this.loading.set(true);
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (q) params = params.set('q', q);
    if (action) params = params.set('action', action);
    try {
      this.result.set(await firstValueFrom(this.http.get<Page<AuditEntry>>('/api/admin/audit-log', { params })));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiError(e).message);
    } finally {
      this.loading.set(false);
    }
  }
}
