import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';

export class LeaderboardSearchQueryDto {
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
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : Number(value),
  )
  @IsEnum(LeaderboardPeriod)
  period?: LeaderboardPeriod;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true')
  globalOnly?: boolean;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  page: number = 0;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  limit: number = 20;
}
