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

/** Member action on PATCH /crew/:id. Sent with `playerId`, not with name or tag. */
export enum CrewMemberAction {
  PROMOTE = 0,
  MAKE_LEADER = 1,
  REMOVE = 2,
  DEMOTE = 3,
}

export class CreateCrewDto {
  @IsString()
  @MinLength(1)
  @MaxLength(CREW_NAME_SAFETY_MAX)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z0-9]{2,4}$/, {
    message: 'Crew tag must be letters or numbers',
  })
  tag: string;

  /** Optional: a new Crew always starts with Rukn (CEM-001 = 1). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  emblemId?: number;

  @Type(() => Number)
  @IsEnum(CrewVisibility)
  visibility: CrewVisibility;
}

/** POST /crew/admin: the admin panel's Create crew (staff pick the leader and emblem). */
export class AdminCreateCrewDto {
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

  /** 10-digit player id of the member in the three-dot menu. */
  @IsOptional()
  @Matches(/^\d{10}$/, { message: 'playerId must be a 10-digit playerId' })
  playerId?: string;

  /** 0 promote to officer, 1 make leader, 2 remove from crew, 3 demote officer to member. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([
    CrewMemberAction.PROMOTE,
    CrewMemberAction.MAKE_LEADER,
    CrewMemberAction.REMOVE,
    CrewMemberAction.DEMOTE,
  ])
  memberAction?: CrewMemberAction;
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

/** `GET /crew/name-check?name=` (M21 round 2, SOC-12q / 12r "Name available"). */
export class CrewNameCheckQueryDto {
  @IsString()
  @MaxLength(CREW_NAME_SAFETY_MAX)
  name: string;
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
