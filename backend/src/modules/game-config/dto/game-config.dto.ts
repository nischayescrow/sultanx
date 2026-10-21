import {
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** The payload is checked against DriftGame's zod schema for the key. */
export class CreateConfigDraftDto {
  @IsDefined()
  @IsObject()
  payload: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class ActivateConfigDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
