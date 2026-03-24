import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  DoNotFinishReason,
  MatchStatus,
} from '../schemas/match-history.schema';

export class CreateMatchHistoryDto {
  @IsNotEmpty()
  @IsString()
  room_id: string;

  @IsNotEmpty()
  @IsString()
  game_mode: string;

  @IsNotEmpty()
  @IsString()
  map_id: string;

  @IsNotEmpty()
  @IsEnum(MatchStatus)
  status: number;

  @IsNotEmpty()
  @IsDate()
  @Type(() => Date)
  started_at: Date;

  @IsNotEmpty()
  @IsDate()
  @Type(() => Date)
  ended_at: Date;
}
