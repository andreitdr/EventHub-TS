import type { TlsOptions } from 'node:tls';
import type { DataSourceOptions } from 'typeorm';
import type { DbConfig, SslMode } from '../config/config-store.js';
import { ENTITIES, MIGRATIONS } from './entities.js';

/** node-postgres `ssl` option for a mode: `require` encrypts without checking the certificate, `verify-full` checks it. */
export function sslOption(mode: SslMode): false | TlsOptions {
  if (mode === 'disable') return false;
  return { rejectUnauthorized: mode === 'verify-full' };
}

/** TypeORM options for the app's own connection. Also used by the setup page to run the migrations. */
export function dataSourceOptions(db: DbConfig, extra: { max?: number } = {}): DataSourceOptions {
  return {
    type: 'postgres',
    host: db.host,
    port: db.port,
    database: db.name,
    username: db.user,
    password: db.password,
    ssl: sslOption(db.ssl),
    entities: ENTITIES,
    migrations: MIGRATIONS,
    synchronize: false,
    extra: { max: extra.max ?? 20 },
  };
}
