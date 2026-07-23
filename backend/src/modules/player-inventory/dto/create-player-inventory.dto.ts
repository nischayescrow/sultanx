import { PartialType } from '@nestjs/mapped-types';
import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  AssetMetaData,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';

export class PlayerAssetDto {
  @IsNotEmpty()
  @IsEnum(AssetType)
  assetType: AssetType;

  @IsNotEmpty()
  @IsNumber()
  assetId: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  assetName?: CreateLocalizedTextDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AssetMetaData)
  assetMetaData?: AssetMetaData;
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

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownDecals?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownRims?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  ownCarSkins?: PlayerAssetDto[];
}

export class UpdatePlayerInventoryDto extends PartialType(
  CreatePlayerInventoryDto,
) {}
