import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  Max,
  Min,
  Validate,
  ValidateNested,
  type ValidationArguments,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { Type } from 'class-transformer';
import { STEERING_SCHEMES, type SteeringScheme } from '../types/settings.types';
import {
  HUD_ANCHORS,
  HUD_ITEM_IDS,
  HUD_LIMITS,
  hudLayoutProblems,
  type HudAnchor,
  type HudItemId,
  type HudLayoutItem,
} from '../hud-layout';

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

/** BF44 SET-06: one item of the HUD layout (HUD Layout sheet › Saved data). */
export class HudLayoutItemDto {
  @IsIn(HUD_ITEM_IDS)
  id!: HudItemId;

  @IsIn(HUD_ANCHORS)
  anchor!: HudAnchor;

  /** Centre offset from `anchor`, 1920×1080 reference px. */
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(HUD_LIMITS.x.min)
  @Max(HUD_LIMITS.x.max)
  x!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(HUD_LIMITS.y.min)
  @Max(HUD_LIMITS.y.max)
  y!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(HUD_LIMITS.scale.min)
  @Max(HUD_LIMITS.scale.max)
  scale!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(HUD_LIMITS.opacity.min)
  @Max(HUD_LIMITS.opacity.max)
  opacity!: number;
}

/** No id twice; speedGauge / standings never under 1.00. */
@ValidatorConstraint({ name: 'hudLayoutItems', async: false })
export class HudLayoutItemsRule implements ValidatorConstraintInterface {
  validate(items: unknown): boolean {
    if (!Array.isArray(items)) return true; // @IsArray reports it
    return hudLayoutProblems(items as HudLayoutItem[]).length === 0;
  }

  defaultMessage(args?: ValidationArguments): string {
    const value: unknown = args?.value;
    const items = Array.isArray(value) ? (value as HudLayoutItem[]) : [];
    return `hudLayout.items: ${hudLayoutProblems(items).join('; ')}`;
  }
}

/**
 * BF44 SET-06 HUD layout, sent whole on SAVE. Any bad field refuses the whole
 * object (400); nothing of it is stored.
 */
export class HudLayoutDto {
  @IsInt()
  @Min(1)
  version!: number;

  /** When the Captain saved it on the device (ISO 8601). The newest copy wins. */
  @IsISO8601({ strict: true })
  updatedAt!: string;

  @IsArray()
  @ArrayMaxSize(HUD_LIMITS.maxItems)
  @ValidateNested({ each: true })
  @Type(() => HudLayoutItemDto)
  @Validate(HudLayoutItemsRule)
  items!: HudLayoutItemDto[];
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

  @IsOptional()
  @ValidateNested()
  @Type(() => HudLayoutDto)
  hudLayout?: HudLayoutDto;
}
