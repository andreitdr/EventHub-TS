import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination.js';
import { OptionalField } from '../common/validation.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const EVENT_SCOPES = ['upcoming', 'running', 'past', 'mine', 'registered', 'all'] as const;
export type EventScope = (typeof EVENT_SCOPES)[number];
export const EVENT_SORTS = ['startsAt', 'title', 'location'] as const;
export type EventSort = (typeof EVENT_SORTS)[number];

export const TAG_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,29}$/u;
export const MAX_TAGS = 10;
export const MAX_EVENT_DAYS = 30;

/** Lowercase, trimmed, single spaces. */
export function normaliseTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/\s+/g, ' ');
}

const toTags = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? [...new Set(value.map((t) => (typeof t === 'string' ? normaliseTag(t) : t)))].filter((t) => t !== '') : value;

const toDate = ({ value }: { value: unknown }) => (typeof value === 'string' && value ? new Date(value) : value);

export class EventListQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(EVENT_SCOPES, { message: `scope must be one of: ${EVENT_SCOPES.join(', ')}` })
  scope: EventScope = 'upcoming';

  @IsOptional() @IsIn(EVENT_SORTS, { message: `sort must be one of: ${EVENT_SORTS.join(', ')}` })
  sort: EventSort = 'startsAt';

  @IsOptional() @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'asc';

  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) q?: string;

  @IsOptional() @IsUUID('4') categoryId?: string;

  @IsOptional() @IsUUID('4') locationId?: string;

  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? normaliseTag(value) : value)) @IsString() @MaxLength(30) tag?: string;
}

class EventFieldsDto {
  @Transform(trim) @IsString({ message: 'Enter a title.' }) @Length(3, 120, { message: 'Title must be 3–120 characters.' })
  title: string;

  @Transform(trim) @IsString({ message: 'Enter a description.' }) @Length(10, 5000, { message: 'Description must be 10–5000 characters.' })
  description: string;

  @Transform(toDate) @IsDate({ message: 'Enter a valid start date and time.' })
  startsAt: Date;

  @Transform(toDate) @IsDate({ message: 'Enter a valid end date and time.' })
  endsAt: Date;

  @IsUUID('4', { message: 'Choose a location.' })
  locationId: string;

  @ValidateIf((_, v) => v !== null && v !== undefined) @IsUUID('4', { message: 'Choose a valid category.' })
  categoryId?: string | null;

  @Type(() => Number) @IsInt({ message: 'Capacity must be a whole number.' }) @Min(1, { message: 'Capacity must be at least 1.' }) @Max(100_000, { message: 'Capacity must be at most 100000.' })
  capacity: number;

  @IsOptional() @Transform(toTags) @IsArray({ message: 'Tags must be a list.' }) @ArrayMaxSize(MAX_TAGS, { message: `Use at most ${MAX_TAGS} tags.` })
  @Matches(TAG_PATTERN, { each: true, message: 'Tags are 1–30 letters, digits, spaces or dashes.' })
  tags?: string[];
}

export class CreateEventDto extends EventFieldsDto {}

export class UpdateEventDto {
  @OptionalField() @Transform(trim) @IsString() @Length(3, 120, { message: 'Title must be 3–120 characters.' })
  title?: string;

  @OptionalField() @Transform(trim) @IsString() @Length(10, 5000, { message: 'Description must be 10–5000 characters.' })
  description?: string;

  @OptionalField() @Transform(toDate) @IsDate({ message: 'Enter a valid start date and time.' })
  startsAt?: Date;

  @OptionalField() @Transform(toDate) @IsDate({ message: 'Enter a valid end date and time.' })
  endsAt?: Date;

  @OptionalField() @IsUUID('4', { message: 'Choose a location.' })
  locationId?: string;

  @OptionalField() @ValidateIf((_, v) => v !== null) @IsUUID('4', { message: 'Choose a valid category.' })
  categoryId?: string | null;

  @OptionalField() @Type(() => Number) @IsInt({ message: 'Capacity must be a whole number.' }) @Min(1, { message: 'Capacity must be at least 1.' }) @Max(100_000, { message: 'Capacity must be at most 100000.' })
  capacity?: number;

  @OptionalField() @Transform(toTags) @IsArray({ message: 'Tags must be a list.' }) @ArrayMaxSize(MAX_TAGS, { message: `Use at most ${MAX_TAGS} tags.` })
  @Matches(TAG_PATTERN, { each: true, message: 'Tags are 1–30 letters, digits, spaces or dashes.' })
  tags?: string[];
}

export class AvailabilityQueryDto {
  @IsUUID('4', { message: 'Choose a location.' }) locationId: string;
  @Transform(toDate) @IsDate({ message: 'Enter a valid start date and time.' }) startsAt: Date;
  @Transform(toDate) @IsDate({ message: 'Enter a valid end date and time.' }) endsAt: Date;
  @IsOptional() @IsUUID('4') excludeId?: string;
}

export class TransferEventDto {
  @IsUUID('4', { message: 'Choose the new owner.' }) toUserId: string;
}
