import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { CREW_NAME_SAFETY_MAX, CrewVisibility } from '../schemas/crew.schema';

export enum CrewMemberAction {
  PROMOTE = 0,
  MAKE_LEADER = 1,
  REMOVE = 2,
}

export class CreateCrewDto {
  @IsString()
  @MinLength(1)
  @MaxLength(CREW_NAME_SAFETY_MAX)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]+$/, {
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

  /** 10-digit player id of the crew leader. */
  @Matches(/^\d{10}$/, { message: 'Leader player id must be 10 digits' })
  leaderPlayerId: string;
}

export class UpdateCrewDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(CREW_NAME_SAFETY_MAX)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]+$/, {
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

  @IsOptional()
  @Matches(/^\d{10}$/, { message: 'playerId must be a 10-digit playerId' })
  playerId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([
    CrewMemberAction.PROMOTE,
    CrewMemberAction.MAKE_LEADER,
    CrewMemberAction.REMOVE,
  ])
  memberAction?: CrewMemberAction;
}
