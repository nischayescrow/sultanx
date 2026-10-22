import { IsString, MaxLength, MinLength } from 'class-validator';

/** `POST admin/auth/login/password`: own password after an ADM-47 reset. */
export class NewPasswordDto {
  @IsString()
  @MaxLength(1000)
  challenge: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword: string;
}
