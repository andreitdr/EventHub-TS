import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique } from 'typeorm';
import { EventEntity } from '../events/event.entity.js';
import { User } from '../users/user.entity.js';

@Entity('registrations')
@Unique('registrations_event_user_unique', ['eventId', 'userId'])
export class Registration {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ name: 'event_id', type: 'uuid' }) eventId: string;

  @ManyToOne(() => EventEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<EventEntity>;

  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
