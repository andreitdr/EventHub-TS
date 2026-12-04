import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

export type SslMode = 'disable' | 'require' | 'verify-full';
export const SSL_MODES: readonly SslMode[] = ['disable', 'require', 'verify-full'];

export interface DbConfig {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
  ssl: SslMode;
}

/** What the setup page writes. Secrets live here, so the file is only readable by the app's user (0600). */
export interface StoredConfig {
  version: 1;
  database?: DbConfig | null;
  secrets?: { mfaEncryptionKey?: string };
  /** Present until the first admin exists: keeps the setup token stable across restarts. */
  setup?: { token: string } | null;
}

export const CONFIG_STORE = Symbol('CONFIG_STORE');
export const CONFIG_FILE_NAME = 'eventhub.json';

/** `CONFIG_DIR`, or `.data` in the working directory (backend/.data when developing). */
export function configDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.CONFIG_DIR?.trim() || resolve(process.cwd(), '.data');
}

/** Reads and writes the config file. Writes are atomic (temp file, then rename), so a crash never leaves half a file. */
export class ConfigStore {
  readonly file: string;

  constructor(dir: string = configDir()) {
    this.file = join(dir, CONFIG_FILE_NAME);
  }

  read(): StoredConfig {
    if (!existsSync(this.file)) return { version: 1 };
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch (e) {
      throw new Error(`The config file ${this.file} is not valid JSON: ${(e as Error).message}`);
    }
    if (!parsed || typeof parsed !== 'object' || (parsed as StoredConfig).version !== 1) {
      throw new Error(`The config file ${this.file} has an unknown format (expected "version": 1).`);
    }
    return parsed as StoredConfig;
  }

  write(config: StoredConfig): void {
    const dir = resolve(this.file, '..');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  update(change: (current: StoredConfig) => StoredConfig): StoredConfig {
    const next = change(this.read());
    this.write(next);
    return next;
  }
}

/**
 * Creates the secrets the app needs and nobody should have to type: the MFA encryption key.
 * A key set in the environment always wins, so this does nothing when MFA_ENCRYPTION_KEY is set.
 */
export function ensureGeneratedSecrets(store: ConfigStore, env: NodeJS.ProcessEnv = process.env): void {
  if (env.MFA_ENCRYPTION_KEY?.trim()) return;
  const current = store.read();
  if (current.secrets?.mfaEncryptionKey) return;
  store.write({ ...current, secrets: { ...current.secrets, mfaEncryptionKey: randomBytes(32).toString('base64') } });
}
