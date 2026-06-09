import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  DoNotFinishReason,
  MatchStatus,
  RoomType,
} from '../schemas/match-history.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateMatchHistoryDto {
  @IsNotEmpty()
  @IsString()
  room_id: string;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(RoomType)
  room_type?: RoomType;

  @IsNotEmpty()
  @IsString()
  game_mode: string;

  @IsNotEmpty()
  @IsDate()
  @Type(() => Date)
  started_at: Date;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(MatchStatus)
  status?: MatchStatus;

  @IsOptional()
  @IsNotEmpty()
  @IsDate()
  @Type(() => Date)
  ended_at?: Date;
}

export class UpdateMatchHistoryDto extends PartialType(CreateMatchHistoryDto) {}
