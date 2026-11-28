import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEntity } from '../events/event.entity.js';
import { User } from '../users/user.entity.js';
import { CalendarController } from './calendar.controller.js';
import { CalendarService } from './calendar.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([EventEntity, User])],
  controllers: [CalendarController],
  providers: [CalendarService],
})
export class CalendarModule {}
