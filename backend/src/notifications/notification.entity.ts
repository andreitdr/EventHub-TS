import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum NotificationType {
  EVENT_UPDATED = 'EVENT_UPDATED',
  EVENT_DELETED = 'EVENT_DELETED',
  EVENT_TRANSFERRED = 'EVENT_TRANSFERRED',
  ORGANIZER_REQUEST_NEW = 'ORGANIZER_REQUEST_NEW',
  ORGANIZER_REQUEST_APPROVED = 'ORGANIZER_REQUEST_APPROVED',
  ROLE_CHANGED = 'ROLE_CHANGED',
}

@Entity('notifications')
@Index(['userId', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ name: 'user_id', type: 'uuid' }) userId: string;

  @Column({ type: 'varchar', length: 50 }) type: NotificationType;

  /** Human-readable text, rendered as plain text by the client. */
  @Column({ type: 'varchar', length: 500 }) message: string;

  /** Structured data, e.g. { eventId }. */
  @Column({ type: 'jsonb', default: () => "'{}'" }) payload: Record<string, unknown>;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true }) readAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
