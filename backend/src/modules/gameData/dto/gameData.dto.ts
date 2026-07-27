import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { GameDataSource } from '../schemas/gameData.schema';

export class GameDataComboItemDto {
  @IsNotEmpty()
  @IsMongoId()
  assetRefId: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  quantity: number;
}

export class CreateGameDataDto {
  @IsNotEmpty()
  @IsEnum(GameDataSource)
  source: GameDataSource;

  @IsNotEmpty()
  @IsMongoId()
  assetRefId: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsBoolean()
  isConsumable?: boolean;

  @IsOptional()
  @IsBoolean()
  isTradable?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  expiresAt?: Date;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GameDataComboItemDto)
  comboItems?: GameDataComboItemDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateGameDataDto extends PartialType(CreateGameDataDto) {}
