import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AccountModule } from './account/account.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CalendarModule } from './calendar/calendar.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { EventsModule } from './events/events.module.js';
import { LocationsModule } from './locations/locations.module.js';
import { MfaModule } from './mfa/mfa.module.js';
import { PasskeysModule } from './passkeys/passkeys.module.js';
import { RegistrationsModule } from './registrations/registrations.module.js';
import { AppConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrganizerRequestsModule } from './organizer-requests/organizer-requests.module.js';
import { SetupModule } from './setup/setup.module.js';
import { ThemesModule } from './themes/themes.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    ScheduleModule.forRoot(),
    // A generous default for every route; sign-in, sign-up and uploads set stricter limits.
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }] }),
    HealthModule,
    UsersModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    SetupModule,
    ThemesModule,
    OrganizerRequestsModule,
    MfaModule,
    PasskeysModule,
    LocationsModule,
    CategoriesModule,
    EventsModule,
    RegistrationsModule,
    DashboardModule,
    CalendarModule,
    AdminModule,
    AccountModule,
  ],
  // The throttler runs before the AuthGuard (registered in AuthModule), so floods are cut off cheaply.
  // `useExisting` lets tests replace the throttler with .overrideProvider(ThrottlerGuard).
  providers: [ThrottlerGuard, { provide: APP_GUARD, useExisting: ThrottlerGuard }],
})
export class AppModule {}
