import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';
import { PartialType } from '@nestjs/mapped-types';
import { ChallengeResultDto } from './generate-scoreboard.dto';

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

  /** FreeToPlay challenge race results (code + finish position). */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChallengeResultDto)
  microChlWon?: ChallengeResultDto[];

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

  @IsOptional()
  @IsNumber()
  @Min(0)
  highest_single_drift_score?: number;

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
