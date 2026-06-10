import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';

export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsString()
  match_id: string;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(RoomType)
  room_type?: RoomType;

  @IsNotEmpty()
  @IsBoolean()
  is_master: boolean;

  @IsOptional()
  @IsString()
  car_id?: string;

  @IsNotEmpty()
  @IsNumber()
  position: number;

  @IsOptional()
  @IsBoolean()
  stayTop2?: boolean;

  @IsOptional()
  @IsBoolean()
  photoSnaps?: boolean;

  @IsOptional()
  @IsNumber()
  microChlWon?: number;

  @IsNotEmpty()
  @IsBoolean()
  finished: boolean;

  @IsNotEmpty()
  @IsNumber()
  finish_time_ms: number;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  finishedAt?: Date;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(DoNotFinishReason)
  dnf_reason?: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  xp: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  coins: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  drift_score: number;

  @IsNotEmpty()
  @IsNumber()
  top_speed: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  nitro_usage: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  crashes: number;
}

export class UpdateMatchPlayerDataDto extends PartialType(
  CreateMatchPlayerDataDto,
) {}
