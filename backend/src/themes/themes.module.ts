import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { User } from '../users/user.entity.js';
import { Theme } from './theme.entity.js';
import { PreferencesController, ThemesController } from './themes.controller.js';
import { ThemesService } from './themes.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Theme, User]), NotificationsModule, AuditModule],
  controllers: [ThemesController, PreferencesController],
  providers: [ThemesService],
})
export class ThemesModule {}
