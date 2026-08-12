import {
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsNumberString,
  IsOptional,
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

  @IsOptional()
  @IsInt()
  @Transform(({ value }) => Number(value))
  @Min(1)
  limit?: number;

  @IsOptional()
  @IsInt()
  @Transform(({ value }) => Number(value))
  @Min(1)
  page?: number;
}

export class FindByUserIdStatsDto {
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
