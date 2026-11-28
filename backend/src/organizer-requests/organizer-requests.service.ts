import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { type AuditActor, AuditService } from '../audit/audit.service.js';
import { type Page, toPage } from '../common/pagination.js';
import { NotificationType } from '../notifications/notification.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Role, UserStatus } from '../users/role.js';
import { User } from '../users/user.entity.js';
import { OrganizerRequest, OrganizerRequestStatus } from './organizer-request.entity.js';

export interface OrganizerRequestDto {
  id: string;
  status: OrganizerRequestStatus;
  user: { id: string; username: string };
  createdAt: string;
  decidedAt: string | null;
}

@Injectable()
export class OrganizerRequestsService {
  constructor(
    @InjectRepository(OrganizerRequest) private readonly requests: Repository<OrganizerRequest>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(status: OrganizerRequestStatus, page: number, pageSize: number): Promise<Page<OrganizerRequestDto>> {
    const [rows, total] = await this.requests.findAndCount({
      where: { status },
      relations: { user: true },
      order: { createdAt: status === OrganizerRequestStatus.PENDING ? 'ASC' : 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return toPage(rows.map(toDto), total, page, pageSize);
  }

  approve(id: string, actor: AuditActor, ip: string | null) {
    return this.decide(id, OrganizerRequestStatus.APPROVED, actor, ip);
  }

  reject(id: string, actor: AuditActor, ip: string | null) {
    return this.decide(id, OrganizerRequestStatus.REJECTED, actor, ip);
  }

  /** The request row is locked, so two approvers deciding at once can't both win. */
  private async decide(id: string, decision: OrganizerRequestStatus, actor: AuditActor, ip: string | null) {
    const result = await this.dataSource.transaction(async (m) => {
      const request = await m
        .getRepository(OrganizerRequest)
        .createQueryBuilder('r')
        .setLock('pessimistic_write')
        .where('r.id = :id', { id })
        .getOne();
      if (!request) throw new NotFoundException('Request not found.');
      if (request.status !== OrganizerRequestStatus.PENDING) {
        throw new ConflictException(`This request was already ${request.status.toLowerCase()}.`);
      }
      const approved = decision === OrganizerRequestStatus.APPROVED;
      await m
        .getRepository(OrganizerRequest)
        .update({ id }, { status: decision, decidedBy: actor.id, decidedAt: new Date() });
      await m
        .getRepository(User)
        .update(
          { id: request.userId },
          approved ? { role: Role.ORGANIZER, status: UserStatus.ACTIVE } : { status: UserStatus.REJECTED },
        );
      const user = await m.getRepository(User).findOneByOrFail({ id: request.userId });
      await this.audit.record(
        {
          actor,
          action: approved ? 'organizer_request.approved' : 'organizer_request.rejected',
          targetType: 'user',
          targetId: user.id,
          metadata: { username: user.username },
          ip,
        },
        m,
      );
      request.status = decision;
      request.decidedAt = new Date();
      request.user = user;
      return { request, user };
    });

    if (decision === OrganizerRequestStatus.APPROVED) {
      await this.notifications.notify(
        [result.user.id],
        NotificationType.ORGANIZER_REQUEST_APPROVED,
        `Welcome! Your organizer account was approved by ${actor.username}. You can now create events.`,
      );
    }
    return toDto(result.request);
  }
}

function toDto(r: OrganizerRequest): OrganizerRequestDto {
  return {
    id: r.id,
    status: r.status,
    user: { id: r.user.id, username: r.user.username },
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  };
}
