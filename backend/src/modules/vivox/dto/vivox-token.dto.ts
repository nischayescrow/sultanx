import { IsInt, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * `POST /vivox/token` body. Every field is optional here so a missing one gets
 * the contract's 400 `VIVOX_BAD_REQUEST` from the service; the types and
 * lengths still go through the global ValidationPipe (unknown fields: 400).
 */
export class VivoxTokenDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  action?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  from?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  channel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  target?: string;

  @IsOptional()
  @IsInt()
  ttl?: number;
}
