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
import { PartialType } from '@nestjs/mapped-types';

export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsMongoId()
  match_id: string;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(RoomType)
  room_type?: RoomType;

  @IsOptional()
  @IsBoolean()
  isPrivateRoom?: boolean;

  @IsNotEmpty()
  @IsBoolean()
  is_master: boolean;

  @IsOptional()
  @IsMongoId()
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

  @IsOptional()
  @IsNumber()
  @Min(0)
  longest_drift_time?: number;

  /** Highest single-drift score this match (for RankXP elite bonuses). */
  @IsOptional()
  @IsNumber()
  @Min(0)
  highest_single_drift_score?: number;

  /** Elimination Final-3 survival flag. */
  @IsOptional()
  @IsBoolean()
  reached_final_3?: boolean;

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
