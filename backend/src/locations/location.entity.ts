import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('locations')
export class Location {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'citext', unique: true }) name: string;

  @Column({ type: 'varchar', length: 300, nullable: true }) address: string | null;

  @Column({ name: 'max_capacity', type: 'int', nullable: true }) maxCapacity: number | null;

  @Column({ name: 'archived_at', type: 'timestamptz', nullable: true }) archivedAt: Date | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
