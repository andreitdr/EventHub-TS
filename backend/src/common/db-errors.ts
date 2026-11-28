import { QueryFailedError } from 'typeorm';

interface PgError {
  code?: string;
  constraint?: string;
}

function pg(error: unknown): PgError | null {
  if (!(error instanceof QueryFailedError)) return null;
  return (error as unknown as { driverError?: PgError }).driverError ?? null;
}

/** 23505: a unique constraint was violated. Optionally only for the named constraint. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const e = pg(error);
  return !!e && e.code === '23505' && (!constraint || e.constraint === constraint);
}

/** 23P01: an exclusion constraint was violated (overlapping events). */
export function isExclusionViolation(error: unknown, constraint?: string): boolean {
  const e = pg(error);
  return !!e && e.code === '23P01' && (!constraint || e.constraint === constraint);
}

/** 23503: a foreign key was violated (row still referenced, or referencing a missing row). */
export function isForeignKeyViolation(error: unknown): boolean {
  return pg(error)?.code === '23503';
}
