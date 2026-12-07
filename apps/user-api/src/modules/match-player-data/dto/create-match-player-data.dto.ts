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
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';
import { ChallengeResultDto } from './generate-scoreboard.dto';

/** Join-stub / create path DTO (match-history ensureJoinPlayerRow). */
export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsMongoId()
  match_id: string;

  @IsOptional()
  @IsEnum(RoomType)
  room_type?: RoomType;

  @IsOptional()
  @IsBoolean()
  isPrivateRoom?: boolean;

  @IsNotEmpty()
  @IsNumber()
  position: number;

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

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  finish_time_ms: number;

  @IsOptional()
  @IsEnum(DoNotFinishReason)
  dnf_reason?: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  xp: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  coins: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  drift_score: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  top_speed: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  longest_drift_time?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  highest_single_drift_score?: number;
}
