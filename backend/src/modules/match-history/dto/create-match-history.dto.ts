import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MatchStatus } from '../schemas/match-history.schema';
import { PartialType } from '@nestjs/mapped-types';
import { RoomType } from '@/modules/match-player-data/schemas/match-players-data.schema';

export class CreateMatchHistoryDto {
  @IsNotEmpty()
  @IsString()
  room_id: string;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(RoomType)
  room_type?: RoomType;

  @IsOptional()
  @IsBoolean()
  isPrivateRoom?: boolean;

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

export class AdminCreateMatchHistoryDto {
  @IsNotEmpty()
  @IsString()
  roomId: string;

  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  startedAt: Date;

  @IsOptional()
  @IsEnum(MatchStatus)
  status?: MatchStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endedAt?: Date;
}

export class AdminUpdateMatchHistoryDto extends PartialType(
  AdminCreateMatchHistoryDto,
) {}
