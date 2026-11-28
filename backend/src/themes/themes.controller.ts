import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsObject, IsString, IsUUID, Length, ValidateIf } from 'class-validator';
import { ClientIp, CurrentUser, Public, RequireRole } from '../auth/decorators.js';
import { OptionalField } from '../common/validation.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import type { ThemeMode } from './theme.entity.js';
import { ThemesService } from './themes.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class CreateThemeDto {
  @Transform(trim) @IsString() @Length(2, 40, { message: 'Name must be 2–40 characters.' }) name: string;
  @IsIn(['light', 'dark'], { message: 'Mode must be light or dark.' }) mode: ThemeMode;
  @IsObject({ message: 'Theme values are missing.' }) tokens: Record<string, unknown>;
}

class UpdateThemeDto {
  @OptionalField() @Transform(trim) @IsString() @Length(2, 40, { message: 'Name must be 2–40 characters.' }) name?: string;
  @OptionalField() @IsIn(['light', 'dark'], { message: 'Mode must be light or dark.' }) mode?: ThemeMode;
  @OptionalField() @IsObject() tokens?: Record<string, unknown>;
}

class PreferenceDto {
  /** null follows the device's light/dark setting. */
  @ValidateIf((_, v) => v !== null) @IsUUID('4', { message: 'Unknown theme.' }) themeId: string | null;
}

@Controller('themes')
export class ThemesController {
  constructor(private readonly themes: ThemesService) {}

  /** Public: the sign-in page is themed too. */
  @Public()
  @Get()
  list() {
    return this.themes.list();
  }

  @Public()
  @Get('schema')
  schema() {
    return this.themes.schema();
  }

  @RequireRole(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateThemeDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.themes.create(dto, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateThemeDto, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.themes.update(id, dto, user, ip);
  }

  @RequireRole(Role.ADMIN)
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User, @ClientIp() ip: string | null) {
    return this.themes.remove(id, user, ip);
  }
}

@Controller('me/preferences')
export class PreferencesController {
  constructor(private readonly themes: ThemesService) {}

  @Put()
  @HttpCode(204)
  async set(@Body() dto: PreferenceDto, @CurrentUser() user: User) {
    await this.themes.setPreference(user.id, dto.themeId);
  }
}
