import { SSL_MODES, type DbConfig, type SslMode, type StoredConfig } from './config-store.js';

/**
 * Typed, validated application configuration.
 * Read once at startup from the environment and the config file written by the setup page (the environment wins).
 * The app refuses to start when something is missing or invalid.
 */
export interface AppConfig {
  nodeEnv: string;
  port: number;
  /** null until the setup page has configured a database (the app then starts in setup mode). */
  db: DbConfig | null;
  /** Where the database settings came from: env vars (DB_HOST, ...) or the config file. */
  dbSource: 'env' | 'file' | null;
  /** 32-byte key used to encrypt TOTP secrets at rest. */
  mfaEncryptionKey: Buffer;
  /** One-time setup token from SETUP_TOKEN or the config file, or null to generate one. */
  setupToken: string | null;
  appOrigin: string;
  webauthn: { rpId: string; rpName: string };
  cookieSecure: boolean;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env, stored: StoredConfig = { version: 1 }): AppConfig {
  const errors: string[] = [];

  const required = (key: string): string => {
    const value = env[key]?.trim();
    if (!value) errors.push(`${key} is required`);
    return value ?? '';
  };
  const int = (key: string, fallback: number): number => {
    const raw = env[key]?.trim();
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0 || value > 65535) errors.push(`${key} must be a port number`);
    return value;
  };

  const keyRaw = env.MFA_ENCRYPTION_KEY?.trim() || stored.secrets?.mfaEncryptionKey || '';
  if (!keyRaw) errors.push('MFA_ENCRYPTION_KEY is required');
  const mfaEncryptionKey = Buffer.from(keyRaw, 'base64');
  if (keyRaw && mfaEncryptionKey.length !== 32) {
    errors.push('MFA_ENCRYPTION_KEY must be 32 bytes encoded as base64 (openssl rand -base64 32)');
  }

  const setupToken = env.SETUP_TOKEN?.trim() || stored.setup?.token || null;
  if (setupToken && setupToken.length < 16) errors.push('SETUP_TOKEN must be at least 16 characters');

  const appOrigin = (env.APP_ORIGIN?.trim() || 'http://localhost:8080').replace(/\/$/, '');
  try {
    new URL(appOrigin);
  } catch {
    errors.push('APP_ORIGIN must be a URL such as http://localhost:8080');
  }

  // DB_HOST in the environment means "configured by env" (tests, CI, scripts/dev-backend.sh): the rest is required.
  let db: DbConfig | null = null;
  let dbSource: AppConfig['dbSource'] = null;
  if (env.DB_HOST?.trim()) {
    const ssl = (env.DB_SSL?.trim() || 'disable') as SslMode;
    if (!SSL_MODES.includes(ssl)) errors.push(`DB_SSL must be one of ${SSL_MODES.join(', ')}`);
    db = {
      host: required('DB_HOST'),
      port: int('DB_PORT', 5432),
      name: required('DB_NAME'),
      user: required('DB_USER'),
      password: required('DB_PASSWORD'),
      ssl,
    };
    dbSource = 'env';
  } else if (stored.database) {
    db = stored.database;
    dbSource = 'file';
  }

  const config: AppConfig = {
    nodeEnv: env.NODE_ENV ?? 'development',
    port: int('PORT', 3000),
    db,
    dbSource,
    mfaEncryptionKey,
    setupToken,
    appOrigin,
    webauthn: {
      rpId: env.WEBAUTHN_RP_ID?.trim() || new URL(appOrigin).hostname,
      rpName: env.WEBAUTHN_RP_NAME?.trim() || 'EventHub',
    },
    cookieSecure: env.COOKIE_SECURE === 'true',
  };

  if (errors.length) {
    throw new Error(`Invalid configuration:\n  - ${errors.join('\n  - ')}`);
  }
  return config;
}
