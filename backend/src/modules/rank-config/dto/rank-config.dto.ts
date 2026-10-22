import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankConfigStatus } from '../schemas/rank-config.schema';

class RankLadderTierDto {
  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  rank: PlayerRankNo;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(3)
  subTierCount: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  xpPerSubTier: number;
}

class RankDemotionDto {
  /** Off per Rank_Algorithm rules 11–14; kept for old documents. */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Max(1)
  softLandingPercent: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  salikLandingXp: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  shieldMatches: number;
}

class RankDecayDto {
  /** Off per Rank_Algorithm rule 15. */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  graceDays: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  xpPerDay: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  floorXp: number;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  appliesToRank: PlayerRankNo;
}

class RankWinStreakTierDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  minWins: number;

  @IsNotEmpty()
  @IsNumber()
  xp: number;
}

class RankEliteDriftTierDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  minScore: number;

  @IsNotEmpty()
  @IsNumber()
  xp: number;
}

class RankSpeedBonusTierDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  minKmh: number;

  @IsNotEmpty()
  @IsNumber()
  xp: number;
}

class DriftDuelRankXpDto {
  @IsNotEmpty()
  @IsNumber()
  winBaseXp: number;

  @IsNotEmpty()
  @IsNumber()
  lossBaseXp: number;

  @IsNotEmpty()
  @IsNumber()
  drawBaseXp: number;

  @IsNotEmpty()
  @IsNumber()
  winVs2PlusHigherMult: number;

  @IsNotEmpty()
  @IsNumber()
  winVs1HigherMult: number;

  @IsNotEmpty()
  @IsNumber()
  sameRankMult: number;

  @IsNotEmpty()
  @IsNumber()
  lossVs1LowerMult: number;

  @IsNotEmpty()
  @IsNumber()
  lossVs2PlusLowerMult: number;

  /** Loss to a higher rank (gap G-02; 1.0 until design confirms). */
  @IsOptional()
  @IsNumber()
  lossVs1HigherMult?: number;

  @IsOptional()
  @IsNumber()
  lossVs2PlusHigherMult?: number;

  @IsNotEmpty()
  @IsNumber()
  winVs1LowerMult: number;

  @IsNotEmpty()
  @IsNumber()
  winVs2PlusLowerMult: number;

  @IsNotEmpty()
  @IsNumber()
  dpDominanceMinRatio: number;

  @IsNotEmpty()
  @IsNumber()
  dpDominanceXp: number;

  @IsNotEmpty()
  @IsNumber()
  dpEdgeMinRatio: number;

  @IsNotEmpty()
  @IsNumber()
  dpEdgeXp: number;

  @IsNotEmpty()
  @IsNumber()
  dpMatchedMinRatio: number;

  @IsNotEmpty()
  @IsNumber()
  dpMatchedXp: number;

  @IsNotEmpty()
  @IsNumber()
  dpBehindMinRatio: number;

  @IsNotEmpty()
  @IsNumber()
  dpBehindXp: number;

  @IsNotEmpty()
  @IsNumber()
  dpDominatedXp: number;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RankEliteDriftTierDto)
  eliteSingleDriftTiers: RankEliteDriftTierDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RankSpeedBonusTierDto)
  speedBonusTiers: RankSpeedBonusTierDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RankWinStreakTierDto)
  winStreakTiers: RankWinStreakTierDto[];

  @IsNotEmpty()
  @IsNumber()
  quitPenaltyXp: number;

  @IsNotEmpty()
  @IsNumber()
  disconnectPenaltyXp: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  disconnectGraceSeconds: number;
}

class EliminationPlacementXpDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  place: number;

  @IsNotEmpty()
  @IsNumber()
  xp: number;
}

class EliminationRankXpDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => EliminationPlacementXpDto)
  placementXp: EliminationPlacementXpDto[];

  @IsNotEmpty()
  @IsNumber()
  lastPlaceXp: number;

  @IsNotEmpty()
  @IsNumber()
  dpTop25Xp: number;

  @IsNotEmpty()
  @IsNumber()
  dpTop50Xp: number;

  @IsNotEmpty()
  @IsNumber()
  dpBottom50Xp: number;

  @IsNotEmpty()
  @IsNumber()
  dpBottom25Xp: number;

  /** Optional DP-standing XP by DP rank (index 0 = highest DP). */
  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  dpPositionXpByRank?: number[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RankEliteDriftTierDto)
  eliteSingleDriftTiers: RankEliteDriftTierDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RankSpeedBonusTierDto)
  speedBonusTiers: RankSpeedBonusTierDto[];

  @IsNotEmpty()
  @IsNumber()
  final3SurvivalXp: number;

  @IsNotEmpty()
  @IsNumber()
  outlastHigherRankXp: number;

  @IsNotEmpty()
  @IsNumber()
  outlastHigherRankMaxXp: number;

  @IsNotEmpty()
  @IsNumber()
  outlastSameRankXp: number;

  @IsNotEmpty()
  @IsNumber()
  outlastSameRankMaxXp: number;

  @IsNotEmpty()
  @IsNumber()
  quitPreFinal3Xp: number;

  @IsNotEmpty()
  @IsNumber()
  quitPostFinal3Xp: number;

  @IsNotEmpty()
  @IsNumber()
  disconnectPenaltyXp: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  disconnectGraceSeconds: number;
}

/** Rank_Algorithm rule 5: Salik/Saqr Duel loss base and no DP penalties. */
class RankLowRankCushionDto {
  @IsArray()
  @IsEnum(PlayerRankNo, { each: true })
  ranks: PlayerRankNo[];

  @IsNotEmpty()
  @IsNumber()
  duelLossBaseXp: number;
}

class RankInputCapsDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxDriftScore: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxHighestSingleDriftScore: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxSpeedKmh: number;
}

export class CreateRankConfigDto {
  @IsOptional()
  @IsNumber()
  @Min(1)
  version?: number;

  @IsOptional()
  @IsEnum(RankConfigStatus)
  status?: RankConfigStatus;

  @IsNotEmpty()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RankLadderTierDto)
  ladder: RankLadderTierDto[];

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => RankDemotionDto)
  demotion: RankDemotionDto;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => RankDecayDto)
  decay: RankDecayDto;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => DriftDuelRankXpDto)
  driftDuel: DriftDuelRankXpDto;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => EliminationRankXpDto)
  elimination: EliminationRankXpDto;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => RankInputCapsDto)
  inputCaps: RankInputCapsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => RankLowRankCushionDto)
  lowRankCushion?: RankLowRankCushionDto;
}

export class UpdateRankConfigDto extends PartialType(CreateRankConfigDto) {}
