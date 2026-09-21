import {
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsNumberString,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  FindByUserGameMode,
  FindByUserRoomType,
  UserStateGameMode,
  UserStateSeasons,
} from '../schemas/match-players-data.schema';

export class FindByUserIdDto {
  @IsOptional()
  @IsString()
  playerId?: string;

  @IsNotEmpty()
  @IsInt()
  @Transform(({ value }) => Number(value))
  @IsEnum(FindByUserRoomType)
  room_type: FindByUserRoomType;

  @IsNotEmpty()
  @IsInt()
  @Transform(({ value }) => Number(value))
  @IsEnum(FindByUserGameMode)
  game_mode: FindByUserGameMode;
}

export class FindByUserIdStatsDto {
  @IsOptional()
  @IsString()
  playerId?: string;

  @IsNotEmpty()
  @IsInt()
  @Transform(({ value }) => Number(value))
  @IsEnum(UserStateGameMode)
  game_mode: UserStateGameMode;

  @IsOptional()
  @IsInt()
  @Transform(({ value }) => Number(value))
  @IsEnum(UserStateSeasons)
  season?: UserStateSeasons;
}

export class FindMatchScoreboardDto {
  @IsNotEmpty()
  @IsMongoId()
  match_id: string;

  /**
   * History subject to highlight with status.
   * Omit → use authenticated caller's playerId.
   */
  @IsOptional()
  @IsString()
  playerId?: string;
}
