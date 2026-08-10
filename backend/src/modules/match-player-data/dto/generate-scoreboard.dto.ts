import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MatchOutcome } from '../../score-config/types/score-config.types';
import { Type } from 'class-transformer';

export class ChallengeResultDto {
  @IsNotEmpty()
  @IsString()
  challenge_code: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  challenge_position: number;
}

export class GenerateScoreBoardDto {
  /** Prefer match_id — gameMode is resolved from match-history. */
  @ValidateIf((o: GenerateScoreBoardDto) => !o.game_mode)
  @IsNotEmpty()
  @IsMongoId()
  match_id?: string;

  /** Optional direct gameModes._id when match_id is not sent. */
  @ValidateIf((o: GenerateScoreBoardDto) => !o.match_id)
  @IsNotEmpty()
  @IsMongoId()
  game_mode?: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  drift_score: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  longest_drift_sec: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  peak_speed: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  play_time_sec?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  position?: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  win_streak: number;

  @IsNotEmpty()
  @IsBoolean()
  is_first_match_of_day: boolean;

  @IsOptional()
  @IsBoolean()
  is_early_exit?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChallengeResultDto)
  challenges_results?: ChallengeResultDto[];
}
