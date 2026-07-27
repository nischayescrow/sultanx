import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MissionProgressStatus,
  MissionType,
} from '../../mission/types/mission.type';

export class MissionProgressItemDto {
  @IsNotEmpty()
  @IsNumber()
  missionId: number;

  @IsNotEmpty()
  @IsEnum(MissionType)
  type: MissionType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  count?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  stateCount?: number;

  @IsOptional()
  @IsEnum(MissionProgressStatus)
  status?: MissionProgressStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  claimedAt?: Date | null;

  @IsOptional()
  @IsString()
  gameDataTrnxId?: string | null;
}

export class CreateMissionProgressDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsNumber()
  seasonId: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MissionProgressItemDto)
  progress?: MissionProgressItemDto[];
}

export class UpdateMissionProgressDto extends PartialType(
  CreateMissionProgressDto,
) {}

export class UpsertMissionProgressItemDto {
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => MissionProgressItemDto)
  item: MissionProgressItemDto;
}

export class ReplaceProgressDto {
  @IsNotEmpty()
  @IsArray()
  @ArrayMinSize(0)
  @ValidateNested({ each: true })
  @Type(() => MissionProgressItemDto)
  progress: MissionProgressItemDto[];
}
