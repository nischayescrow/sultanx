import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** ADM-01: username + password (decision 2026-10-22, no two-step code). */
export class EmailLoginDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  username: string;

  @IsNotEmpty()
  @IsString()
  password: string;
}
