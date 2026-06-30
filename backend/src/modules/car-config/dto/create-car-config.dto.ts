import { PlayerAssetDto } from '@/modules/player-inventory/dto/create-player-inventory.dto';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateCarConfigDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  assetId: number;

  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => PlayerAssetDto)
  eqpDecals?: PlayerAssetDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PlayerAssetDto)
  eqpRims?: PlayerAssetDto;
}

export class UpdateCarConfigDto extends PartialType(CreateCarConfigDto) {}
