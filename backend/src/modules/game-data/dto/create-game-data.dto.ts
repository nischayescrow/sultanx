import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { GameDataSource } from '../schemas/gameData.schema';
import { GameMetaDataDto } from './game-meta-data.dto';

export class CreateGameDataDto {
  @Type(() => Number)
  @IsEnum(GameDataSource)
  source: GameDataSource;

  @IsMongoId()
  assetRefId: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsBoolean()
  isConsumable?: boolean;

  @IsOptional()
  @IsBoolean()
  isTradable?: boolean;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => GameMetaDataDto)
  metaData?: GameMetaDataDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateGameDataDto extends PartialType(CreateGameDataDto) {}
