import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
} from '../types/rank-xp.types';

export class EliminationPeerDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsEnum(PlayerRankNo)
  rank: PlayerRankNo;

  @IsNumber()
  @Min(0)
  driftScore: number;

  @IsNumber()
  @Min(1)
  position: number;

  @IsOptional()
  @IsBoolean()
  outlastedByPlayer?: boolean;
}

export class RankXpPreviewDto {
  @IsEnum(RankedMode)
  mode: RankedMode;

  @ValidateIf((o) => o.mode === RankedMode.DRIFT_DUEL)
  @IsEnum(RankMatchOutcome)
  outcome?: RankMatchOutcome;

  @IsEnum(PlayerRankNo)
  playerRank: PlayerRankNo;

  @ValidateIf((o) => o.mode === RankedMode.DRIFT_DUEL)
  @IsEnum(PlayerRankNo)
  opponentRank?: PlayerRankNo;

  @IsNumber()
  @Min(0)
  playerDriftScore: number;

  @ValidateIf((o) => o.mode === RankedMode.DRIFT_DUEL)
  @IsNumber()
  @Min(0)
  opponentDriftScore?: number;

  @IsNumber()
  @Min(0)
  highestSingleDriftScore: number;

  @IsNumber()
  @Min(0)
  topSpeedKmh: number;

  @ValidateIf((o) => o.mode === RankedMode.DRIFT_DUEL)
  @IsNumber()
  @Min(0)
  duelWinStreakBeforeMatch?: number;

  @ValidateIf((o) => o.mode === RankedMode.ELIMINATION)
  @IsNumber()
  @Min(1)
  position?: number;

  @ValidateIf((o) => o.mode === RankedMode.ELIMINATION)
  @IsNumber()
  @Min(2)
  lobbySize?: number;

  @ValidateIf((o) => o.mode === RankedMode.ELIMINATION)
  @IsBoolean()
  reachedFinal3?: boolean;

  @ValidateIf((o) => o.mode === RankedMode.ELIMINATION)
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EliminationPeerDto)
  peers?: EliminationPeerDto[];

  @IsOptional()
  @IsBoolean()
  quitAfterFinal3?: boolean;

  @IsOptional()
  @IsEnum(RankExitKind)
  exitKind?: RankExitKind;
}
