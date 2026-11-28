import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsEnum, IsOptional } from 'class-validator';
import { ClientIp, CurrentUser, RequireRole } from '../auth/decorators.js';
import { PageQueryDto } from '../common/pagination.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { OrganizerRequestStatus } from './organizer-request.entity.js';
import { OrganizerRequestsService } from './organizer-requests.service.js';

class ListRequestsQueryDto extends PageQueryDto {
  @IsOptional() @IsEnum(OrganizerRequestStatus) status: OrganizerRequestStatus = OrganizerRequestStatus.PENDING;
}

/** Organizers and admins decide on new organizer accounts. */
@RequireRole(Role.ORGANIZER)
@Controller('organizer-requests')
export class OrganizerRequestsController {
  constructor(private readonly requests: OrganizerRequestsService) {}

  @Get()
  list(@Query() query: ListRequestsQueryDto) {
    return this.requests.list(query.status, query.page, query.pageSize);
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.requests.approve(id, user, ip);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.requests.reject(id, user, ip);
  }
}
