import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Role, UserStatus } from './role.js';
import { User } from './user.entity.js';

/** Lookups shared by several features. Rules about users live in the feature that owns them. */
@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  /** Includes the password hash, for sign-in checks only. */
  findByUsernameWithPassword(username: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.username = :username', { username })
      .getOne();
  }

  findByIdWithPassword(id: string): Promise<User | null> {
    return this.users.createQueryBuilder('u').addSelect('u.passwordHash').where('u.id = :id', { id }).getOne();
  }

  async usernameExists(username: string): Promise<boolean> {
    return this.users.exists({ where: { username } });
  }

  /** Active users with at least the given role, e.g. everyone who can approve organizer requests. */
  async activeIdsWithRole(roles: Role[]): Promise<string[]> {
    const rows = await this.users.find({ select: { id: true }, where: { role: In(roles), status: UserStatus.ACTIVE } });
    return rows.map((r) => r.id);
  }
}
