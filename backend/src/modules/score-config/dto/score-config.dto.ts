import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { ScoreConfigStatus } from '../schemas/score-config.schema';

class WinStreakTierDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  minWins: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  exp: number;
}

class ScoreInputCapsDto {
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxDriftScore: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxPeakSpeed: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxLongestDriftSec: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  maxPlayTimeSec: number;
}

export class CreateScoreConfigDto {
  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  version?: number;

  @IsOptional()
  @IsEnum(ScoreConfigStatus)
  status?: ScoreConfigStatus;

  @IsOptional()
  @IsNumber()
  @Min(1)
  driftPointsPerExp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  driftPointExpPerUnit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  longestDriftBaseSeconds?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  longestDriftExpPerSecond?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  speedBaseSpeed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  speedBaseXp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  speedExponent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  speedCapSpeed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  speedCapXp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  matchWinExp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  matchLossExp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  matchDrawExp?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => WinStreakTierDto)
  winStreakTiers?: WinStreakTierDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  firstMatchOfDayExp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  playTimeBaseSeconds?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  playTimeExpPerSecond?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  softCurrencyRatio?: number;

  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  challenges?: string[];

  @IsOptional()
  @IsBoolean()
  enablePlayTime?: boolean;

  @IsOptional()
  @IsBoolean()
  enableMatchResult?: boolean;

  @IsOptional()
  @IsBoolean()
  enableWinStreak?: boolean;

  @IsOptional()
  @IsBoolean()
  enableFirstMatchOfDay?: boolean;

  @IsOptional()
  @IsBoolean()
  enableChallengeExp?: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => ScoreInputCapsDto)
  inputCaps?: ScoreInputCapsDto;
}

export class UpdateScoreConfigDto extends PartialType(CreateScoreConfigDto) {}
