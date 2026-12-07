import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CarGrabConfigStatus,
  CarGrabStackSource,
} from '../schemas/car-grab-config.schema';

export class CarGrabStackEntryDto {
  @IsEnum(CarGrabStackSource)
  source: CarGrabStackSource;

  @IsMongoId()
  sourceId: string;
}

export class CreateCarGrabConfigDto {
  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  configVersion: number;

  @IsOptional()
  @IsEnum(CarGrabConfigStatus)
  status?: CarGrabConfigStatus;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPlayers: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  everyNthChallenge: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  announcementLeadSeconds: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  previousWinnerDelaySeconds: number;

  @IsOptional()
  @IsString()
  announcementText?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CarGrabStackEntryDto)
  stack?: CarGrabStackEntryDto[];
}

export class UpdateCarGrabConfigDto extends PartialType(
  CreateCarGrabConfigDto,
) {}
