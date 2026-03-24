import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LeaderboardScope } from '../schemas/leaderboard.schema';

export class CreateLeaderboardDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsEnum(LeaderboardScope)
  scope: number;

  @IsOptional()
  @IsNotEmpty()
  @IsString()
  game_mode?: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  totalDriftScore: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  totalXp: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  matchesPlayed: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  wins: number;
}
