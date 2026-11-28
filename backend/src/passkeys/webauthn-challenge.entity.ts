import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type ChallengeType = 'registration' | 'authentication';

/** A single-use WebAuthn challenge. Deleted when used; expires after a few minutes. */
@Entity('webauthn_challenges')
export class WebauthnChallenge {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true }) userId: string | null;

  @Column({ type: 'varchar', length: 16 }) type: ChallengeType;

  @Column({ type: 'text' }) challenge: string;

  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
}
