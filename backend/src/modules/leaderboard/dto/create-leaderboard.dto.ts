import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';
import { Type } from 'class-transformer';

export class CreateLeaderboardDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsOptional()
  @IsString()
  game_mode?: string;

  @IsNotEmpty()
  @IsEnum(LeaderboardPeriod)
  period: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalDriftScore?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalXp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  matchesPlayed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  wins?: number;
}
