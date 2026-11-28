import { HttpClient } from '@angular/common/http';
import { inject, Injectable, NgZone, signal } from '@angular/core';
import { firstValueFrom, Subject } from 'rxjs';
import type { AppNotification, Page } from './models';
import { ThemeService } from './theme.service';

const POLL_MS = 30_000;

/**
 * Live notifications over Server-Sent Events, with polling as a fallback when the stream drops.
 * Also relays "themes changed" so admins' edits reach every open client.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly http = inject(HttpClient);
  private readonly themes = inject(ThemeService);
  private readonly zone = inject(NgZone);

  readonly unread = signal(0);
  readonly items = signal<AppNotification[]>([]);
  readonly live = signal(false);
  /** Emits each new notification, e.g. for a toast. */
  readonly arrived = new Subject<AppNotification>();

  private source: EventSource | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  async start() {
    this.stop();
    await this.refresh();
    this.connect();
  }

  stop() {
    this.source?.close();
    this.source = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.pollTimer = this.retryTimer = null;
    this.live.set(false);
    this.items.set([]);
    this.unread.set(0);
  }

  async refresh() {
    const [page, count] = await Promise.all([
      firstValueFrom(this.http.get<Page<AppNotification>>('/api/notifications?pageSize=30')),
      firstValueFrom(this.http.get<{ count: number }>('/api/notifications/unread-count')),
    ]);
    this.items.set(page.items);
    this.unread.set(count.count);
  }

  async markRead(ids: string[] = []) {
    await firstValueFrom(this.http.post('/api/notifications/read', ids.length ? { ids } : {}));
    const now = new Date().toISOString();
    this.items.update((list) => list.map((n) => (!ids.length || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n)));
    this.unread.set(ids.length ? Math.max(0, this.unread() - ids.length) : 0);
  }

  private connect() {
    if (typeof EventSource === 'undefined') return this.startPolling();
    const source = new EventSource('/api/notifications/stream');
    this.source = source;
    source.addEventListener('ready', () => this.zone.run(() => {
      this.live.set(true);
      this.stopPolling();
    }));
    source.addEventListener('notification', (e) => this.zone.run(() => {
      const n = JSON.parse((e as MessageEvent<string>).data) as AppNotification;
      this.items.update((list) => [n, ...list].slice(0, 50));
      this.unread.update((c) => c + 1);
      this.arrived.next(n);
    }));
    source.addEventListener('themes-changed', () => void this.themes.load());
    source.onerror = () => this.zone.run(() => {
      // The browser retries by itself; if the stream is closed for good (e.g. signed out), fall back to polling.
      this.live.set(false);
      if (source.readyState === EventSource.CLOSED) {
        this.source = null;
        this.startPolling();
        this.retryTimer = setTimeout(() => this.connect(), POLL_MS);
      }
    });
  }

  private startPolling() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => void this.refresh().catch(() => undefined), POLL_MS);
  }

  private stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }
}
