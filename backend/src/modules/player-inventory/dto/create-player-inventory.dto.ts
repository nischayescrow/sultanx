import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class PlayerAssetDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  assetId: number;

  @IsOptional()
  @IsBoolean()
  isNew?: boolean;
}

/** Admin/create path: badge slots store assetIds. */
export class EquippedBadgesDto {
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

export class EquippedPlayerEmotesDto extends EquippedBadgesDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  4?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  5?: number | null;
}

export class CreatePlayerInventoryDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  // Global equip: assetId pointer into the matching own* list

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpCharacter?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCharacters?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpAvatar?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownAvatars?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpAvatarFrame?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownAvatarFrames?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpNameFrame?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownNameFrames?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpTitle?: number | null;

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
  @Type(() => EquippedPlayerEmotesDto)
  eqpPlayerEmotes?: EquippedPlayerEmotesDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownPlayerEmotes?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpVictorySpray?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownVictorySprays?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpCompanion?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCompanions?: PlayerAssetDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  eqpCar?: number | null;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCars?: PlayerAssetDto[];

  //Car accessories
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCarSkins?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownRims?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownDecals?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownExhaustFx?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownUnderglows?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownPlateDecos?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownPlateNumbers?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownDriftTails?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownEngineSounds?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownHornSounds?: PlayerAssetDto[];
}

export class UpdatePlayerInventoryDto extends PartialType(
  CreatePlayerInventoryDto,
) {}
