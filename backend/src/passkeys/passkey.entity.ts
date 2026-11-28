import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('passkeys')
export class Passkey {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;

  /** base64url credential id, as returned by the authenticator. */
  @Column({ name: 'credential_id', type: 'text', unique: true }) credentialId: string;

  @Column({ name: 'public_key', type: 'bytea' }) publicKey: Buffer;

  /** Signature counter. bigint comes back from pg as a string. */
  @Column({ type: 'bigint', default: 0 }) counter: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" }) transports: string[];

  @Column({ name: 'device_type', type: 'varchar', length: 32 }) deviceType: string;

  @Column({ name: 'backed_up', default: false }) backedUp: boolean;

  @Column({ type: 'varchar', length: 64 }) name: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;

  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true }) lastUsedAt: Date | null;
}
