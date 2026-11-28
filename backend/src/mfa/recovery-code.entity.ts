import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('recovery_codes')
export class RecoveryCode {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;

  @Column({ name: 'code_hash', type: 'char', length: 64 }) codeHash: string;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true }) usedAt: Date | null;
}
