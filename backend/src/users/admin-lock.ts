import type { EntityManager } from 'typeorm';
import { Role, UserStatus } from './role.js';
import { User } from './user.entity.js';

/** Serialises every change that could remove an admin, so two admins demoting each other can't both succeed. */
const ADMIN_LOCK = 7_314_002;

export async function lockAdminChanges(m: EntityManager): Promise<void> {
  await m.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_LOCK]);
}

/** Active admins other than `exceptUserId`. Call after lockAdminChanges(), in the same transaction. */
export function countOtherAdmins(m: EntityManager, exceptUserId: string): Promise<number> {
  return m
    .getRepository(User)
    .createQueryBuilder('u')
    .where('u.role = :role AND u.status = :status AND u.id <> :id', { role: Role.ADMIN, status: UserStatus.ACTIVE, id: exceptUserId })
    .getCount();
}
