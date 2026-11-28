import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service.js';
import { ClientIp, CurrentUser, RequireRole } from '../auth/decorators.js';
import { PageQueryDto } from '../common/pagination.js';
import { Role, UserStatus } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { AdminService } from './admin.service.js';

class UsersQueryDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(30) q?: string;
  @IsOptional() @IsEnum(Role) role?: Role;
  @IsOptional() @IsEnum(UserStatus) status?: UserStatus;
}

class ChangeRoleDto {
  @IsEnum(Role, { message: 'Choose Participant, Organizer or Admin.' }) role: Role;
}

class ResetPasswordDto {
  @IsOptional() @IsBoolean() resetMfa?: boolean;
}

class TransferEventsDto {
  @IsUUID('4', { message: 'Choose who receives the events.' }) toUserId: string;
}

class AuditQueryDto extends PageQueryDto {
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(60) action?: string;
}

@RequireRole(Role.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly audit: AuditService,
  ) {}

  @Get('users')
  users(@Query() q: UsersQueryDto) {
    return this.admin.listUsers(q);
  }

  @Patch('users/:id/role')
  @HttpCode(204)
  changeRole(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeRoleDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.admin.changeRole(id, dto.role, user, ip);
  }

  @Post('users/:id/activate')
  @HttpCode(204)
  activate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.admin.activateAsParticipant(id, user, ip);
  }

  @Post('users/:id/reset-password')
  @HttpCode(200)
  resetPassword(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResetPasswordDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.admin.resetPassword(id, !!dto.resetMfa, user, ip);
  }

  @Post('users/:id/transfer-events')
  @HttpCode(200)
  async transferEvents(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TransferEventsDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return { transferred: await this.admin.transferEvents(id, dto.toUserId, user, ip) };
  }

  @Get('audit-log')
  auditLog(@Query() q: AuditQueryDto) {
    return this.audit.list(q);
  }

  @Get('audit-log/actions')
  auditActions() {
    return this.audit.distinctActions();
  }
}
