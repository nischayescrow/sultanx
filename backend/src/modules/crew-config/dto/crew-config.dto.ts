import { Type } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsOptional, Min } from 'class-validator';
import { CrewConfigStatus } from '../schemas/crew-config.schema';

export class CreateCrewConfigDto {
  @IsEnum(CrewConfigStatus)
  status: CrewConfigStatus;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxMembers: number;

  /** 0 = no per-member season cap. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  memberSeasonRankXpCap?: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxOfficers: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  nameMinLength: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  nameMaxLength: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  tagMinLength: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  tagMaxLength: number;

  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  emblemIds: number[];

  /** Crew #5: open join requests per Captain (default 5). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOpenJoinRequests?: number;

  /** Crew #5: invites per crew per Riyadh day (default 30). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxInvitesPerCrewPerDay?: number;
}

export class UpdateCrewConfigDto {
  @IsOptional()
  @IsEnum(CrewConfigStatus)
  status?: CrewConfigStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxMembers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  memberSeasonRankXpCap?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxOfficers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  nameMinLength?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  nameMaxLength?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  tagMinLength?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  tagMaxLength?: number;

  @IsOptional()
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  emblemIds?: number[];

  /** Crew #5: open join requests per Captain (default 5). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxOpenJoinRequests?: number;

  /** Crew #5: invites per crew per Riyadh day (default 30). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxInvitesPerCrewPerDay?: number;
}
