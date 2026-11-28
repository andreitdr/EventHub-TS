import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { Registration } from '../registrations/registration.entity.js';
import { EventCoverService } from './event-cover.service.js';
import { EventTag } from './event-tag.entity.js';
import { EventEntity } from './event.entity.js';
import { EventsController } from './events.controller.js';
import { EventsQueryService } from './events-query.service.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([EventEntity, EventTag, Registration]), AuditModule, NotificationsModule],
  controllers: [EventsController],
  providers: [EventsService, EventsQueryService, EventCoverService],
  exports: [EventsService, EventsQueryService],
})
export class EventsModule {}
