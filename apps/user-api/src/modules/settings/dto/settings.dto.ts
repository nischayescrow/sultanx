import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  DRIFT_BUTTON_SIDES,
  type DriftButton,
  STEERING_SCHEMES,
  type SteeringScheme,
} from '../types/settings.types';

export class AudioSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  master?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  music?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  sfx?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  voice?: number;
}

export class ControlSettingsDto {
  @IsOptional()
  @IsIn(STEERING_SCHEMES)
  steering?: SteeringScheme;

  @IsOptional()
  @IsIn(DRIFT_BUTTON_SIDES)
  drift_button?: DriftButton;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  sensitivity?: number;
}

export class PrivacySettingsDto {
  @IsOptional()
  @IsBoolean()
  appear_in_viewer_lists?: boolean;
}

/** Partial update; omitted fields keep their stored values. */
export class UpdateSettingsDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => AudioSettingsDto)
  audio?: AudioSettingsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => ControlSettingsDto)
  controls?: ControlSettingsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => PrivacySettingsDto)
  privacy?: PrivacySettingsDto;
}
