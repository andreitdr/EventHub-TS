import { HttpClient } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import type { Theme, ThemeSchema, ThemeTokens } from './models';

const LOCAL_KEY = 'eventhub.themeId';

/**
 * Applies server-defined themes at runtime by setting Material 3 system variables (`--mat-sys-*`) on <html>.
 * Themes are data from the API, so an admin can add one and every open client picks it up without a rebuild.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly doc = inject(DOCUMENT);

  readonly themes = signal<Theme[]>([]);
  readonly schema = signal<ThemeSchema | null>(null);
  /** The explicit choice; null follows the device's light/dark setting. */
  readonly selectedId = signal<string | null>(this.readLocal());
  private readonly prefersDark = signal(false);

  readonly active = computed<Theme | null>(() => {
    const list = this.themes();
    const chosen = list.find((t) => t.id === this.selectedId());
    if (chosen) return chosen;
    const mode = this.prefersDark() ? 'dark' : 'light';
    return list.find((t) => t.isBuiltin && t.mode === mode) ?? list.find((t) => t.mode === mode) ?? list[0] ?? null;
  });

  constructor() {
    const media = this.doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
    if (media) {
      this.prefersDark.set(media.matches);
      const onChange = (e: MediaQueryListEvent) => {
        this.prefersDark.set(e.matches);
        this.apply();
      };
      media.addEventListener('change', onChange);
      inject(DestroyRef).onDestroy(() => media.removeEventListener('change', onChange));
    }
  }

  async load(): Promise<void> {
    const [themes, schema] = await Promise.all([
      firstValueFrom(this.http.get<Theme[]>('/api/themes')),
      firstValueFrom(this.http.get<ThemeSchema>('/api/themes/schema')),
    ]);
    this.themes.set(themes);
    this.schema.set(schema);
    this.syncFromUser();
    this.apply();
  }

  /** Called when the signed-in user changes: their saved preference wins over this browser's. */
  syncFromUser() {
    const user = this.auth.user();
    if (user) this.selectedId.set(user.themeId);
  }

  async choose(themeId: string | null): Promise<void> {
    this.selectedId.set(themeId);
    this.writeLocal(themeId);
    this.apply();
    const user = this.auth.user();
    if (user) {
      // Keep the signed-in user's preference in step with the choice, so anything that re-syncs from the
      // user (e.g. the app shell) keeps this theme instead of reverting to the old one.
      this.auth.setUser({ ...user, themeId });
      await firstValueFrom(this.http.put('/api/me/preferences', { themeId }));
    }
  }

  /** Writes the tokens as CSS variables. Pass tokens to preview an unsaved theme. */
  apply(preview?: { mode: 'light' | 'dark'; tokens: ThemeTokens }) {
    const theme = preview ?? this.active();
    if (!theme) return;
    const root = this.doc.documentElement;
    for (const [key, value] of Object.entries(theme.tokens.colors)) root.style.setProperty(`--mat-sys-${key}`, value);
    const r = theme.tokens.radius;
    const corners: Record<string, number> = {
      'extra-small': Math.round(r / 3),
      small: Math.round(r / 1.5),
      medium: r,
      large: Math.round(r * 1.33),
      'extra-large': Math.round(r * 2.33),
    };
    for (const [name, px] of Object.entries(corners)) root.style.setProperty(`--mat-sys-corner-${name}`, `${px}px`);
    const font = this.schema()?.fonts.find((f) => f.id === theme.tokens.font);
    if (font) root.style.setProperty('--app-font', font.stack);
    root.style.colorScheme = theme.mode;
    root.dataset['theme'] = theme.mode;
  }

  private readLocal(): string | null {
    try {
      return localStorage.getItem(LOCAL_KEY);
    } catch {
      return null;
    }
  }

  private writeLocal(id: string | null) {
    try {
      if (id) localStorage.setItem(LOCAL_KEY, id);
      else localStorage.removeItem(LOCAL_KEY);
    } catch {
      /* storage unavailable: the choice still applies for this visit */
    }
  }
}
