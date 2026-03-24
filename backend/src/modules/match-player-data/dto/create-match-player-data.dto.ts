import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
} from 'class-validator';
import { DoNotFinishReason } from '../schemas/match-players-data.schema';

export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsString()
  match_id: string;

  @IsNotEmpty()
  @IsBoolean()
  is_master: boolean;

  @IsNotEmpty()
  @IsString()
  car_id: string;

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

  @IsNotEmpty()
  @IsEnum(DoNotFinishReason)
  dnf_reason: number;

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
  drift_score: Number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  top_speed: Number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  nitro_usage: Number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  crashes: Number;
}
