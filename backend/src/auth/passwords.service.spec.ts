import { PasswordsService } from './passwords.service.js';

describe('PasswordsService', () => {
  const service = new PasswordsService();
  beforeAll(() => service.onModuleInit());

  it('hashes with argon2id and verifies', async () => {
    const hash = await service.hash('Correct-horse-1');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await service.verify('Correct-horse-1', hash)).toBe(true);
    expect(await service.verify('wrong', hash)).toBe(false);
  });

  it('returns false (not throws) without a stored hash, after doing the same work', async () => {
    expect(await service.verify('anything', null)).toBe(false);
    expect(await service.verify('anything', '!')).toBe(false);
  });

  it.each([
    ['short1', 'alice', /at least 10/],
    ['x'.repeat(129), 'alice', /at most 128/],
    ['my-alice-password', 'Alice', /username/],
    ['Password123', 'bob', /too common/],
    ['aaaaaaaaaaaa', 'bob', /repeated/],
  ])('rejects %s for %s', (password, username, message) => {
    expect(service.policyError(password, username)).toMatch(message);
  });

  it('accepts a reasonable password', () => {
    expect(service.policyError('Blue-ocean-0001', 'rick')).toBeNull();
  });
});
