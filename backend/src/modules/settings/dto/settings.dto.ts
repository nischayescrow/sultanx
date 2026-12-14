import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  Max,
  Min,
  Validate,
  ValidateIf,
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
  HUD_LAYOUT_V1,
  HUD_LAYOUT_V2,
  HUD_LIMITS,
  hudLayoutProblems,
  hudModeProblems,
  type HudAnchor,
  type HudItemId,
  type HudLayoutItem,
  type HudMode,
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

/** SET-06: one item of the HUD layout (HUD Layout sheet › Saved data). */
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

/** Version 1: no id twice, no EXIT CAR, speedGauge / standings never under 1.00. */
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
 * BF54 Validation #6 on one mode (the mode key is the constraint): only that
 * mode's ids, each once, the steer pair together or the wheel, ≤ 9 items.
 */
@ValidatorConstraint({ name: 'hudModeItems', async: false })
export class HudModeItemsRule implements ValidatorConstraintInterface {
  private static problems(args?: ValidationArguments): string[] {
    const mode = args?.constraints?.[0] as HudMode;
    const value = args?.value as { items?: unknown } | null | undefined;
    if (!value || !Array.isArray(value.items)) return []; // nested checks report it
    return hudModeProblems(mode, value.items as HudLayoutItem[]);
  }

  validate(_value: unknown, args?: ValidationArguments): boolean {
    return HudModeItemsRule.problems(args).length === 0;
  }

  defaultMessage(args?: ValidationArguments): string {
    const mode = String(args?.constraints?.[0]);
    return `hudLayout.modes.${mode}: ${HudModeItemsRule.problems(args).join('; ')}`;
  }
}

/** BF54: one mode's layout. `mirror` = MIRROR on; items as shown. */
export class HudModeLayoutDto {
  @IsBoolean()
  mirror!: boolean;

  @IsArray()
  @ArrayMaxSize(HUD_LIMITS.maxItemsPerMode)
  @ValidateNested({ each: true })
  @Type(() => HudLayoutItemDto)
  items!: HudLayoutItemDto[];
}

/**
 * BF54: only the 6 mode keys (an unknown key is refused by the global
 * forbidNonWhitelisted pipe). A mode left out = its default.
 */
export class HudLayoutModesDto {
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HudModeLayoutDto)
  @Validate(HudModeItemsRule, ['duel'])
  duel?: HudModeLayoutDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HudModeLayoutDto)
  @Validate(HudModeItemsRule, ['elimination'])
  elimination?: HudModeLayoutDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HudModeLayoutDto)
  @Validate(HudModeItemsRule, ['driftClub'])
  driftClub?: HudModeLayoutDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HudModeLayoutDto)
  @Validate(HudModeItemsRule, ['training'])
  training?: HudModeLayoutDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HudModeLayoutDto)
  @Validate(HudModeItemsRule, ['royalChase'])
  royalChase?: HudModeLayoutDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => HudModeLayoutDto)
  @Validate(HudModeItemsRule, ['dhc'])
  dhc?: HudModeLayoutDto;
}

/** Version 2 carries `modes` and no `items`; version 1 the other way round. */
@ValidatorConstraint({ name: 'hudLayoutShape', async: false })
export class HudLayoutShapeRule implements ValidatorConstraintInterface {
  validate(version: unknown, args?: ValidationArguments): boolean {
    const o = args?.object as { items?: unknown; modes?: unknown };
    if (version === HUD_LAYOUT_V2)
      return o.items === undefined && o.modes !== undefined;
    if (version === HUD_LAYOUT_V1)
      return o.modes === undefined && o.items !== undefined;
    return true; // @IsIn reports it
  }

  defaultMessage(): string {
    return 'hudLayout: version 2 sends modes (no items); version 1 sends items';
  }
}

/**
 * SET-06 HUD layout, sent whole on SAVE. Any bad field refuses the whole
 * object (400); nothing of it is stored (Validation #6: the phone keeps its
 * copy).
 * - Version 2 (BF54, one layout per mode): `{ version: 2, updatedAt, modes }`.
 * - Version 1 (BF44 builds): `{ version: 1, updatedAt, items }`, still taken
 *   and copied to every mode (Migration #5).
 */
export class HudLayoutDto {
  @IsInt()
  @IsIn([HUD_LAYOUT_V1, HUD_LAYOUT_V2])
  @Validate(HudLayoutShapeRule)
  version!: number;

  /** When the Captain saved it on the device (ISO 8601). The newest copy wins. */
  @IsISO8601({ strict: true })
  updatedAt!: string;

  @ValidateIf((o: HudLayoutDto) => o.version !== HUD_LAYOUT_V2)
  @IsArray()
  @ArrayMaxSize(HUD_LIMITS.maxItems)
  @ValidateNested({ each: true })
  @Type(() => HudLayoutItemDto)
  @Validate(HudLayoutItemsRule)
  items?: HudLayoutItemDto[];

  @ValidateIf((o: HudLayoutDto) => o.version === HUD_LAYOUT_V2)
  @IsObject()
  @ValidateNested()
  @Type(() => HudLayoutModesDto)
  modes?: HudLayoutModesDto;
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
