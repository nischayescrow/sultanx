import { Type } from 'class-transformer';
import {
  IsArray,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { EquippedPlayerEmotesDto } from './create-player-inventory.dto';
import { EquippedDecalDto } from '@/modules/car-config/dto/create-car-config.dto';

/** Per-car slots: `null` or -1 empties a slot; asset id 0 is a real item (BF9). */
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
  @Min(-1)
  eqpRims?: number | null;

  @IsNumber()
  @Min(0)
  eqpCarSkins: number;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpExhaustFx?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpUnderglow?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpPlateNumber?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpDriftTail?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpEngineSound?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpHornSound?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(-1)
  eqpPlateDecoration?: number | null;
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
  equipped_nameFrame?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_title?: number;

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

  /** Ignored. Active car is derived from `equipped_globalSkin`. */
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
