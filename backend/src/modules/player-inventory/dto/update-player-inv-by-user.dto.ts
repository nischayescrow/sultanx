import { Type } from 'class-transformer';
import {
  IsNumber,
  IsObject,
  IsOptional,
  Min,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { OWN_RES_KEYS } from '../inventory.fields';

/** null clears the slot, a number equips that owned asset into it. */
export class EquippedBadgeSlotsDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  1?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  2?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  3?: number | null;
}

export class EquippedEmoteSlotsDto extends EquippedBadgeSlotsDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  4?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  5?: number | null;
}

@ValidatorConstraint({ name: 'markSeenMap', async: false })
export class MarkSeenMapConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return false;
    }

    return Object.entries(value as Record<string, unknown>).every(
      ([key, ids]) =>
        OWN_RES_KEYS.includes(key) &&
        Array.isArray(ids) &&
        ids.every((id) => typeof id === 'number' && Number.isFinite(id)),
    );
  }

  defaultMessage() {
    return `markSeen must map owned keys (${OWN_RES_KEYS.join(', ')}) to arrays of assetIds`;
  }
}

export class UpdatePlayerInvByUserDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_character?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_avatar?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_avatarFrame?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_nameCard?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_nameFrame?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_title?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_playerTitle?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedBadgeSlotsDto)
  equipped_badges?: EquippedBadgeSlotsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedEmoteSlotsDto)
  equipped_playerEmotes?: EquippedEmoteSlotsDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_victorySpray?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_companion?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_car?: number;

  /** Owned response key -> assetIds whose `isNew` flag should be cleared. */
  @IsOptional()
  @IsObject()
  @Validate(MarkSeenMapConstraint)
  markSeen?: Record<string, number[]>;
}
