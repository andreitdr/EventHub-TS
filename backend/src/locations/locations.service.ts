import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { type AuditActor, AuditService } from '../audit/audit.service.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { definedOnly, likePattern } from '../common/pagination.js';
import { fieldConflict, fieldUnprocessable } from '../common/validation.js';
import { EventEntity } from '../events/event.entity.js';
import { Location } from './location.entity.js';

export interface LocationDto {
  id: string;
  name: string;
  address: string | null;
  maxCapacity: number | null;
  archived: boolean;
}

export interface LocationInput {
  name?: string;
  address?: string | null;
  maxCapacity?: number | null;
}

@Injectable()
export class LocationsService {
  constructor(
    @InjectRepository(Location) private readonly locations: Repository<Location>,
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    private readonly audit: AuditService,
  ) {}

  async list(opts: { q?: string; includeArchived?: boolean }): Promise<LocationDto[]> {
    const qb = this.locations.createQueryBuilder('l').orderBy('l.name', 'ASC');
    if (!opts.includeArchived) qb.andWhere('l.archivedAt IS NULL');
    if (opts.q) qb.andWhere('l.name ILIKE :q', { q: likePattern(opts.q) });
    return (await qb.getMany()).map(toLocationDto);
  }

  async create(input: Required<Pick<LocationInput, 'name'>> & LocationInput, actor: AuditActor, ip: string | null) {
    try {
      const location = await this.locations.save(
        this.locations.create({
          name: input.name,
          address: input.address ?? null,
          maxCapacity: input.maxCapacity ?? null,
          createdBy: actor.id,
        }),
      );
      await this.audit.record({ actor, action: 'location.created', targetType: 'location', targetId: location.id, metadata: { name: location.name }, ip });
      return toLocationDto(location);
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'A location with this name already exists.');
      throw e;
    }
  }

  async update(id: string, input: LocationInput, actor: AuditActor, ip: string | null) {
    if (input.maxCapacity != null) {
      // Lowering the limit must not leave upcoming events above it.
      const tooBig = await this.events
        .createQueryBuilder('e')
        .where('e.locationId = :id AND e.endsAt > now() AND e.capacity > :max', { id, max: input.maxCapacity })
        .getCount();
      if (tooBig) {
        throw fieldUnprocessable(
          'maxCapacity',
          `${tooBig} upcoming event(s) here have a larger capacity. Lower their capacity first.`,
        );
      }
    }
    const changes = definedOnly(input);
    try {
      const result = Object.keys(changes).length
        ? await this.locations.update({ id }, changes)
        : { affected: (await this.locations.existsBy({ id })) ? 1 : 0 };
      if (!result.affected) throw new NotFoundException('Location not found.');
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'A location with this name already exists.');
      throw e;
    }
    const location = await this.locations.findOneByOrFail({ id });
    await this.audit.record({ actor, action: 'location.updated', targetType: 'location', targetId: id, metadata: { ...input }, ip });
    return toLocationDto(location);
  }

  /** Locations used by events are archived (hidden from new events), never deleted. */
  async setArchived(id: string, archived: boolean, actor: AuditActor, ip: string | null) {
    const result = await this.locations.update(
      archived ? { id, archivedAt: IsNull() } : { id },
      { archivedAt: archived ? new Date() : null },
    );
    const location = await this.locations.findOneBy({ id });
    if (!location) throw new NotFoundException('Location not found.');
    if (result.affected) {
      await this.audit.record({ actor, action: archived ? 'location.archived' : 'location.restored', targetType: 'location', targetId: id, metadata: { name: location.name }, ip });
    }
    return toLocationDto(location);
  }
}

export function toLocationDto(l: Location): LocationDto {
  return { id: l.id, name: l.name, address: l.address, maxCapacity: l.maxCapacity, archived: !!l.archivedAt };
}
