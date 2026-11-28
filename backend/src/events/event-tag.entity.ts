import { Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { EventEntity } from './event.entity.js';

@Entity('event_tags')
export class EventTag {
  @PrimaryColumn({ name: 'event_id', type: 'uuid' }) eventId: string;

  @Index() @PrimaryColumn({ type: 'varchar', length: 30 }) tag: string;

  @ManyToOne(() => EventEntity, (event) => event.tags, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<EventEntity>;
}
