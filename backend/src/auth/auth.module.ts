import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { User } from '../users/user.entity.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { PasswordsService } from './passwords.service.js';
import { SessionEventsModule } from './session-events.module.js';
import { Session } from './session.entity.js';
import { SessionsService } from './sessions.service.js';

/**
 * Sign-up, sign-in, sessions and the global AuthGuard. Second factors live in MfaModule and PasskeysModule,
 * which use SessionsService to finish a sign-in.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Session, User]), UsersModule, AuditModule, NotificationsModule, SessionEventsModule],
  controllers: [AuthController],
  providers: [AuthService, PasswordsService, SessionsService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [PasswordsService, SessionsService],
})
export class AuthModule {}
