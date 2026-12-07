import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankSubTier } from '@/modules/player-rank-state/schemas/player-rank-state.schema';
import { RankProgressReason } from '../schemas/rank-progress.schema';

export class CreateRankProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  prevRank: PlayerRankNo;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  currentRank: PlayerRankNo;

  @IsOptional()
  @IsEnum(RankSubTier)
  prevSubTier?: RankSubTier;

  @IsOptional()
  @IsEnum(RankSubTier)
  currentSubTier?: RankSubTier;

  @IsOptional()
  @IsNumber()
  seasonId?: number;

  @IsOptional()
  @IsEnum(RankProgressReason)
  reason?: RankProgressReason;

  @IsOptional()
  @IsNumber()
  rankXpDelta?: number;

  @IsOptional()
  @IsMongoId()
  matchId?: string;

  @IsOptional()
  @IsMongoId()
  gameDataTrnxId?: string | null;

  @IsOptional()
  @IsBoolean()
  acked?: boolean;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changedAt: Date;
}

export class UpdateRankProgressDto extends PartialType(CreateRankProgressDto) {}
