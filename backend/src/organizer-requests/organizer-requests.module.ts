import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OrganizerRequest } from './organizer-request.entity.js';
import { OrganizerRequestsController } from './organizer-requests.controller.js';
import { OrganizerRequestsService } from './organizer-requests.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([OrganizerRequest]), AuditModule, NotificationsModule],
  controllers: [OrganizerRequestsController],
  providers: [OrganizerRequestsService],
})
export class OrganizerRequestsModule {}
