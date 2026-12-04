import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigStore, ensureGeneratedSecrets } from './config-store.js';

describe('ConfigStore', () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'eventhub-config-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads an empty config when there is no file', () => {
    expect(new ConfigStore(join(dir, 'missing')).read()).toEqual({ version: 1 });
  });

  it('writes atomically, readable only by its owner, and reads it back', () => {
    const store = new ConfigStore(join(dir, 'nested'));
    store.write({ version: 1, setup: { token: 't' } });
    store.update((c) => ({ ...c, setup: null }));
    expect(store.read()).toEqual({ version: 1, setup: null });
    expect(statSync(store.file).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(dir, 'nested'))).toEqual(['eventhub.json']);
  });

  it('refuses a file it does not understand', () => {
    const store = new ConfigStore(dir);
    writeFileSync(store.file, '{"version": 7}');
    expect(() => store.read()).toThrow(/unknown format/);
    writeFileSync(store.file, 'not json');
    expect(() => store.read()).toThrow(/not valid JSON/);
  });

  it('generates the MFA key once, unless the environment sets one', () => {
    const store = new ConfigStore(dir);
    ensureGeneratedSecrets(store, { MFA_ENCRYPTION_KEY: 'from-env' });
    expect(store.read().secrets).toBeUndefined();

    ensureGeneratedSecrets(store, {});
    const key = store.read().secrets?.mfaEncryptionKey;
    expect(Buffer.from(key!, 'base64')).toHaveLength(32);
    ensureGeneratedSecrets(store, {});
    expect(store.read().secrets?.mfaEncryptionKey).toBe(key);
  });
});
