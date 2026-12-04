/** Shapes returned by the EventHub API. Kept in one place so every feature reads the same contract. */

export type Role = 'PARTICIPANT' | 'ORGANIZER' | 'ADMIN';
export type UserStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'REJECTED' | 'DELETED';

export interface User {
  id: string;
  username: string;
  role: Role;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  themeId: string | null;
  createdAt: string;
}

export interface UserSummary {
  id: string;
  username: string;
}

export interface MeResponse {
  authenticated: boolean;
  mfaPending: boolean;
  user: User | null;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface FieldError {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details: FieldError[];
  code?: string;
}

/** `database`: no database configured yet. `accounts`: database ready, no admin yet. */
export type SetupStage = 'database' | 'accounts' | 'done';

export interface SetupStatus {
  setupRequired: boolean;
  stage: SetupStage;
  database: { connected: boolean; version: string; migrationsApplied: number } | null;
}

export type SslMode = 'disable' | 'require' | 'verify-full';

/** A PostgreSQL server the setup page found. */
export interface DiscoveredServer {
  host: string;
  port: number;
  label: string;
  ssl: boolean;
  /** The bundled server: the backend signs in to it without a password. */
  bundled: boolean;
}

export interface DatabaseProblem {
  field: string | null;
  message: string;
}

/** Dry-run result of a database connection on the setup page. */
export interface DatabaseReport {
  version: string;
  canProvision: boolean | null;
  existingInstall: { admins: number } | null;
  problems: DatabaseProblem[];
  warnings: string[];
}

export type EventStatus = 'upcoming' | 'running' | 'past';
export type RegistrationBlock = 'OWNER' | 'STARTED' | 'FULL' | 'REGISTERED' | null;

export interface EventItem {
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
  owner: UserSummary;
  coverUrl: string | null;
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

export interface EventListOptions {
  scopes: string[];
  sorts: Array<{ value: string; label: string }>;
  pageSizes: number[];
}

export interface Location {
  id: string;
  name: string;
  address: string | null;
  maxCapacity: number | null;
  archived: boolean;
}

export interface Category {
  id: string;
  name: string;
  eventCount: number;
}

export interface Attendee {
  userId: string;
  username: string;
  registeredAt: string;
}

export interface EventStatsRow {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: EventStatus;
  location: string;
  owner: UserSummary;
  capacity: number;
  registrationCount: number;
  fillRate: number;
}

export interface RegistrationStats {
  summary: { events: number; registrations: number; capacity: number; fillRate: number };
  page: Page<EventStatsRow>;
}

export interface AppNotification {
  id: string;
  type: string;
  message: string;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface OrganizerRequest {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  user: UserSummary;
  createdAt: string;
  decidedAt: string | null;
}

export interface ThemeTokens {
  colors: Record<string, string>;
  radius: number;
  font: string;
}

export interface Theme {
  id: string;
  name: string;
  mode: 'light' | 'dark';
  isBuiltin: boolean;
  tokens: ThemeTokens;
  updatedAt: string;
}

export interface ThemeSchema {
  colorTokens: string[];
  fonts: Array<{ id: string; label: string; stack: string }>;
  radius: { min: number; max: number };
  modes: Array<'light' | 'dark'>;
}

export interface AdminUser {
  id: string;
  username: string;
  role: Role;
  status: UserStatus;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  passkeyCount: number;
  ownedEventCount: number;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorLabel: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

export interface Passkey {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}
