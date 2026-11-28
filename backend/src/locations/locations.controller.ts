import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ClientIp, CurrentUser, RequireRole } from '../auth/decorators.js';
import { OptionalField } from '../common/validation.js';
import { hasRole, Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { LocationsService } from './locations.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

class LocationQueryDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() includeArchived?: boolean;
}

class CreateLocationDto {
  @Transform(trim) @IsString({ message: 'Enter a name.' }) @Length(2, 100, { message: 'Name must be 2–100 characters.' })
  name: string;

  @OptionalField() @Transform(emptyToNull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(300, { message: 'Address must be at most 300 characters.' })
  address?: string | null;

  @OptionalField() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt({ message: 'Capacity must be a whole number.' }) @Min(1, { message: 'Capacity must be at least 1.' }) @Max(100_000, { message: 'Capacity must be at most 100000.' })
  maxCapacity?: number | null;
}

class UpdateLocationDto {
  @OptionalField() @Transform(trim) @IsString() @Length(2, 100, { message: 'Name must be 2–100 characters.' })
  name?: string;

  @OptionalField() @Transform(emptyToNull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(300, { message: 'Address must be at most 300 characters.' })
  address?: string | null;

  @OptionalField() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt({ message: 'Capacity must be a whole number.' }) @Min(1, { message: 'Capacity must be at least 1.' }) @Max(100_000, { message: 'Capacity must be at most 100000.' })
  maxCapacity?: number | null;
}

@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  list(@Query() query: LocationQueryDto, @CurrentUser() user: User) {
    // Archived locations are only interesting to the people who manage them.
    const includeArchived = !!query.includeArchived && hasRole(user.role, Role.ORGANIZER);
    return this.locations.list({ q: query.q, includeArchived });
  }

  /** Organizers and admins can add locations, e.g. straight from the event form. */
  @RequireRole(Role.ORGANIZER)
  @Post()
  create(@Body() dto: CreateLocationDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.locations.create(dto, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLocationDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.locations.update(id, dto, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Post(':id/archive')
  @HttpCode(200)
  archive(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.locations.setArchived(id, true, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.locations.setArchived(id, false, user, ip);
  }
}
