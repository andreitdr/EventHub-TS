export enum Role {
  PARTICIPANT = 'PARTICIPANT',
  ORGANIZER = 'ORGANIZER',
  ADMIN = 'ADMIN',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  REJECTED = 'REJECTED',
  DELETED = 'DELETED',
}

/** Roles nest: an admin can do everything an organizer can, and an organizer everything a participant can. */
const RANK: Record<Role, number> = {
  [Role.PARTICIPANT]: 0,
  [Role.ORGANIZER]: 1,
  [Role.ADMIN]: 2,
};

export function hasRole(actual: Role, required: Role): boolean {
  return RANK[actual] >= RANK[required];
}

export const ALL_ROLES = Object.values(Role);
