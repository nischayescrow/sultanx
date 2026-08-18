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

export class UpdateCarConfigByUserItemDto {
  /** Ignored. Theme is selected by `eqpCarSkins` only. */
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

  /** Theme id: which car-config document to patch. */
  @IsNumber()
  @Min(0)
  eqpCarSkins: number;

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
