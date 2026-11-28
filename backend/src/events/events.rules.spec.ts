import { hasRole, Role } from '../users/role.js';
import { sniffImageType } from './event-cover.service.js';
import { eventStatus } from './event-view.js';
import { normaliseTag, TAG_PATTERN } from './events.dto.js';

describe('event rules', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000);

  it('derives upcoming / running / past from the times', () => {
    expect(eventStatus(at(1), at(2), now)).toBe('upcoming');
    expect(eventStatus(at(-1), at(1), now)).toBe('running');
    expect(eventStatus(at(0), at(1), now)).toBe('running');
    expect(eventStatus(at(-2), at(0), now)).toBe('past');
  });

  it('normalises tags and accepts letters in any language', () => {
    expect(normaliseTag('  Web   Dev ')).toBe('web dev');
    expect(TAG_PATTERN.test('muzică')).toBe(true);
    expect(TAG_PATTERN.test('<script>')).toBe(false);
    expect(TAG_PATTERN.test('x'.repeat(31))).toBe(false);
  });

  it('nests roles', () => {
    expect(hasRole(Role.ADMIN, Role.ORGANIZER)).toBe(true);
    expect(hasRole(Role.ORGANIZER, Role.PARTICIPANT)).toBe(true);
    expect(hasRole(Role.PARTICIPANT, Role.ORGANIZER)).toBe(false);
    expect(hasRole(Role.ORGANIZER, Role.ADMIN)).toBe(false);
  });

  it('recognises images by their bytes, not their name', () => {
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffImageType(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]))).toBe('webp');
    expect(sniffImageType(Buffer.from('<svg/>'))).toBeNull();
    expect(sniffImageType(Buffer.from('GIF89a'))).toBeNull();
  });
});
