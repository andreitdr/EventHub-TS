import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from './core/auth.service';
import { NotificationsService } from './core/notifications.service';
import { ThemeService } from './core/theme.service';
import { ToastService } from './core/toast.service';
import { NotificationsPanel } from './layout/notifications-panel';

interface NavLink {
  path: string;
  label: string;
  icon: string;
  exact?: boolean;
}

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatSidenavModule,
    MatBadgeModule,
    MatListModule,
    MatDividerModule,
    MatTooltipModule,
    NotificationsPanel,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly notifications = inject(NotificationsService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly panelOpen = signal(false);
  protected readonly navOpen = signal(false);
  protected readonly isHandset = toSignal(inject(BreakpointObserver).observe('(max-width: 1199px)').pipe(map((r) => r.matches)), {
    initialValue: false,
  });
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** Sign-in, sign-up and setup are full-screen pages without the app chrome. */
  protected readonly bare = computed(() => !this.auth.authenticated() || /^\/(setup|login|register|change-password)/.test(this.url()));

  protected readonly links = computed<NavLink[]>(() => {
    const links: NavLink[] = [
      { path: '/events', label: 'Events', icon: 'event', exact: true },
      { path: '/dashboard', label: 'Dashboard', icon: 'monitoring' },
      { path: '/my-registrations', label: 'My registrations', icon: 'confirmation_number' },
    ];
    if (this.auth.isOrganizer()) {
      links.push(
        { path: '/organizer/events', label: 'My events', icon: 'edit_calendar' },
        { path: '/organizer/requests', label: 'Requests', icon: 'how_to_reg' },
        { path: '/organizer/locations', label: 'Locations', icon: 'location_on' },
      );
    }
    if (this.auth.isAdmin()) links.push({ path: '/admin/users', label: 'Admin', icon: 'admin_panel_settings' });
    return links;
  });

  constructor() {
    // Re-apply the theme when the signed-in user (and so their preference) changes. Only the user is
    // tracked: if this also tracked the selected theme, picking one would re-run it and reset the choice.
    effect(() => {
      this.auth.user();
      untracked(() => {
        this.theme.syncFromUser();
        this.theme.apply();
      });
    });
    const sub = this.notifications.arrived.subscribe((n) => this.toast.info(n.message));
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => this.navOpen.set(false));
  }

  protected async logout() {
    this.notifications.stop();
    await this.auth.logout();
    await this.router.navigate(['/login']);
  }

  protected roleLabel(): string {
    const role = this.auth.user()?.role;
    return role === 'ADMIN' ? 'Admin' : role === 'ORGANIZER' ? 'Organizer' : 'Participant';
  }
}
