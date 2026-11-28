import type { UserSummaryDto } from '../users/user.dto.js';

export type EventStatus = 'upcoming' | 'running' | 'past';

/** Why the current user can't register, when they can't. */
export type RegistrationBlock = 'OWNER' | 'STARTED' | 'FULL' | 'REGISTERED' | null;

export interface EventDto {
  id: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  status: EventStatus;
  location: { id: string; name: string; address: string | null };
  category: { id: string; name: string } | null;
  tags: string[];
  capacity: number;
  registrationCount: number;
  spotsLeft: number;
  owner: UserSummaryDto;
  coverUrl: string | null;
  /** For the user asking. */
  viewer: {
    isOwner: boolean;
    isRegistered: boolean;
    canEdit: boolean;
    canRegister: boolean;
    registrationBlock: RegistrationBlock;
  };
  createdAt: string;
  updatedAt: string;
}

export function eventStatus(startsAt: Date, endsAt: Date, now = new Date()): EventStatus {
  if (startsAt > now) return 'upcoming';
  if (endsAt > now) return 'running';
  return 'past';
}
