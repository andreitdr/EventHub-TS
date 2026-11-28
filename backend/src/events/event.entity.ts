import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { Category } from '../categories/category.entity.js';
import { Location } from '../locations/location.entity.js';
import { User } from '../users/user.entity.js';
import { EventTag } from './event-tag.entity.js';

/**
 * An event. Overlaps at one location are prevented by the `events_no_overlap` exclusion constraint
 * (see the initial migration), so concurrent saves can't double-book a room.
 */
@Entity('events')
export class EventEntity {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Index() @Column({ name: 'owner_id', type: 'uuid' }) ownerId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'owner_id' })
  owner: Relation<User>;

  @Column({ type: 'varchar', length: 120 }) title: string;

  @Column({ type: 'text' }) description: string;

  @Index() @Column({ name: 'starts_at', type: 'timestamptz' }) startsAt: Date;

  @Column({ name: 'ends_at', type: 'timestamptz' }) endsAt: Date;

  @Column({ name: 'location_id', type: 'uuid' }) locationId: string;

  @ManyToOne(() => Location, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'location_id' })
  location: Relation<Location>;

  @Column({ name: 'category_id', type: 'uuid', nullable: true }) categoryId: string | null;

  @ManyToOne(() => Category, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category> | null;

  @Column({ type: 'int' }) capacity: number;

  @Column({ name: 'cover_image', type: 'bytea', nullable: true, select: false }) coverImage: Buffer | null;

  @Column({ name: 'cover_updated_at', type: 'timestamptz', nullable: true }) coverUpdatedAt: Date | null;

  @OneToMany(() => EventTag, (tag) => tag.event, { cascade: false })
  tags: Relation<EventTag[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
