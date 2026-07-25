import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { MissionProgressStatus } from '../../mission/types/mission.type';

export class CreateMissionProgressTransactionDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @IsNumber()
  missionId: number;

  @IsNotEmpty()
  @IsString()
  missionProgressId: string;

  @IsNotEmpty()
  @IsString()
  rewardId: string;

  @IsOptional()
  @IsEnum(MissionProgressStatus)
  status?: MissionProgressStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  completedAt?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  claimedAt?: Date | null;

  @IsOptional()
  @IsString()
  gameDataTrnxId?: string | null;
}

export class UpdateMissionProgressTransactionDto extends PartialType(
  CreateMissionProgressTransactionDto,
) {}

export class CompleteMissionDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @IsNumber()
  missionId: number;
}

export class ClaimMissionRewardDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @IsNumber()
  missionId: number;
}
