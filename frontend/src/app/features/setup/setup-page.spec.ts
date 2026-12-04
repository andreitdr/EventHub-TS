import { connectionString, generatePassword } from './setup-page';

describe('setup page helpers', () => {
  const base = { host: 'db', port: 5432, database: 'eventhub', username: 'eventhub', password: 'p@ss word', ssl: 'disable' as const };

  it('builds a connection string with the password masked', () => {
    expect(connectionString(base)).toBe('postgresql://eventhub:••••••••@db:5432/eventhub');
  });

  it('shows the encoded password, SSL mode and brackets an IPv6 host on request', () => {
    expect(connectionString({ ...base, host: '::1', ssl: 'require' }, true)).toBe('postgresql://eventhub:p%40ss%20word@[::1]:5432/eventhub?sslmode=require');
  });

  it('generates long random passwords without look-alike characters', () => {
    const a = generatePassword();
    expect(a).toHaveLength(24);
    expect(a).not.toMatch(/[0O1lI]/);
    expect(generatePassword()).not.toBe(a);
  });
});
