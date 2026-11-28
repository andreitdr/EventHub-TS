import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { ClientIp, CurrentUser, RequireRole } from '../auth/decorators.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { CategoriesService } from './categories.service.js';

class CategoryDtoIn {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Enter a name.' })
  @Length(2, 40, { message: 'Name must be 2–40 characters.' })
  name: string;
}

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list() {
    return this.categories.list();
  }

  @RequireRole(Role.ADMIN)
  @Post()
  create(@Body() dto: CategoryDtoIn, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.categories.create(dto.name, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Patch(':id')
  rename(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CategoryDtoIn, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.categories.rename(id, dto.name, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.categories.remove(id, user, ip);
  }
}
