import { IsNumber, IsOptional, IsString } from 'class-validator';

/** Client PATCH allowlist — liveStatus is socket-owned, not HTTP. */
export class UpdateUserByClientDto {
  @IsOptional()
  @IsString()
  fcmToken?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  picture?: string;

  @IsOptional()
  @IsNumber()
  tutorialProgress?: number;
}
