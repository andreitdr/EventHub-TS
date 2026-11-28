import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, Matches, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,29}$/;
export const USERNAME_RULE =
  'Username must be 3–30 characters: letters, digits, dot, dash or underscore, starting with a letter or digit.';

export class UsernameDto {
  @Transform(trim)
  @IsString({ message: 'Enter a username.' })
  @Matches(USERNAME_PATTERN, { message: USERNAME_RULE })
  username: string;
}

export class RegisterDto extends UsernameDto {
  /** Policy (length, not the username, not common) is checked in the service, with a clear message. */
  @IsString() @Length(1, 128, { message: 'Password must be at most 128 characters.' }) password: string;

  @IsIn(['PARTICIPANT', 'ORGANIZER'], { message: 'Choose Participant or Organizer.' })
  accountType: 'PARTICIPANT' | 'ORGANIZER';
}

export class LoginDto {
  @Transform(trim) @IsString() @Length(1, 30, { message: 'Enter your username.' }) username: string;

  @IsString() @Length(1, 128, { message: 'Enter your password.' }) password: string;
}

export class ChangePasswordDto {
  @IsString() @Length(1, 128, { message: 'Enter your current password.' }) currentPassword: string;

  @IsString({ message: 'Enter a new password.' }) @MaxLength(128, { message: 'Password must be at most 128 characters.' })
  newPassword: string;
}
