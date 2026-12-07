import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { LeaderboardPeriod } from '../schemas/leaderboard.schema';
import type {
  LadderBoardId,
  LadderStatId,
  LadderStatScope,
} from '../types/ladder-board.type';

const LADDER_BOARDS: LadderBoardId[] = [
  'seasonal',
  'friends',
  'duel',
  'elimination',
];
const LADDER_STATS: LadderStatId[] = [
  'high_score',
  'longest_drift',
  'win_streak',
];
const LADDER_SCOPES: LadderStatScope[] = ['season', 'all'];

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
 * GET /leaderboard/table?gameMode=<modeId>&period=<0|1|2>&global=<true|false>
 * - period: 0=TODAY, 1=WEEKLY, 2=SEASON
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

  /** Ranked game mode Mongo ObjectId (DriftDual / Eliminate). Required without `board`. */
  @ValidateIf((o: GetLeaderboardTableQueryDto) => !o.board)
  @IsNotEmpty()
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

  /**
   * M14 boards (GDD Leaderboards): `seasonal` / `friends` RXP ladder, or the
   * `duel` / `elimination` stat boards. Without it the legacy per-mode table
   * above is returned unchanged.
   */
  @IsOptional()
  @IsIn(LADDER_BOARDS)
  board?: LadderBoardId;

  /** Stat boards only (R15). Default `high_score`. */
  @IsOptional()
  @IsIn(LADDER_STATS)
  stat?: LadderStatId;

  /** Stat boards only (R16): `season` (default) or `all`. */
  @IsOptional()
  @IsIn(LADDER_SCOPES)
  scope?: LadderStatScope;

  /** R8: jump to a Captain by name or Player ID. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  search?: string;
}
