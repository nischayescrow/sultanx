import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { EquippedDecalDto } from '@/modules/car-config/dto/create-car-config.dto';
import {
  EquippedBadgesDto,
  EquippedPlayerEmotesDto,
} from './create-player-inventory.dto';

/**
 * One car loadout patch inside PATCH /inventory/user/update.
 * Target car: carAssetId → else skin parent → else currently equipped car.
 */
export class UpdateCarConfigByUserItemDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  carAssetId?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquippedDecalDto)
  eqpDecals?: EquippedDecalDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpRims?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpCarSkins?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpExhaustFx?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpUnderglow?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpPlateNumber?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpDriftTail?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpEngineSound?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpHornSound?: number;
}

/**
 * PATCH /inventory/user/update — global `equipped_*` slots (including
 * `equipped_car` → inventory `eqpCar` and `equipped_globalSkin` →
 * inventory `eqpGlobalSkin` + active car-config `eqpCarSkins`) plus optional
 * `car_configs` loadout patches keyed by `carAssetId`.
 */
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
  equipped_nameFrame?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_title?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedBadgesDto)
  equipped_badges?: EquippedBadgesDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedPlayerEmotesDto)
  equipped_playerEmotes?: EquippedPlayerEmotesDto;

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

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_globalSkin?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateCarConfigByUserItemDto)
  car_configs?: UpdateCarConfigByUserItemDto[];
}
