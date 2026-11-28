import { Controller, Get, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Repository } from 'typeorm';
import { RequireRole } from '../auth/decorators.js';
import { likePattern } from '../common/pagination.js';
import { ALL_ROLES, Role, UserStatus } from './role.js';
import { User } from './user.entity.js';

class OrganizerSearchDto {
  @IsOptional() @IsString() @MaxLength(30) q?: string;
}

@Controller('users')
export class UsersController {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  /** Roles, served so the client hard-codes nothing. */
  @Get('roles')
  roles() {
    return ALL_ROLES;
  }

  /** Active organizers and admins: who an event can be handed to. */
  @RequireRole(Role.ORGANIZER)
  @Get('organizers')
  async organizers(@Query() query: OrganizerSearchDto) {
    const qb = this.users
      .createQueryBuilder('u')
      .select(['u.id', 'u.username', 'u.role'])
      .where('u.role IN (:...roles) AND u.status = :status', { roles: [Role.ORGANIZER, Role.ADMIN], status: UserStatus.ACTIVE })
      .orderBy('u.username', 'ASC')
      .limit(20);
    if (query.q) qb.andWhere('u.username ILIKE :q', { q: likePattern(query.q) });
    return (await qb.getMany()).map((u) => ({ id: u.id, username: u.username, role: u.role }));
  }
}
