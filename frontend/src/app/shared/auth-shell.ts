import { Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * Layout for sign-in, sign-up, password change and setup: a brand panel on wide screens and a focused form
 * column. Pages project their form into it.
 */
@Component({
  selector: 'app-auth-shell',
  imports: [MatIconModule],
  template: `
    <div class="shell" [class.wide]="wide()">
      <aside class="brand-panel" aria-hidden="true">
        <div class="brand"><span class="logo"><mat-icon>celebration</mat-icon></span>EventHub</div>
        <div class="pitch">
          <h2>Find, join and run<br />great events.</h2>
          <ul>
            <li><mat-icon>event_available</mat-icon><span>See what's coming up and grab a spot in one click.</span></li>
            <li><mat-icon>notifications_active</mat-icon><span>Get told the moment an event you joined changes.</span></li>
            <li><mat-icon>verified_user</mat-icon><span>Passkeys and two-step sign-in keep your account safe.</span></li>
          </ul>
        </div>
        <span class="orb one"></span><span class="orb two"></span>
      </aside>

      <main class="form-side">
        <section class="form-wrap" [attr.aria-labelledby]="'auth-title'">
          <div class="brand compact"><span class="logo"><mat-icon aria-hidden="true">celebration</mat-icon></span>EventHub</div>
          <h1 id="auth-title">{{ heading() }}</h1>
          @if (subtitle()) { <p class="subtitle">{{ subtitle() }}</p> }
          <ng-content />
        </section>
      </main>
    </div>
  `,
  styles: `
    .shell { min-height: 100dvh; display: grid; grid-template-columns: minmax(380px, 5fr) 7fr; background: var(--mat-sys-surface); }
    .shell.wide { grid-template-columns: minmax(340px, 4fr) 8fr; }

    .brand-panel {
      position: relative; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between;
      padding: 40px 48px; color: var(--mat-sys-on-primary);
      background: linear-gradient(150deg, var(--mat-sys-primary) 0%, color-mix(in srgb, var(--mat-sys-primary) 55%, var(--mat-sys-tertiary)) 100%);
    }
    /* Dark themes have light primaries; the deeper container colours keep the panel calm. */
    :host-context(html[data-theme='dark']) .brand-panel {
      color: var(--mat-sys-on-primary-container);
      background: linear-gradient(150deg, var(--mat-sys-primary-container) 0%, color-mix(in srgb, var(--mat-sys-primary-container) 60%, var(--mat-sys-tertiary-container)) 100%);
    }
    :host-context(html[data-theme='dark']) .logo { background: color-mix(in srgb, var(--mat-sys-on-primary-container) 14%, transparent); }
    :host-context(html[data-theme='dark']) .orb { background: color-mix(in srgb, var(--mat-sys-on-primary-container) 7%, transparent); }
    .brand { display: flex; align-items: center; gap: 10px; font: var(--mat-sys-title-large); font-weight: 600; letter-spacing: -0.01em; position: relative; z-index: 1; }
    .logo { display: grid; place-items: center; width: 36px; height: 36px; border-radius: var(--mat-sys-corner-medium); background: color-mix(in srgb, var(--mat-sys-on-primary) 18%, transparent); }
    .logo mat-icon { font-size: 22px; width: 22px; height: 22px; }
    .pitch { position: relative; z-index: 1; max-width: 420px; margin-bottom: 8vh; }
    .pitch h2 { font: var(--mat-sys-display-small); font-weight: 600; letter-spacing: -0.02em; margin: 0 0 28px; }
    .pitch ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 16px; }
    .pitch li { display: flex; gap: 12px; align-items: flex-start; font: var(--mat-sys-body-large); opacity: .92; }
    .pitch li mat-icon { flex: none; }
    .orb { position: absolute; border-radius: 50%; filter: blur(2px); background: color-mix(in srgb, var(--mat-sys-on-primary) 10%, transparent); }
    .orb.one { width: 420px; height: 420px; right: -160px; top: -120px; }
    .orb.two { width: 280px; height: 280px; left: -100px; bottom: -110px; }

    .form-side { display: grid; place-items: center; padding: 48px 24px; }
    .form-wrap { width: min(400px, 100%); }
    .shell.wide .form-wrap { width: min(720px, 100%); }
    .brand.compact { display: none; color: var(--mat-sys-primary); margin-bottom: 28px; }
    .brand.compact .logo { background: var(--mat-sys-primary-container); color: var(--mat-sys-on-primary-container); }
    h1 { font: var(--mat-sys-headline-medium); font-weight: 600; letter-spacing: -0.02em; margin: 0 0 6px; }
    .subtitle { margin: 0 0 28px; color: var(--mat-sys-on-surface-variant); font: var(--mat-sys-body-large); }

    @media (max-width: 900px) {
      .shell, .shell.wide { grid-template-columns: 1fr; }
      .brand-panel { display: none; }
      .brand.compact { display: flex; }
      .form-side { place-items: start center; padding-top: 40px; }
    }
  `,
})
export class AuthShell {
  readonly heading = input.required<string>();
  readonly subtitle = input<string>('');
  /** Wider form column, for setup. */
  readonly wide = input(false);
}
