import { loadAppConfig } from './app-config.js';

const key = Buffer.alloc(32, 1).toString('base64');
const valid = {
  DB_HOST: 'db',
  DB_NAME: 'eventhub',
  DB_USER: 'eventhub',
  DB_PASSWORD: 'secret',
  MFA_ENCRYPTION_KEY: key,
};

describe('loadAppConfig', () => {
  it('loads a valid environment with defaults', () => {
    const config = loadAppConfig(valid);
    expect(config.port).toBe(3000);
    expect(config.db).toMatchObject({ host: 'db', port: 5432, ssl: 'disable' });
    expect(config.dbSource).toBe('env');
    expect(config.appOrigin).toBe('http://localhost:8080');
    expect(config.webauthn.rpId).toBe('localhost');
    expect(config.cookieSecure).toBe(false);
    expect(config.setupToken).toBeNull();
  });

  it('starts without a database when neither env nor the config file has one', () => {
    const config = loadAppConfig({ MFA_ENCRYPTION_KEY: key });
    expect(config.db).toBeNull();
    expect(config.dbSource).toBeNull();
  });

  it('reads the database, MFA key and setup token from the config file', () => {
    const database = { host: 'pg', port: 5433, name: 'eh', user: 'eh_app', password: 'pw', ssl: 'require' as const };
    const config = loadAppConfig({}, { version: 1, database, secrets: { mfaEncryptionKey: key }, setup: { token: 'stored-token-0123456789' } });
    expect(config.db).toEqual(database);
    expect(config.dbSource).toBe('file');
    expect(config.mfaEncryptionKey.length).toBe(32);
    expect(config.setupToken).toBe('stored-token-0123456789');
  });

  it('lets the environment win over the config file', () => {
    const database = { host: 'pg', port: 5433, name: 'eh', user: 'eh_app', password: 'pw', ssl: 'disable' as const };
    const config = loadAppConfig({ ...valid, SETUP_TOKEN: 'env-token-0123456789' }, { version: 1, database, setup: { token: 'stored-token-0123456789' } });
    expect(config.db?.host).toBe('db');
    expect(config.setupToken).toBe('env-token-0123456789');
  });

  it('lists every missing variable', () => {
    expect(() => loadAppConfig({ DB_HOST: 'db' })).toThrow(/DB_NAME is required/);
    expect(() => loadAppConfig({})).toThrow(/MFA_ENCRYPTION_KEY is required/);
  });

  it('rejects an unknown DB_SSL mode', () => {
    expect(() => loadAppConfig({ ...valid, DB_SSL: 'maybe' })).toThrow(/DB_SSL/);
  });

  it('rejects a key that is not 32 bytes', () => {
    expect(() => loadAppConfig({ ...valid, MFA_ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow(/32 bytes/);
  });

  it('rejects a short setup token', () => {
    expect(() => loadAppConfig({ ...valid, SETUP_TOKEN: 'short' })).toThrow(/SETUP_TOKEN/);
  });
});
