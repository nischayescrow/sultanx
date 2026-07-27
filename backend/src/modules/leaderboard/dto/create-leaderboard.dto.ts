import {
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
} from 'class-validator';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';

export class CreateLeaderboardDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsOptional()
  @IsMongoId()
  gameMode?: string;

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

export class UpdateLeaderboardDto extends PartialType(CreateLeaderboardDto) {}
