import { PartialType } from '@nestjs/mapped-types';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { TrxnType } from '../schema/player-inventory.schema';
import { Type } from 'class-transformer';

export class PlayerAssetDto {
  @IsNotEmpty()
  @IsString()
  trxn_id: string;

  @IsNotEmpty()
  @IsEnum(TrxnType)
  trxn_type: TrxnType;
}

export class EquippedBadgesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  1?: PlayerAssetDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  2?: PlayerAssetDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  3?: PlayerAssetDto | null;
}

export class CreatePlayerInventoryDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpAvatarFrame?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownAvatarFrames?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpCharacter?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCharacters?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpNameFrame?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownNameFrames?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpTitle?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownTitles?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedBadgesDto)
  eqpBadges?: EquippedBadgesDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownBadges?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpCar?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCars?: PlayerAssetDto[];
}

export class UpdatePlayerInventoryDto extends PartialType(
  CreatePlayerInventoryDto,
) {}
