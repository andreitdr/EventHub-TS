import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, type OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSliderModule } from '@angular/material/slider';
import { firstValueFrom } from 'rxjs';
import { apiError } from '../../core/api-error';
import type { Theme, ThemeTokens } from '../../core/models';
import { ThemeService } from '../../core/theme.service';
import { ToastService } from '../../core/toast.service';
import { confirmAction } from '../../shared/confirm-dialog';
import { AdminNav } from './admin-nav';

interface Draft {
  id: string | null;
  name: string;
  mode: 'light' | 'dark';
  isBuiltin: boolean;
  tokens: ThemeTokens;
}

const PAIRS: Array<[string, string]> = [
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary-container', 'secondary-container'],
  ['on-error', 'error'],
  ['on-background', 'background'],
  ['on-surface', 'surface'],
  ['on-surface-variant', 'surface-variant'],
];

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Theme editor with live preview. Saved themes reach every open client through the notifications stream. */
@Component({
  selector: 'app-themes-page',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSliderModule, AdminNav],
  templateUrl: './themes-page.html',
  styles: `
    .layout { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 24px; align-items: start; }
    @media (max-width: 800px) { .layout { grid-template-columns: 1fr; } }
    .list { display: flex; flex-direction: column; gap: 4px; }
    .list button { justify-content: flex-start; }
    .list button.selected { background: var(--mat-sys-secondary-container); color: var(--mat-sys-on-secondary-container); }
    .swatches { display: flex; gap: 3px; margin-left: auto; }
    .swatches span { width: 12px; height: 12px; border-radius: 50%; border: 1px solid var(--mat-sys-outline-variant); }
    .colors { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px 16px; }
    .color { display: flex; align-items: center; gap: 8px; }
    .color input[type=color] { width: 40px; height: 32px; padding: 0; border: 1px solid var(--mat-sys-outline-variant); border-radius: 6px; background: none; cursor: pointer; }
    .color input[type=text] { width: 84px; font: var(--mat-sys-body-small); font-family: ui-monospace, monospace; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--mat-sys-outline-variant); background: var(--mat-sys-surface); color: inherit; }
    .color label { font: var(--mat-sys-body-small); flex: 1; }
    .warnings { margin: 0; padding-left: 20px; color: var(--mat-sys-error); }
    .preview-note { display: flex; gap: 8px; align-items: center; margin: 0; }
    .editor h3 { margin: 0; font: var(--mat-sys-title-medium); }
  `,
})
export class ThemesPage implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  protected readonly theme = inject(ThemeService);

  protected readonly draft = signal<Draft | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly schema = computed(() => this.theme.schema());

  protected readonly warnings = computed(() => {
    const d = this.draft();
    if (!d) return [];
    return PAIRS.filter(([fg, bg]) => d.tokens.colors[fg] && d.tokens.colors[bg] && contrast(d.tokens.colors[fg], d.tokens.colors[bg]) < 4.5).map(
      ([fg, bg]) => `Text "${fg}" on "${bg}" is hard to read (${contrast(d.tokens.colors[fg], d.tokens.colors[bg]).toFixed(1)}:1, aim for 4.5:1).`,
    );
  });

  ngOnDestroy() {
    this.theme.apply(); // leave the preview
  }

  protected edit(t: Theme) {
    this.error.set(null);
    this.draft.set({ id: t.id, name: t.name, mode: t.mode, isBuiltin: t.isBuiltin, tokens: structuredClone(t.tokens) });
    this.preview();
  }

  protected startNew() {
    const base = this.theme.active() ?? this.theme.themes()[0];
    if (!base) return;
    this.error.set(null);
    this.draft.set({ id: null, name: `${base.name} copy`, mode: base.mode, isBuiltin: false, tokens: structuredClone(base.tokens) });
    this.preview();
  }

  protected setColor(key: string, value: string) {
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return;
    this.draft.update((d) => (d ? { ...d, tokens: { ...d.tokens, colors: { ...d.tokens.colors, [key]: value.toLowerCase() } } } : d));
    this.preview();
  }

  protected setField<K extends 'name' | 'mode'>(key: K, value: Draft[K]) {
    this.draft.update((d) => (d ? { ...d, [key]: value } : d));
    this.preview();
  }

  protected setToken<K extends 'radius' | 'font'>(key: K, value: ThemeTokens[K]) {
    this.draft.update((d) => (d ? { ...d, tokens: { ...d.tokens, [key]: value } } : d));
    this.preview();
  }

  protected cancel() {
    this.draft.set(null);
    this.theme.apply();
  }

  private preview() {
    const d = this.draft();
    if (d) this.theme.apply({ mode: d.mode, tokens: d.tokens });
  }

  protected async save() {
    const d = this.draft();
    if (!d) return;
    if (d.name.trim().length < 2 || d.name.trim().length > 40) {
      this.error.set('The name must be 2–40 characters.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const body = { name: d.name.trim(), mode: d.mode, tokens: d.tokens };
      const res = d.id
        ? await firstValueFrom(this.http.patch<{ theme: Theme; warnings: string[] }>(`/api/themes/${d.id}`, d.isBuiltin ? { mode: d.mode, tokens: d.tokens } : body))
        : await firstValueFrom(this.http.post<{ theme: Theme; warnings: string[] }>('/api/themes', body));
      await this.theme.load();
      this.toast.success(res.warnings.length ? `Saved, with ${res.warnings.length} readability warning(s).` : 'Theme saved. Everyone sees it right away.');
      this.edit(res.theme);
    } catch (e) {
      const err = apiError(e);
      this.error.set(err.details.length ? err.details.map((x) => x.message).join(' ') : err.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove() {
    const d = this.draft();
    if (!d?.id || d.isBuiltin) return;
    const ok = await confirmAction(this.dialog, {
      title: `Delete "${d.name}"?`,
      message: 'People using it go back to following their device setting.',
      confirm: 'Delete theme',
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.http.delete(`/api/themes/${d.id}`));
      this.draft.set(null);
      await this.theme.load();
      this.toast.success('Theme deleted.');
    } catch (e) {
      this.toast.error(e);
    }
  }

  protected label(key: string) {
    return key.replace(/-/g, ' ');
  }
}
