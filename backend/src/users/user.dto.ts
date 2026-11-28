import type { Role, UserStatus } from './role.js';
import type { User } from './user.entity.js';

/** What the API returns about a user. Never includes hashes or secrets. */
export interface UserDto {
  id: string;
  username: string;
  role: Role;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  themeId: string | null;
  createdAt: string;
}

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    totpEnabled: user.totpEnabled,
    themeId: user.themeId,
    createdAt: user.createdAt.toISOString(),
  };
}

/** Minimal public view of another user (e.g. an event owner or attendee). */
export interface UserSummaryDto {
  id: string;
  username: string;
}

export function toUserSummary(user: Pick<User, 'id' | 'username' | 'status'>): UserSummaryDto {
  return { id: user.id, username: user.status === 'DELETED' ? 'Deleted user' : user.username };
}
