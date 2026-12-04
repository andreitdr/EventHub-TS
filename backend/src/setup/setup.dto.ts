import { Type } from 'class-transformer';
import { IsString, Length, MaxLength, ValidateNested } from 'class-validator';
import { UsernameDto } from '../auth/auth.dto.js';
import { OptionalField } from '../common/validation.js';

export class SetupAccountDto extends UsernameDto {
  @IsString({ message: 'Enter a password.' }) @MaxLength(128, { message: 'Password must be at most 128 characters.' })
  password: string;
}

export class SetupTokenDto {
  @IsString() @Length(1, 200, { message: 'Enter the setup token.' }) token: string;
}

export class SetupDto extends SetupTokenDto {
  @ValidateNested() @Type(() => SetupAccountDto) admin: SetupAccountDto;

  /** Optional: the admin is an organizer too. */
  @OptionalField() @ValidateNested() @Type(() => SetupAccountDto) organizer?: SetupAccountDto;
}
