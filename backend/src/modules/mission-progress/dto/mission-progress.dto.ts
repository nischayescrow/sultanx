import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { MissionProgressStatus } from '../../mission/types/mission.type';

export class CreateMissionProgressDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsString()
  missionId: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  progress?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  currentStreak?: number;

  @IsOptional()
  @IsEnum(MissionProgressStatus)
  status?: MissionProgressStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  completedAt?: Date | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  claimedAt?: Date | null;
}

export class UpdateMissionProgressDto extends PartialType(
  CreateMissionProgressDto,
) {}
