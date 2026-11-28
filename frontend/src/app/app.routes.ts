import type { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard, setupDoneGuard, setupPendingGuard } from './core/guards';

export const routes: Routes = [
  { path: 'setup', canActivate: [setupPendingGuard], title: 'Set up EventHub', loadComponent: () => import('./features/setup/setup-page').then((m) => m.SetupPage) },
  {
    path: '',
    canActivateChild: [setupDoneGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'events' },
      { path: 'login', canActivate: [guestGuard], title: 'Sign in', loadComponent: () => import('./features/auth/login-page').then((m) => m.LoginPage) },
      { path: 'register', canActivate: [guestGuard], title: 'Create an account', loadComponent: () => import('./features/auth/register-page').then((m) => m.RegisterPage) },
      { path: 'change-password', title: 'Choose a new password', loadComponent: () => import('./features/auth/change-password-page').then((m) => m.ChangePasswordPage) },
      {
        path: '',
        canActivateChild: [authGuard],
        children: [
          { path: 'events', title: 'Upcoming events', data: { scope: 'upcoming' }, loadComponent: () => import('./features/events/events-page').then((m) => m.EventsPage) },
          { path: 'events/past', title: 'Past events', data: { scope: 'past' }, loadComponent: () => import('./features/events/events-page').then((m) => m.EventsPage) },
          { path: 'my-registrations', title: 'My registrations', data: { scope: 'registered' }, loadComponent: () => import('./features/events/events-page').then((m) => m.EventsPage) },
          { path: 'events/:id', title: 'Event', loadComponent: () => import('./features/events/event-detail-page').then((m) => m.EventDetailPage) },
          { path: 'dashboard', title: 'Dashboard', loadComponent: () => import('./features/dashboard/dashboard-page').then((m) => m.DashboardPage) },
          { path: 'account', title: 'My account', loadComponent: () => import('./features/account/account-page').then((m) => m.AccountPage) },
          {
            path: 'organizer',
            canActivateChild: [roleGuard('ORGANIZER')],
            children: [
              { path: '', pathMatch: 'full', redirectTo: 'events' },
              { path: 'events', title: 'My events', loadComponent: () => import('./features/organizer/my-events-page').then((m) => m.MyEventsPage) },
              { path: 'events/new', title: 'New event', loadComponent: () => import('./features/organizer/event-form-page').then((m) => m.EventFormPage) },
              { path: 'events/:id/edit', title: 'Edit event', loadComponent: () => import('./features/organizer/event-form-page').then((m) => m.EventFormPage) },
              { path: 'events/:id/attendees', title: 'Attendees', loadComponent: () => import('./features/organizer/attendees-page').then((m) => m.AttendeesPage) },
              { path: 'requests', title: 'Organizer requests', loadComponent: () => import('./features/organizer/requests-page').then((m) => m.RequestsPage) },
              { path: 'locations', title: 'Locations', loadComponent: () => import('./features/organizer/locations-page').then((m) => m.LocationsPage) },
            ],
          },
          {
            path: 'admin',
            canActivateChild: [roleGuard('ADMIN')],
            children: [
              { path: '', pathMatch: 'full', redirectTo: 'users' },
              { path: 'users', title: 'Users', loadComponent: () => import('./features/admin/users-page').then((m) => m.UsersPage) },
              { path: 'categories', title: 'Categories', loadComponent: () => import('./features/admin/categories-page').then((m) => m.CategoriesPage) },
              { path: 'themes', title: 'Themes', loadComponent: () => import('./features/admin/themes-page').then((m) => m.ThemesPage) },
              { path: 'audit-log', title: 'Audit log', loadComponent: () => import('./features/admin/audit-page').then((m) => m.AuditPage) },
            ],
          },
          { path: 'forbidden', title: 'Not allowed', loadComponent: () => import('./features/misc/status-page').then((m) => m.ForbiddenPage) },
        ],
      },
      { path: '**', title: 'Page not found', loadComponent: () => import('./features/misc/status-page').then((m) => m.NotFoundPage) },
    ],
  },
];
