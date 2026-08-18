import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';

export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsMongoId()
  matchId: string;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(RoomType)
  roomType?: RoomType;

  @IsOptional()
  @IsBoolean()
  isPrivateRoom?: boolean;

  @IsNotEmpty()
  @IsBoolean()
  isMaster: boolean;

  @IsOptional()
  @IsMongoId()
  carId?: string;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  position: number;

  @IsOptional()
  @IsBoolean()
  stayTop2?: boolean;

  @IsOptional()
  @IsBoolean()
  photoSnaps?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  microChlWon?: number;

  @IsNotEmpty()
  @IsBoolean()
  finished: boolean;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  finishTimeSec: number;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(DoNotFinishReason)
  dnfReason?: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  xp: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  coins: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  driftScore: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  topSpeed: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  longestDriftTime: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  nitroUsage: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  crashes: number;
}

export class UpdateMatchPlayerDataDto extends PartialType(
  CreateMatchPlayerDataDto,
) {}
