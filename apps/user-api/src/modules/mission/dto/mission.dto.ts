import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from '../types/mission.type';

export class CreateMissionDto {
  @IsNotEmpty()
  @IsNumber()
  missionId: number;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsNotEmpty()
  @IsEnum(MissionType)
  type: MissionType;

  @IsOptional()
  @IsNumber()
  @Min(1)
  week?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(1)
  day?: number | null;

  @IsNotEmpty()
  @IsEnum(MissionTaskType)
  taskType: MissionTaskType;

  @IsNotEmpty()
  @IsEnum(MissionMode)
  mode: MissionMode;

  @IsNotEmpty()
  @IsEnum(MissionMatchType)
  matchType: MissionMatchType;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  target: number;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  missionText: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsMongoId()
  rewardId: string;

  @IsOptional()
  @IsEnum(MissionDifficulty)
  difficulty?: MissionDifficulty;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateMissionDto extends PartialType(CreateMissionDto) {}
