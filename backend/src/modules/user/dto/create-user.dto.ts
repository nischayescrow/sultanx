import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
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
  fcmToken?: string;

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
  @IsNumber()
  avatarId?: number;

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

  @IsOptional()
  @IsNumber()
  battlePassXp?: number;
}

/** Role and playerId cannot be changed via user update APIs. */
export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['role', 'playerId'] as const),
) {}
