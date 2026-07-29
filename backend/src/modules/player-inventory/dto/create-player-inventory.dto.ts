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

export class EquippedPlayerEmotesDto extends EquippedBadgesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  4?: PlayerAssetDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  5?: PlayerAssetDto | null;
}

export class CreatePlayerInventoryDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  //Player identity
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
  eqpAvatar?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownAvatars?: PlayerAssetDto[];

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
  eqpNameCard?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownNameCards?: PlayerAssetDto[];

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
  @Type(() => PlayerAssetDto)
  eqpPlayerTitle?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownPlayerTitles?: PlayerAssetDto[];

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
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpVictorySpray?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownVictorySprays?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpCompanion?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCompanions?: PlayerAssetDto[];

  //Car
  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpCar?: PlayerAssetDto;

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
