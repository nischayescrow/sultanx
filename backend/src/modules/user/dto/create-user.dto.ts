import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
} from 'class-validator';
import {
  PlayerRankNo,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';
import { PartialType } from '@nestjs/mapped-types';
import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';

export class CreateUserDto {
  @IsNotEmpty()
  @IsEnum(AuthType)
  authType: AuthType;

  @IsNotEmpty()
  @IsString()
  authId: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsString()
  fcmToken?: string;

  @IsOptional()
  @IsBoolean()
  authIdVerified?: boolean;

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

export class UpdateUserDto extends PartialType(CreateUserDto) {}
