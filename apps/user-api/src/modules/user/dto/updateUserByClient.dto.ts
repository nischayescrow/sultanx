import {
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Client PATCH allowlist — liveStatus is socket-owned, not HTTP. */
export class UpdateUserByClientDto {
  @IsOptional()
  @IsString()
  fid?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  lastName?: string;

  @IsOptional()
  @IsString()
  picture?: string;

  @IsOptional()
  @IsNumber()
  tutorialProgress?: number;
}
