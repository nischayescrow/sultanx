import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Verdict } from '../../rules/types';
import { AntiCheatFlagStatus } from '../../schemas/anti-cheat-flag.schema';

/** ADM-19a queue filters. */
export class AntiCheatFlagQueryDto {
  @IsOptional()
  @IsEnum(AntiCheatFlagStatus)
  status?: AntiCheatFlagStatus;

  @IsOptional()
  @IsEnum(Verdict)
  level?: Verdict;

  /** The Captain's 10-digit player id. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  player_id?: string;

  @IsOptional()
  @IsMongoId()
  match_id?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

/** ADM-19a tiles: Open flags / Voided [PERIOD] / Suspended [PERIOD]. */
export class AntiCheatCountsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

/** Every ADM-19b decision needs a reason (the audit row stores it). */
export class AntiCheatDecisionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

/** ADM-19b Suspend (Anti-Cheat #13): permanent, or a number of days. */
export class AntiCheatSuspendDto extends AntiCheatDecisionDto {
  @IsBoolean()
  permanent: boolean;

  @ValidateIf((o: AntiCheatSuspendDto) => o.permanent === false)
  @IsInt()
  @Min(1)
  @Max(3650)
  duration_days?: number;

  /** Shown to staff only (same as an ADM-18b Suspend note). */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
