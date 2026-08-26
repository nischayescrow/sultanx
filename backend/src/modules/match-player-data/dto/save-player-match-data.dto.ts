import {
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
import { Type } from 'class-transformer';
import { DoNotFinishReason } from '../schemas/match-players-data.schema';
import { ChallengeResultDto } from './generate-scoreboard.dto';

/**
 * Settle-only body for PATCH /match-player-data/update.
 * Extra client fields are ignored by validation whitelist / unused mapping.
 * Client `xp` / `coins` are accepted for comparison logs only — rewards use
 * scoreboard-calculated totals.
 */
export class SavePlayerMatchDataDto {
  @IsNotEmpty()
  @IsMongoId()
  match_id: string;

  @IsOptional()
  @IsNumber()
  position?: number;

  @IsOptional()
  @IsBoolean()
  stayTop2?: boolean;

  @IsOptional()
  @IsBoolean()
  photoSnaps?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChallengeResultDto)
  microChlWon?: ChallengeResultDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  finish_time?: number;

  @IsOptional()
  @IsEnum(DoNotFinishReason)
  dnf_reason?: number;

  /** Temporary Unity value — logged for comparison only; not applied to wallet. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  xp?: number;

  /** Temporary Unity value — logged for comparison only; not applied to wallet. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  coins?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  drift_score?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  peak_drift_speed?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  longest_drift_time?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  highest_single_drift_score?: number;
}
