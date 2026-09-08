import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
} from 'class-validator';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';

function toBoolean(value: unknown, defaultValue: boolean): boolean {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1') return true;
    if (v === 'false' || v === '0') return false;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  return defaultValue;
}

/**
 * GET /leaderboard/table?gameMode=<modeId>&period=<1|2|3>&global=<true|false>
 * - period: 1=TODAY, 2=WEEKLY, 3=SEASON
 * - global=true  → all eligible players for gameMode
 * - global=false → friends + self only
 */
export class GetLeaderboardTableQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return LeaderboardPeriod.TODAY;
    }
    return Number(value);
  })
  @IsInt()
  @IsEnum(LeaderboardPeriod)
  period: LeaderboardPeriod = LeaderboardPeriod.TODAY;

  /** Ranked game mode Mongo ObjectId (DriftDual / Eliminate). Required. */
  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  /**
   * true  = global board (default)
   * false = friends + self only
   */
  @IsOptional()
  @Transform(({ value }) => toBoolean(value, true))
  @IsBoolean()
  global: boolean = true;
}
