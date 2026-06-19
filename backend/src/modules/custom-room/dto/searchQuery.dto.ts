import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
import { RoomType } from '@/modules/match-player-data/schemas/match-players-data.schema';

export class SearchQueryDto {
  @IsOptional()
  @IsString()
  @MinLength(1, {
    message: 'Search text must have at least 1 character length!',
  })
  text?: string;

  @IsOptional()
  @IsMongoId()
  gameMode?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsEnum(MatchStatus)
  status?: MatchStatus;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsEnum(RoomType)
  roomType?: RoomType;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true')
  isPrivateRoom?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => (value ? value === 'true' : undefined))
  finished?: boolean;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  page: number = 1;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  limit: number = 20;
}
