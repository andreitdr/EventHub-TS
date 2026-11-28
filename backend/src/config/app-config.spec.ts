import { loadAppConfig } from './app-config.js';

const valid = {
  DB_HOST: 'db',
  DB_NAME: 'eventhub',
  DB_USER: 'eventhub',
  DB_PASSWORD: 'secret',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadAppConfig', () => {
  it('loads a valid environment with defaults', () => {
    const config = loadAppConfig(valid);
    expect(config.port).toBe(3000);
    expect(config.db.port).toBe(5432);
    expect(config.appOrigin).toBe('http://localhost:8080');
    expect(config.webauthn.rpId).toBe('localhost');
    expect(config.cookieSecure).toBe(false);
    expect(config.setupToken).toBeNull();
  });

  it('lists every missing variable', () => {
    expect(() => loadAppConfig({})).toThrow(/DB_HOST is required/);
    expect(() => loadAppConfig({})).toThrow(/MFA_ENCRYPTION_KEY is required/);
  });

  it('rejects a key that is not 32 bytes', () => {
    expect(() => loadAppConfig({ ...valid, MFA_ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow(/32 bytes/);
  });

  it('rejects a short setup token', () => {
    expect(() => loadAppConfig({ ...valid, SETUP_TOKEN: 'short' })).toThrow(/SETUP_TOKEN/);
  });
});
