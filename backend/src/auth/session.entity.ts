import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A browser session. Only the SHA-256 of the cookie token is stored. */
@Entity('sessions')
export class Session {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;

  @Column({ name: 'token_hash', type: 'char', length: 64, unique: true }) tokenHash: string;

  /** True between a correct password and the second factor. Such a session can only finish the 2FA step. */
  @Column({ name: 'mfa_pending', default: false }) mfaPending: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;

  @Column({ name: 'last_seen_at', type: 'timestamptz' }) lastSeenAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;

  @Column({ type: 'text', nullable: true }) ip: string | null;

  @Column({ name: 'user_agent', type: 'text', nullable: true }) userAgent: string | null;
}
