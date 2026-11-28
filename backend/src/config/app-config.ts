/**
 * Typed, validated application configuration.
 * Read once at startup from the environment; the app refuses to start when something is missing or invalid.
 */
export interface AppConfig {
  nodeEnv: string;
  port: number;
  db: { host: string; port: number; name: string; user: string; password: string };
  /** 32-byte key used to encrypt TOTP secrets at rest. */
  mfaEncryptionKey: Buffer;
  /** Fixed one-time setup token, or null to generate one at startup. */
  setupToken: string | null;
  appOrigin: string;
  webauthn: { rpId: string; rpName: string };
  cookieSecure: boolean;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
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

  const keyRaw = required('MFA_ENCRYPTION_KEY');
  const mfaEncryptionKey = Buffer.from(keyRaw, 'base64');
  if (keyRaw && mfaEncryptionKey.length !== 32) {
    errors.push('MFA_ENCRYPTION_KEY must be 32 bytes encoded as base64 (openssl rand -base64 32)');
  }

  const setupToken = env.SETUP_TOKEN?.trim() || null;
  if (setupToken && setupToken.length < 16) errors.push('SETUP_TOKEN must be at least 16 characters');

  const appOrigin = (env.APP_ORIGIN?.trim() || 'http://localhost:8080').replace(/\/$/, '');
  try {
    new URL(appOrigin);
  } catch {
    errors.push('APP_ORIGIN must be a URL such as http://localhost:8080');
  }

  const config: AppConfig = {
    nodeEnv: env.NODE_ENV ?? 'development',
    port: int('PORT', 3000),
    db: {
      host: required('DB_HOST'),
      port: int('DB_PORT', 5432),
      name: required('DB_NAME'),
      user: required('DB_USER'),
      password: required('DB_PASSWORD'),
    },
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
