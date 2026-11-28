import { AuditLog } from '../audit/audit-log.entity.js';
import { Session } from '../auth/session.entity.js';
import { Category } from '../categories/category.entity.js';
import { EventTag } from '../events/event-tag.entity.js';
import { EventEntity } from '../events/event.entity.js';
import { Location } from '../locations/location.entity.js';
import { RecoveryCode } from '../mfa/recovery-code.entity.js';
import { Notification } from '../notifications/notification.entity.js';
import { OrganizerRequest } from '../organizer-requests/organizer-request.entity.js';
import { Passkey } from '../passkeys/passkey.entity.js';
import { WebauthnChallenge } from '../passkeys/webauthn-challenge.entity.js';
import { Registration } from '../registrations/registration.entity.js';
import { Theme } from '../themes/theme.entity.js';
import { User } from '../users/user.entity.js';
import { InitialSchema1764340000000 } from './migrations/1764340000000-initial-schema.js';

/** Listed explicitly: glob patterns don't work reliably with ESM builds. */
export const ENTITIES = [
  AuditLog,
  Session,
  Category,
  EventEntity,
  EventTag,
  Location,
  RecoveryCode,
  Notification,
  OrganizerRequest,
  Passkey,
  WebauthnChallenge,
  Registration,
  Theme,
  User,
];

export const MIGRATIONS = [InitialSchema1764340000000];
