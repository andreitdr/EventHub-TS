import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { ValidateIf } from 'class-validator';
import type { FieldError } from './http-error.filter.js';

/** One message per field (the first failing rule), so forms show a single clear error. */
function flatten(errors: ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((e) => {
    const field = parent ? `${parent}.${e.property}` : e.property;
    const first = Object.values(e.constraints ?? {})[0];
    const own = first ? [{ field, message: first }] : [];
    return [...own, ...flatten(e.children ?? [], field)];
  });
}

/** Strict validation: unknown fields are rejected, values are transformed to their declared types. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors) => {
      const details = flatten(errors);
      return new BadRequestException({ message: 'Please correct the highlighted fields.', details });
    },
  });
}

/**
 * The field may be left out, but not set to null (unlike @IsOptional(), which lets null skip every rule and
 * reach the database).
 */
export const OptionalField = () => ValidateIf((_: unknown, value: unknown) => value !== undefined);

/** A 400 tied to one form field, for rules checked in service code. */
export function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({ message, details: [{ field, message }] });
}

/** A 409 tied to one form field (e.g. a duplicate name). */
export function fieldConflict(field: string, message: string): ConflictException {
  return new ConflictException({ message, details: [{ field, message }] });
}

/** A 422 tied to one form field (a business rule the data breaks). */
export function fieldUnprocessable(field: string, message: string): UnprocessableEntityException {
  return new UnprocessableEntityException({ message, details: [{ field, message }] });
}
