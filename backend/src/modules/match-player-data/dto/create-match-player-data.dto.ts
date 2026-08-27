import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  DoNotFinishReason,
  RoomType,
} from '../schemas/match-players-data.schema';

class MicroChallengeWonDto {
  @IsNotEmpty()
  @IsString()
  challenge_code: string;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  challenge_position: number;
}

export class CreateMatchPlayerDataDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsMongoId()
  matchId: string;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(RoomType)
  roomType?: RoomType;

  @IsOptional()
  @IsBoolean()
  isPrivateRoom?: boolean;

  @IsNotEmpty()
  @Type(() => Number)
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
  @Type(() => MicroChallengeWonDto)
  microChlWon?: MicroChallengeWonDto[];

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  finishTimeSec: number;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(DoNotFinishReason)
  dnfReason?: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  xp: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  coins: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  driftScore: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  topSpeed: number;

  @IsNotEmpty()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  longestDriftTime: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  highestSingleDriftScore?: number;

  @IsOptional()
  @IsBoolean()
  reachedFinal3?: boolean;

  @IsOptional()
  @IsBoolean()
  settled?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  settledAt?: Date | null;
}

export class UpdateMatchPlayerDataDto extends PartialType(
  CreateMatchPlayerDataDto,
) {}
