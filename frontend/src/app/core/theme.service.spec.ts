import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import type { Theme } from './models';
import { ThemeService } from './theme.service';

const theme = (id: string, mode: 'light' | 'dark', primary: string): Theme => ({
  id,
  name: id,
  mode,
  isBuiltin: true,
  tokens: { colors: { primary, surface: '#ffffff' }, radius: 12, font: 'serif' },
  updatedAt: '2026-01-01T00:00:00Z',
});

describe('ThemeService', () => {
  let http: HttpTestingController;
  let service: ThemeService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(ThemeService);
  });

  async function load() {
    const done = service.load();
    http.expectOne('/api/themes').flush([theme('light', 'light', '#111111'), theme('dark', 'dark', '#222222')]);
    http.expectOne('/api/themes/schema').flush({ colorTokens: ['primary', 'surface'], fonts: [{ id: 'serif', label: 'Serif', stack: 'Georgia, serif' }], radius: { min: 0, max: 28 }, modes: ['light', 'dark'] });
    await done;
  }

  it('applies the server tokens as CSS variables', async () => {
    await load();
    const root = document.documentElement;
    expect(['#111111', '#222222']).toContain(root.style.getPropertyValue('--mat-sys-primary'));
    expect(root.style.getPropertyValue('--mat-sys-corner-medium')).toBe('12px');
    expect(root.style.getPropertyValue('--app-font')).toBe('Georgia, serif');
  });

  it('switches to a chosen theme and remembers it in this browser when signed out', async () => {
    await load();
    await service.choose('dark');
    expect(document.documentElement.style.getPropertyValue('--mat-sys-primary')).toBe('#222222');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(localStorage.getItem('eventhub.themeId')).toBe('dark');
  });

  it('keeps a signed-in user\'s choice when the app re-syncs from the user (CI regression)', async () => {
    await load();
    const auth = TestBed.inject(AuthService);
    auth.setUser({ id: 'u1', username: 'viewer', role: 'PARTICIPANT', status: 'ACTIVE', mustChangePassword: false, totpEnabled: false, themeId: null, createdAt: '2026-01-01T00:00:00Z' });

    const done = service.choose('dark');
    // What the app shell does whenever the user changes: re-read the preference from the user.
    service.syncFromUser();
    service.apply();
    expect(service.selectedId()).toBe('dark');
    expect(auth.user()?.themeId).toBe('dark');

    const put = http.expectOne('/api/me/preferences');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ themeId: 'dark' });
    put.flush(null);
    await done;
    expect(document.documentElement.style.getPropertyValue('--mat-sys-primary')).toBe('#222222');
  });

  it('previews unsaved tokens', async () => {
    await load();
    service.apply({ mode: 'light', tokens: { colors: { primary: '#ff8a3d' }, radius: 4, font: 'serif' } });
    expect(document.documentElement.style.getPropertyValue('--mat-sys-primary')).toBe('#ff8a3d');
  });
});
