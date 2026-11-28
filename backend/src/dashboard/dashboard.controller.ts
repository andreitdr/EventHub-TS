import { Controller, Get, Query } from '@nestjs/common';
import { IsIn, IsOptional } from 'class-validator';
import { CurrentUser } from '../auth/decorators.js';
import { PageQueryDto } from '../common/pagination.js';
import { hasRole, Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { DashboardService, type StatsScope } from './dashboard.service.js';

class StatsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['upcoming', 'running', 'past', 'all']) scope: StatsScope = 'upcoming';

  /** "mine": only events I organize. "all": every event (counts are public; names are not). */
  @IsOptional() @IsIn(['mine', 'all']) owner?: 'mine' | 'all';
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('running')
  running(@CurrentUser() user: User) {
    return this.dashboard.running(user);
  }

  @Get('registrations')
  registrations(@CurrentUser() user: User, @Query() q: StatsQueryDto) {
    // Organizers see their own events by default; participants can only see all events.
    const isOrganizer = hasRole(user.role, Role.ORGANIZER);
    const owner = q.owner ?? (isOrganizer ? 'mine' : 'all');
    const ownerId = owner === 'mine' && isOrganizer ? user.id : null;
    return this.dashboard.registrations({ scope: q.scope, ownerId, page: q.page, pageSize: q.pageSize });
  }
}
