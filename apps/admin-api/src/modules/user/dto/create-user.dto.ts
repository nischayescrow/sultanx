import {
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
} from 'class-validator';
import { OmitType, PartialType } from '@nestjs/mapped-types';
import {
  DevicePlatform,
  PlayerRankNo,
  UserAccStatus,
  UserLiveStatus,
  UserRole,
} from '../schemas/user.schema';

export class CreateUserDto {
  @IsOptional()
  @IsString()
  fid?: string;

  @IsOptional()
  @IsString()
  playerId?: string;

  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  picture?: string;

  @IsOptional()
  @IsEnum(UserLiveStatus)
  liveStatus?: UserLiveStatus;

  @IsOptional()
  @IsEnum(DevicePlatform)
  primaryPlatform?: DevicePlatform;

  @IsOptional()
  @IsEnum(UserAccStatus)
  accStatus?: UserAccStatus;

  @IsOptional()
  @IsNumber()
  totalCoins?: number;

  @IsOptional()
  @IsNumber()
  totalTickets?: number;

  @IsOptional()
  @IsNumber()
  totalXp?: number;

  @IsOptional()
  @IsNumber()
  totalDriftScore?: number;

  @IsOptional()
  @IsEnum(PlayerRankNo)
  rank?: PlayerRankNo;

  @IsOptional()
  @IsNumber()
  @Max(50)
  level?: number;

  @IsOptional()
  @IsNumber()
  levelTarget?: number;

  @IsOptional()
  @IsNumber()
  tutorialProgress?: number;
}

/**
 * Reason categories for Users → Block on a Captain (Customer Support rule 17):
 * DriftGame's report reasons (Friend System R27).
 */
export const BAN_REASONS = [
  'harassment',
  'offensive_profile',
  'cheating',
] as const;
export type BanReason = (typeof BAN_REASONS)[number];

/** Role and playerId cannot be changed via user update APIs. */
export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['role', 'playerId'] as const),
) {
  /** Required to block an active Captain: the ban case's reason category. */
  @IsOptional()
  @IsIn(BAN_REASONS)
  ban_reason?: BanReason;

  /** Optional staff note on the ban case. */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  ban_note?: string;
}
