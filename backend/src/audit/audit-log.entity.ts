import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('audit_log')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Index() @Column({ name: 'actor_id', type: 'uuid', nullable: true }) actorId: string | null;

  /** Username at the time of the action, kept so entries stay readable (anonymised on account deletion). */
  @Column({ name: 'actor_label', type: 'varchar', length: 80 }) actorLabel: string;

  @Column({ type: 'varchar', length: 60 }) action: string;

  @Column({ name: 'target_type', type: 'varchar', length: 30, nullable: true }) targetType: string | null;

  @Index() @Column({ name: 'target_id', type: 'text', nullable: true }) targetId: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'" }) metadata: Record<string, unknown>;

  @Column({ type: 'text', nullable: true }) ip: string | null;

  @Index() @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
