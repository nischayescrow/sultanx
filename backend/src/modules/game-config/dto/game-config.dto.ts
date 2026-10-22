import {
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/** The payload is checked by DriftGame (schema, editors, approval rules). */
export class CreateConfigDraftDto {
  @IsDefined()
  @IsObject()
  payload: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ValidateConfigDto {
  @IsDefined()
  @IsObject()
  payload: Record<string, unknown>;
}

/** Activate and rollback. */
export class ConfigReasonDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** Approve: the approver's password is asked again (decision 2026-10-22). */
export class ConfigApproveDto extends ConfigReasonDto {
  @IsString()
  @MaxLength(128)
  password: string;
}
