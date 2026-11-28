import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DARK_THEME, LIGHT_THEME } from '../../themes/theme-tokens.js';

/**
 * The initial schema. Business rules that must hold under concurrent requests live here as constraints:
 * unique usernames, one registration per user and event, and no overlapping events at one location.
 */
export class InitialSchema1764340000000 implements MigrationInterface {
  name = 'InitialSchema1764340000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS citext`);
    await q.query(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

    await q.query(`CREATE TYPE user_role AS ENUM ('PARTICIPANT', 'ORGANIZER', 'ADMIN')`);
    await q.query(`CREATE TYPE user_status AS ENUM ('ACTIVE', 'PENDING_APPROVAL', 'REJECTED', 'DELETED')`);
    await q.query(`CREATE TYPE organizer_request_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED')`);

    await q.query(`
      CREATE TABLE themes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name citext NOT NULL UNIQUE,
        mode varchar(5) NOT NULL CHECK (mode IN ('light', 'dark')),
        is_builtin boolean NOT NULL DEFAULT false,
        tokens jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        username citext NOT NULL UNIQUE,
        password_hash text NOT NULL,
        role user_role NOT NULL DEFAULT 'PARTICIPANT',
        status user_status NOT NULL DEFAULT 'ACTIVE',
        must_change_password boolean NOT NULL DEFAULT false,
        totp_secret_enc text,
        totp_enabled boolean NOT NULL DEFAULT false,
        totp_last_step bigint,
        theme_id uuid REFERENCES themes(id) ON DELETE SET NULL,
        calendar_feed_token_hash char(64) UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX users_role_idx ON users (role)`);

    await q.query(`
      CREATE TABLE sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash char(64) NOT NULL UNIQUE,
        mfa_pending boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        ip text,
        user_agent text
      )`);
    await q.query(`CREATE INDEX sessions_user_id_idx ON sessions (user_id)`);
    await q.query(`CREATE INDEX sessions_expires_at_idx ON sessions (expires_at)`);

    await q.query(`
      CREATE TABLE recovery_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code_hash char(64) NOT NULL,
        used_at timestamptz
      )`);
    await q.query(`CREATE INDEX recovery_codes_user_id_idx ON recovery_codes (user_id)`);

    await q.query(`
      CREATE TABLE passkeys (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        credential_id text NOT NULL UNIQUE,
        public_key bytea NOT NULL,
        counter bigint NOT NULL DEFAULT 0,
        transports text[] NOT NULL DEFAULT '{}',
        device_type varchar(32) NOT NULL,
        backed_up boolean NOT NULL DEFAULT false,
        name varchar(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz
      )`);
    await q.query(`CREATE INDEX passkeys_user_id_idx ON passkeys (user_id)`);

    await q.query(`
      CREATE TABLE webauthn_challenges (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid REFERENCES users(id) ON DELETE CASCADE,
        type varchar(16) NOT NULL CHECK (type IN ('registration', 'authentication')),
        challenge text NOT NULL,
        expires_at timestamptz NOT NULL
      )`);

    await q.query(`
      CREATE TABLE organizer_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        status organizer_request_status NOT NULL DEFAULT 'PENDING',
        decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
        decided_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX organizer_requests_status_idx ON organizer_requests (status)`);

    await q.query(`
      CREATE TABLE locations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name citext NOT NULL UNIQUE,
        address varchar(300),
        max_capacity int CHECK (max_capacity IS NULL OR max_capacity > 0),
        archived_at timestamptz,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE categories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name citext NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        title varchar(120) NOT NULL,
        description text NOT NULL,
        starts_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL,
        location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
        category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
        capacity int NOT NULL,
        cover_image bytea,
        cover_updated_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT events_time_order CHECK (ends_at > starts_at),
        CONSTRAINT events_capacity_positive CHECK (capacity > 0),
        CONSTRAINT events_no_overlap EXCLUDE USING gist (
          location_id WITH =,
          tstzrange(starts_at, ends_at, '[)') WITH &&
        )
      )`);
    await q.query(`CREATE INDEX events_owner_id_idx ON events (owner_id)`);
    await q.query(`CREATE INDEX events_starts_at_idx ON events (starts_at)`);
    await q.query(`CREATE INDEX events_ends_at_idx ON events (ends_at)`);
    await q.query(`CREATE INDEX events_category_id_idx ON events (category_id)`);

    await q.query(`
      CREATE TABLE event_tags (
        event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        tag varchar(30) NOT NULL,
        PRIMARY KEY (event_id, tag)
      )`);
    await q.query(`CREATE INDEX event_tags_tag_idx ON event_tags (tag)`);

    await q.query(`
      CREATE TABLE registrations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT registrations_event_user_unique UNIQUE (event_id, user_id)
      )`);
    await q.query(`CREATE INDEX registrations_user_id_idx ON registrations (user_id)`);

    await q.query(`
      CREATE TABLE notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type varchar(50) NOT NULL,
        message varchar(500) NOT NULL,
        payload jsonb NOT NULL DEFAULT '{}',
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC)`);

    await q.query(`
      CREATE TABLE audit_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
        actor_label varchar(80) NOT NULL,
        action varchar(60) NOT NULL,
        target_type varchar(30),
        target_id text,
        metadata jsonb NOT NULL DEFAULT '{}',
        ip text,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX audit_log_created_at_idx ON audit_log (created_at DESC)`);
    await q.query(`CREATE INDEX audit_log_actor_id_idx ON audit_log (actor_id)`);
    await q.query(`CREATE INDEX audit_log_target_id_idx ON audit_log (target_id)`);

    await q.query(`INSERT INTO themes (name, mode, is_builtin, tokens) VALUES ($1, 'light', true, $2), ($3, 'dark', true, $4)`, [
      'Light',
      JSON.stringify(LIGHT_THEME),
      'Dark',
      JSON.stringify(DARK_THEME),
    ]);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'audit_log',
      'notifications',
      'registrations',
      'event_tags',
      'events',
      'categories',
      'locations',
      'organizer_requests',
      'webauthn_challenges',
      'passkeys',
      'recovery_codes',
      'sessions',
      'users',
      'themes',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
    await q.query(`DROP TYPE IF EXISTS organizer_request_status`);
    await q.query(`DROP TYPE IF EXISTS user_status`);
    await q.query(`DROP TYPE IF EXISTS user_role`);
  }
}
