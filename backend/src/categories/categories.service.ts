import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { type AuditActor, AuditService } from '../audit/audit.service.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { fieldConflict } from '../common/validation.js';
import { EventEntity } from '../events/event.entity.js';
import { Category } from './category.entity.js';

export interface CategoryDto {
  id: string;
  name: string;
  eventCount: number;
}

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(EventEntity) private readonly events: Repository<EventEntity>,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<CategoryDto[]> {
    const rows = await this.categories
      .createQueryBuilder('c')
      .leftJoin(EventEntity, 'e', 'e.categoryId = c.id')
      .select(['c.id AS id', 'c.name AS name', 'COUNT(e.id)::int AS "eventCount"'])
      .groupBy('c.id')
      .orderBy('c.name', 'ASC')
      .getRawMany<CategoryDto>();
    return rows;
  }

  async create(name: string, actor: AuditActor, ip: string | null): Promise<CategoryDto> {
    try {
      const c = await this.categories.save(this.categories.create({ name }));
      await this.audit.record({ actor, action: 'category.created', targetType: 'category', targetId: c.id, metadata: { name }, ip });
      return { id: c.id, name: c.name, eventCount: 0 };
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'A category with this name already exists.');
      throw e;
    }
  }

  async rename(id: string, name: string, actor: AuditActor, ip: string | null): Promise<CategoryDto> {
    try {
      const result = await this.categories.update({ id }, { name });
      if (!result.affected) throw new NotFoundException('Category not found.');
    } catch (e) {
      if (isUniqueViolation(e)) throw fieldConflict('name', 'A category with this name already exists.');
      throw e;
    }
    await this.audit.record({ actor, action: 'category.renamed', targetType: 'category', targetId: id, metadata: { name }, ip });
    const eventCount = await this.events.countBy({ categoryId: id });
    return { id, name, eventCount };
  }

  /** A category in use can't be deleted, so events don't silently lose it. */
  async remove(id: string, actor: AuditActor, ip: string | null): Promise<void> {
    const category = await this.categories.findOneBy({ id });
    if (!category) throw new NotFoundException('Category not found.');
    const used = await this.events.countBy({ categoryId: id });
    if (used) throw new ConflictException(`This category is used by ${used} event(s). Move them to another category first.`);
    await this.categories.delete({ id });
    await this.audit.record({ actor, action: 'category.deleted', targetType: 'category', targetId: id, metadata: { name: category.name }, ip });
  }
}
