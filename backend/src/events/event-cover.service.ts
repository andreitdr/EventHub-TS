import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import sharp from 'sharp';
import { Repository } from 'typeorm';
import { type AuditActor, AuditService } from '../audit/audit.service.js';
import { Role } from '../users/role.js';
import type { User } from '../users/user.entity.js';
import { EventEntity } from './event.entity.js';

export const COVER_MAX_BYTES = 5 * 1024 * 1024;
const COVER_MAX_WIDTH = 1600;

/** Detects the real type from the file's first bytes; the name and declared type can lie. */
export function sniffImageType(buf: Buffer): 'jpeg' | 'png' | 'webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

@Injectable()
export class EventCoverService {
  constructor(
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    private readonly audit: AuditService,
  ) {}

  /**
   * Validates and re-encodes the upload: WebP, at most 1600 px wide. Re-encoding also strips metadata such as
   * GPS position, and anything hidden in the original file.
   */
  async set(eventId: string, file: Express.Multer.File | undefined, actor: User, ip: string | null): Promise<void> {
    if (!file) throw new UnsupportedMediaTypeException('Choose an image file (JPEG, PNG or WebP).');
    if (file.size > COVER_MAX_BYTES) throw new PayloadTooLargeException('The image must be 5 MB or smaller.');
    if (!sniffImageType(file.buffer)) throw new UnsupportedMediaTypeException('Only JPEG, PNG and WebP images are accepted.');

    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('Event not found.');
    if (event.ownerId !== actor.id) throw new ForbiddenException('Only the organizer who owns this event can change its cover.');

    let output: Buffer;
    try {
      output = await sharp(file.buffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: COVER_MAX_WIDTH, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw new UnsupportedMediaTypeException('This image could not be read. Try another file.');
    }
    await this.events.update({ id: eventId }, { coverImage: output, coverUpdatedAt: new Date() });
    await this.audit.record({ actor, action: 'event.cover_updated', targetType: 'event', targetId: eventId, metadata: { bytes: output.length }, ip });
  }

  async remove(eventId: string, actor: User, ip: string | null): Promise<void> {
    const event = await this.events.findOneBy({ id: eventId });
    if (!event) throw new NotFoundException('Event not found.');
    if (event.ownerId !== actor.id && actor.role !== Role.ADMIN) throw new ForbiddenException('Only the owner can remove the cover.');
    await this.events.update({ id: eventId }, { coverImage: null, coverUpdatedAt: null });
    await this.audit.record({ actor: actor as AuditActor, action: 'event.cover_removed', targetType: 'event', targetId: eventId, ip });
  }

  async get(eventId: string): Promise<Buffer> {
    const row = await this.events
      .createQueryBuilder('e')
      .select('e.id')
      .addSelect('e.coverImage')
      .where('e.id = :id', { id: eventId })
      .getOne();
    if (!row?.coverImage) throw new NotFoundException('This event has no cover image.');
    return row.coverImage;
  }
}
