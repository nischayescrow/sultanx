import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  MissionDifficulty,
  MissionMode,
  MissionTaskType,
  MissionType,
} from '../types/mission.type';

export class SearchMissionQueryDto {
  @IsOptional()
  @IsString()
  @MinLength(1, {
    message: 'Search text must have at least 1 character length!',
  })
  text?: string;

  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' || value === 'all'
      ? undefined
      : Number(value),
  )
  @IsNumber()
  seasonId?: number;

  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' || value === 'all' ? undefined : value,
  )
  @IsEnum(MissionType)
  type?: MissionType;

  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' || value === 'all' ? undefined : value,
  )
  @IsEnum(MissionTaskType)
  taskType?: MissionTaskType;

  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' || value === 'all' ? undefined : value,
  )
  @IsEnum(MissionMode)
  mode?: MissionMode;

  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' || value === 'all' ? undefined : value,
  )
  @IsEnum(MissionDifficulty)
  difficulty?: MissionDifficulty;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === '' || value === 'all')
      return undefined;
    return value === 'true' || value === true;
  })
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  page: number = 0;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  limit: number = 10;
}
