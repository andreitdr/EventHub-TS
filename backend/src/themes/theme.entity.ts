import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ThemeTokens } from './theme-tokens.js';

export type ThemeMode = 'light' | 'dark';

@Entity('themes')
export class Theme {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'citext', unique: true }) name: string;

  @Column({ type: 'varchar', length: 5 }) mode: ThemeMode;

  @Column({ name: 'is_builtin', default: false }) isBuiltin: boolean;

  /** Validated design tokens; see theme-tokens.ts for the whitelist. */
  @Column({ type: 'jsonb' }) tokens: ThemeTokens;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
