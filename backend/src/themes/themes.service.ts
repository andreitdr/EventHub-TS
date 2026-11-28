import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuditActor } from '../audit/audit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { fieldConflict } from '../common/validation.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { User } from '../users/user.entity.js';
import {
  COLOR_TOKENS,
  contrastWarnings,
  FONT_CHOICES,
  RADIUS_RANGE,
  type ThemeTokens,
  validateThemeTokens,
} from './theme-tokens.js';
import { Theme, type ThemeMode } from './theme.entity.js';

export interface ThemeDto {
  id: string;
  name: string;
  mode: ThemeMode;
  isBuiltin: boolean;
  tokens: ThemeTokens;
  updatedAt: string;
}

export interface ThemeInput {
  name: string;
  mode: ThemeMode;
  tokens: unknown;
}

@Injectable()
export class ThemesService {
  constructor(
    @InjectRepository(Theme) private readonly themes: Repository<Theme>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Everything the editor needs to build its form; nothing about tokens is hard-coded on the client. */
  schema() {
    return { colorTokens: COLOR_TOKENS, fonts: FONT_CHOICES, radius: RADIUS_RANGE, modes: ['light', 'dark'] };
  }

  async list(): Promise<ThemeDto[]> {
    const rows = await this.themes.find({ order: { isBuiltin: 'DESC', name: 'ASC' } });
    return rows.map(toDto);
  }

  async create(input: ThemeInput, actor: AuditActor, ip: string | null) {
    const tokens = this.checkTokens(input.tokens);
    let theme: Theme;
    try {
      theme = await this.themes.save(this.themes.create({ name: input.name, mode: input.mode, tokens, isBuiltin: false }));
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'A theme with this name already exists.');
      throw e;
    }
    await this.audit.record({ actor, action: 'theme.created', targetType: 'theme', targetId: theme.id, metadata: { name: theme.name }, ip });
    this.notifications.broadcast('themes-changed', { themeId: theme.id });
    return { theme: toDto(theme), warnings: contrastWarnings(tokens.colors) };
  }

  async update(id: string, input: Partial<ThemeInput>, actor: AuditActor, ip: string | null) {
    const theme = await this.themes.findOneBy({ id });
    if (!theme) throw new NotFoundException('Theme not found.');
    const changes: Partial<Theme> = {};
    if (input.tokens !== undefined) changes.tokens = this.checkTokens(input.tokens);
    if (input.mode !== undefined) changes.mode = input.mode;
    if (input.name !== undefined && input.name !== theme.name) {
      if (theme.isBuiltin) throw new ConflictException('Built-in themes keep their name.');
      changes.name = input.name;
    }
    try {
      if (Object.keys(changes).length) await this.themes.update({ id }, changes);
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'A theme with this name already exists.');
      throw e;
    }
    const updated = await this.themes.findOneByOrFail({ id });
    await this.audit.record({ actor, action: 'theme.updated', targetType: 'theme', targetId: id, metadata: { name: updated.name }, ip });
    this.notifications.broadcast('themes-changed', { themeId: id });
    return { theme: toDto(updated), warnings: contrastWarnings(updated.tokens.colors) };
  }

  async remove(id: string, actor: AuditActor, ip: string | null): Promise<void> {
    const theme = await this.themes.findOneBy({ id });
    if (!theme) throw new NotFoundException('Theme not found.');
    if (theme.isBuiltin) throw new ConflictException('Built-in themes cannot be deleted.');
    await this.themes.delete({ id });
    await this.audit.record({ actor, action: 'theme.deleted', targetType: 'theme', targetId: id, metadata: { name: theme.name }, ip });
    this.notifications.broadcast('themes-changed', { themeId: id });
  }

  /** null = follow the system light/dark setting. */
  async setPreference(userId: string, themeId: string | null): Promise<void> {
    if (themeId && !(await this.themes.existsBy({ id: themeId }))) throw new NotFoundException('Theme not found.');
    await this.users.update({ id: userId }, { themeId });
  }

  private checkTokens(tokens: unknown): ThemeTokens {
    const errors = validateThemeTokens(tokens);
    if (errors.length) {
      throw new BadRequestException({
        message: 'Some theme values are not valid.',
        details: errors.map((message) => ({ field: 'tokens', message })),
      });
    }
    return tokens as ThemeTokens;
  }
}

function toDto(t: Theme): ThemeDto {
  return { id: t.id, name: t.name, mode: t.mode, isBuiltin: t.isBuiltin, tokens: t.tokens, updatedAt: t.updatedAt.toISOString() };
}
