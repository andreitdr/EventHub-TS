import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, type EntityManager, Repository } from 'typeorm';
import { likePattern, type Page, toPage } from '../common/pagination.js';
import { AuditLog } from './audit-log.entity.js';

export interface AuditActor {
  id: string | null;
  username: string;
}

export interface AuditEntry {
  actor: AuditActor;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorLabel: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

export const SYSTEM_ACTOR: AuditActor = { id: null, username: 'system' };

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly log: Repository<AuditLog>) {}

  /** Record an action. Pass `manager` to write inside the caller's transaction. */
  async record(entry: AuditEntry, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(AuditLog) : this.log;
    await repo.save({
      actorId: entry.actor.id,
      actorLabel: entry.actor.username.slice(0, 80),
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      metadata: entry.metadata ?? {},
      ip: entry.ip ?? null,
    });
  }

  async list(opts: { page: number; pageSize: number; q?: string; action?: string }): Promise<Page<AuditLogDto>> {
    const qb = this.log.createQueryBuilder('a').orderBy('a.createdAt', 'DESC');
    if (opts.action) qb.andWhere('a.action = :action', { action: opts.action });
    if (opts.q) {
      const pattern = likePattern(opts.q);
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('a.actorLabel ILIKE :p', { p: pattern })
            .orWhere('a.action ILIKE :p')
            .orWhere('a.targetId ILIKE :p')
            .orWhere('CAST(a.metadata AS text) ILIKE :p'),
        ),
      );
    }
    const [rows, total] = await qb
      .skip((opts.page - 1) * opts.pageSize)
      .take(opts.pageSize)
      .getManyAndCount();
    return toPage(rows.map(toAuditDto), total, opts.page, opts.pageSize);
  }

  async distinctActions(): Promise<string[]> {
    const rows = await this.log.createQueryBuilder('a').select('DISTINCT a.action', 'action').orderBy('action').getRawMany();
    return rows.map((r: { action: string }) => r.action);
  }

  /** Entries about or by a user, for the GDPR export. */
  async forUser(userId: string): Promise<AuditLogDto[]> {
    const rows = await this.log.find({
      where: [{ actorId: userId }, { targetId: userId }],
      order: { createdAt: 'DESC' },
      take: 1000,
    });
    return rows.map(toAuditDto);
  }

  /** On account deletion: keep the trail, drop the identity. */
  async anonymiseActor(userId: string, label: string, manager: EntityManager): Promise<void> {
    await manager.getRepository(AuditLog).update({ actorId: userId }, { actorId: null, actorLabel: label, ip: null });
  }
}

function toAuditDto(a: AuditLog): AuditLogDto {
  return {
    id: a.id,
    actorId: a.actorId,
    actorLabel: a.actorLabel,
    action: a.action,
    targetType: a.targetType,
    targetId: a.targetId,
    metadata: a.metadata,
    ip: a.ip,
    createdAt: a.createdAt.toISOString(),
  };
}
