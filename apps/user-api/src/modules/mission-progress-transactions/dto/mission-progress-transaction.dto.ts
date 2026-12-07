import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
} from 'class-validator';
import { MissionProgressStatus } from '../../mission/types/mission.type';

export class CreateMissionProgressTransactionDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @IsNumber()
  missionId: number;

  @IsNotEmpty()
  @IsMongoId()
  missionProgressId: string;

  @IsNotEmpty()
  @IsMongoId()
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
  @IsMongoId()
  gameDataTrnxId?: string | null;

  @IsOptional()
  @IsBoolean()
  acked?: boolean;
}

export class UpdateMissionProgressTransactionDto extends PartialType(
  CreateMissionProgressTransactionDto,
) {}

export class CompleteMissionDto {
  @IsNotEmpty()
  @IsMongoId()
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
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @IsNumber()
  missionId: number;
}
