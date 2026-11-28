import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Role, UserStatus } from './role.js';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'citext', unique: true }) username: string;

  @Column({ name: 'password_hash', type: 'text', select: false }) passwordHash: string;

  @Column({ type: 'enum', enum: Role, enumName: 'user_role', default: Role.PARTICIPANT }) role: Role;

  @Column({ type: 'enum', enum: UserStatus, enumName: 'user_status', default: UserStatus.ACTIVE })
  status: UserStatus;

  @Column({ name: 'must_change_password', default: false }) mustChangePassword: boolean;

  @Column({ name: 'totp_secret_enc', type: 'text', nullable: true, select: false }) totpSecretEnc: string | null;

  @Column({ name: 'totp_enabled', default: false }) totpEnabled: boolean;

  /** Last accepted TOTP time step; a code can't be used twice. bigint arrives as a string. */
  @Column({ name: 'totp_last_step', type: 'bigint', nullable: true, select: false }) totpLastStep: string | null;

  @Column({ name: 'theme_id', type: 'uuid', nullable: true }) themeId: string | null;

  @Column({ name: 'calendar_feed_token_hash', type: 'char', length: 64, nullable: true, select: false })
  calendarFeedTokenHash: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
