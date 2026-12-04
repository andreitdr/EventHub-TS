import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';

/** Why the built-in credentials can fail even though the password file is there. */
export const BUNDLED_LOGIN_FAILED =
  "The bundled server does not accept its built-in administrator account. Either its data was created before EventHub's setup wizard " +
  '(PostgreSQL only applies the generated password to an empty data volume), or a finished setup has already disabled that account. ' +
  'Enter the server administrator\'s user and password, or choose "Use an existing database".';

/**
 * The PostgreSQL container that ships with Docker Compose. Its superuser password is generated into a file on a
 * private volume that only the db and backend containers mount (BUNDLED_DB_PASSWORD_FILE), so the setup page can
 * create the app's role without anyone copying the password. It never leaves the backend.
 */
@Injectable()
export class BundledDatabase {
  readonly host = process.env.BUNDLED_DB_HOST?.trim() || null;
  readonly port = Number(process.env.BUNDLED_DB_PORT) || 5432;
  readonly superuser = process.env.BUNDLED_DB_SUPERUSER?.trim() || 'postgres';
  private readonly passwordFile = process.env.BUNDLED_DB_PASSWORD_FILE?.trim() || null;

  /** host:port is the bundled server's address (whether or not its credentials still work). */
  matches(host: string, port: number): boolean {
    return this.host !== null && host === this.host && port === this.port;
  }

  password(): string | null {
    if (!this.passwordFile) return null;
    try {
      return readFileSync(this.passwordFile, 'utf8').trim() || null;
    } catch {
      return null;
    }
  }

  /**
   * Whether the built-in credentials really sign in. The password file alone proves nothing: an older data volume
   * keeps the users it was created with, and a finished setup removes the superuser's password.
   */
  async canSignIn(): Promise<boolean> {
    const password = this.password();
    if (!this.host || !password) return false;
    const ds = new DataSource({ type: 'postgres', host: this.host, port: this.port, username: this.superuser, password, database: 'postgres', connectTimeoutMS: 3_000, extra: { max: 1 } });
    try {
      await ds.initialize();
      return true;
    } catch {
      return false;
    } finally {
      if (ds.isInitialized) await ds.destroy();
    }
  }
}
