import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CREW_NAME_SAFETY_MAX, CrewVisibility } from '../schemas/crew.schema';

export class CreateCrewDto {
  @IsString()
  @MinLength(1)
  @MaxLength(CREW_NAME_SAFETY_MAX)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{1,8}$/, {
    message: 'Crew tag must be letters or numbers',
  })
  tag: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  emblemId: number;

  @Type(() => Number)
  @IsEnum(CrewVisibility)
  visibility: CrewVisibility;
}

export class UpdateCrewDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(CREW_NAME_SAFETY_MAX)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{1,8}$/, {
    message: 'Crew tag must be letters or numbers',
  })
  tag?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  emblemId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(CrewVisibility)
  visibility?: CrewVisibility;
}

export class CrewFieldsQueryDto {
  /** Comma-separated crew response keys, e.g. `name,crewCode,members`. */
  @IsOptional()
  @IsString()
  fields?: string;
}

export class CrewInviteTargetsQueryDto {
  @IsIn(['friends', 'recent'])
  tab: 'friends' | 'recent';
}

export class SearchCrewQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  q?: string;
}

export class CrewLeaderboardQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number;
}
