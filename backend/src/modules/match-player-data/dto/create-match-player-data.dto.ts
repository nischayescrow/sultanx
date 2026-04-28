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
import { DoNotFinishReason } from '../schemas/match-players-data.schema';
import { Type } from 'class-transformer';

export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsString()
  match_id: string;

  @IsNotEmpty()
  @IsBoolean()
  is_master: boolean;

  @IsOptional()
  @IsString()
  car_id?: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  position: number;

  @IsNotEmpty()
  @IsBoolean()
  finished: boolean;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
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
  @Min(0)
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
