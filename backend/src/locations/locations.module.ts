import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { EventEntity } from '../events/event.entity.js';
import { Location } from './location.entity.js';
import { LocationsController } from './locations.controller.js';
import { LocationsService } from './locations.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Location, EventEntity]), AuditModule],
  controllers: [LocationsController],
  providers: [LocationsService],
})
export class LocationsModule {}
