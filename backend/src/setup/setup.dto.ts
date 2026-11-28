import { Type } from 'class-transformer';
import { IsString, Length, MaxLength, ValidateNested } from 'class-validator';
import { UsernameDto } from '../auth/auth.dto.js';

export class SetupAccountDto extends UsernameDto {
  @IsString({ message: 'Enter a password.' }) @MaxLength(128, { message: 'Password must be at most 128 characters.' })
  password: string;
}

export class SetupDto {
  @IsString() @Length(1, 200, { message: 'Enter the setup token from the backend logs.' }) token: string;

  @ValidateNested() @Type(() => SetupAccountDto) admin: SetupAccountDto;

  @ValidateNested() @Type(() => SetupAccountDto) organizer: SetupAccountDto;
}
