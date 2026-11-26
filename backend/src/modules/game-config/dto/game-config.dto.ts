import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsObject,
  IsOptional,
  IsString,
  Matches,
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

/** ADM-13 Friday retro: rest approved candidates (the game checks each id). */
export class StoreRestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @Matches(/^(CAR-\d{3}|[A-Z]{3}-(\d{3}|S\d{2}|M\d{2}))$/, { each: true })
  items: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
