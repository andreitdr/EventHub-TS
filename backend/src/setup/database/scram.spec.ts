import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { isPrintableAscii, scramVerifier } from './scram.js';
import { IDENTIFIER_PATTERN } from './database-setup.dto.js';

describe('scramVerifier', () => {
  it('produces a verifier PostgreSQL accepts and that matches the password', () => {
    const verifier = scramVerifier('correct horse battery');
    const match = /^SCRAM-SHA-256\$4096:([^$]+)\$([^:]+):(.+)$/.exec(verifier);
    expect(match).not.toBeNull();
    const salted = pbkdf2Sync('correct horse battery', Buffer.from(match![1], 'base64'), 4096, 32, 'sha256');
    const storedKey = createHash('sha256').update(createHmac('sha256', salted).update('Client Key').digest()).digest('base64');
    expect(match![2]).toBe(storedKey);
    expect(scramVerifier('x')).not.toBe(scramVerifier('x')); // random salt
  });

  it('only handles printable ASCII', () => {
    expect(isPrintableAscii('Abc-123 !~')).toBe(true);
    expect(isPrintableAscii('pässword')).toBe(false);
  });
});

describe('IDENTIFIER_PATTERN', () => {
  it('allows plain lower-case names only', () => {
    for (const name of ['eventhub', 'event_hub_2', '_x']) expect(IDENTIFIER_PATTERN.test(name)).toBe(true);
    for (const name of ['EventHub', '1db', 'a-b', 'a b', 'x'.repeat(64), '"x"', "x'; DROP"]) expect(IDENTIFIER_PATTERN.test(name)).toBe(false);
  });
});
