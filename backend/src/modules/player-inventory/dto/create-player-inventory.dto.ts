import { PartialType } from '@nestjs/mapped-types';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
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
  user_id: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  equipped_avatarFrame?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  owned_avatarFrame?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  equipped_character?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  owned_character?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  equipped_nameFrame?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  owned_nameFrame?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  equipped_title?: PlayerAssetDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  owned_titles?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedBadgesDto)
  equipped_badges?: EquippedBadgesDto;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  owned_badges?: PlayerAssetDto[];
}

export class UpdatePlayerInventoryDto extends PartialType(
  CreatePlayerInventoryDto,
) {}
