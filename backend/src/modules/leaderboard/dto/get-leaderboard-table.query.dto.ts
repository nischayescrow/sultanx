import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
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
 * GET /leaderboard/table?gameMode=<modeId>&period=<number>&global=<true|false>
 * - global=true  → all players for gameMode + period
 * - global=false → friends + self only for gameMode + period
 */
export class GetLeaderboardTableQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return LeaderboardPeriod.ALL_TIME;
    }
    return Number(value);
  })
  @IsInt()
  @IsEnum(LeaderboardPeriod)
  period: LeaderboardPeriod = LeaderboardPeriod.ALL_TIME;

  /** Game mode Mongo ObjectId. Omit for cross-mode (null gameMode) board. */
  @IsOptional()
  @IsMongoId()
  gameMode?: string;

  /**
   * true  = global board (default)
   * false = friends + self only
   */
  @IsOptional()
  @Transform(({ value }) => toBoolean(value, true))
  @IsBoolean()
  global: boolean = true;
}
