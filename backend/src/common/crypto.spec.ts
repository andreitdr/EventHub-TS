import { decrypt, encrypt, randomPassword, randomToken, safeEqual, sha256 } from './crypto.js';

describe('crypto helpers', () => {
  const key = Buffer.alloc(32, 7);

  it('round-trips AES-GCM and uses a fresh IV each time', () => {
    const a = encrypt('JBSWY3DPEHPK3PXP', key);
    const b = encrypt('JBSWY3DPEHPK3PXP', key);
    expect(a).not.toBe(b);
    expect(decrypt(a, key)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('rejects tampered ciphertext', () => {
    const enc = Buffer.from(encrypt('secret', key), 'base64');
    enc[enc.length - 1] ^= 1;
    expect(() => decrypt(enc.toString('base64'), key)).toThrow();
  });

  it('hashes, compares and generates tokens', () => {
    expect(sha256('a')).toHaveLength(64);
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(randomToken()).toMatch(/^[\w-]{43}$/);
    expect(randomPassword(16)).toMatch(/^[A-HJ-NP-Za-km-z2-9]{16}$/);
  });
});
