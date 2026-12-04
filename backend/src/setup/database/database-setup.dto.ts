import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDefined, IsIn, IsInt, IsString, Length, Matches, Max, Min, ValidateBy, ValidateIf, ValidateNested } from 'class-validator';
import { SSL_MODES, type SslMode } from '../../config/config-store.js';
import { OptionalField } from '../../common/validation.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Names the setup page creates: lower case, so they never need quoting by hand later. */
export const IDENTIFIER_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;
const IDENTIFIER_RULE = 'Use 1–63 characters: lower-case letters, digits and underscores, not starting with a digit.';
const HOST_PATTERN = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$|^\[?[0-9A-Fa-f:.]+\]?$/;

export type DatabaseSetupMode = 'create' | 'existing';

/** A rule that only applies when the setup page creates the role and database (mode "create"). */
const WhenCreating = (name: string, test: (value: string) => boolean, message: string) =>
  ValidateBy({
    name,
    validator: {
      validate: (value: unknown, args) => (args?.object as DatabaseSetupDto | undefined)?.mode !== 'create' || (typeof value === 'string' && test(value)),
      defaultMessage: () => message,
    },
  });

export class SuperuserDto {
  @Transform(trim) @IsString() @Length(1, 63, { message: 'Enter the superuser name.' }) username: string;
  @IsString() @Length(1, 256, { message: 'Enter the superuser password.' }) password: string;
}

export class DatabaseSetupDto {
  @Transform(trim) @IsString() @Matches(HOST_PATTERN, { message: 'Enter a host name or IP address.' }) host: string;

  @Type(() => Number) @IsInt({ message: 'Enter a port number.' }) @Min(1, { message: 'Enter a port number.' }) @Max(65535, { message: 'Enter a port number.' })
  port: number;

  @IsIn(SSL_MODES, { message: 'Choose an SSL mode.' }) ssl: SslMode;

  /** create: a superuser makes a new role and database. existing: use a role and database that already exist. */
  @IsIn(['create', 'existing']) mode: DatabaseSetupMode;

  /** Use the bundled instance's superuser, which the backend knows. Only for the bundled host and port. */
  @OptionalField() @IsBoolean() useBundledCredentials?: boolean;

  @ValidateIf((o: DatabaseSetupDto) => o.mode === 'create' && !o.useBundledCredentials)
  @IsDefined({ message: 'Enter the superuser name and password.' })
  @ValidateNested()
  @Type(() => SuperuserDto)
  superuser?: SuperuserDto;

  @Transform(trim)
  @IsString({ message: 'Enter a database name.' })
  @Length(1, 63, { message: 'Enter a database name.' })
  @WhenCreating('identifier', (v) => IDENTIFIER_PATTERN.test(v), IDENTIFIER_RULE)
  database: string;

  @Transform(trim)
  @IsString({ message: 'Enter a user name.' })
  @Length(1, 63, { message: 'Enter a user name.' })
  @WhenCreating('identifier', (v) => IDENTIFIER_PATTERN.test(v), IDENTIFIER_RULE)
  username: string;

  @IsString({ message: 'Enter a password.' })
  @Length(1, 256, { message: 'Enter a password (at most 256 characters).' })
  @WhenCreating('strongPassword', (v) => v.length >= 12, 'Use at least 12 characters for the database password.')
  password: string;
}

export class DiscoverDto {
  @OptionalField() @Transform(trim) @IsString() @Matches(HOST_PATTERN, { message: 'Enter a host name or IP address.' }) host?: string;

  @ValidateIf((o: DiscoverDto) => o.host !== undefined)
  @IsString({ message: 'Enter a port or a range such as 5432-5440.' })
  @Length(1, 200)
  ports?: string;
}
