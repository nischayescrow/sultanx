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
  AuthType,
  PlayerRank,
  UserAccStatus,
  UserLiveStatus,
} from '../schemas/user.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateUserDto {
  @IsNotEmpty()
  @IsEnum(AuthType)
  auth_type: AuthType;

  @IsNotEmpty()
  @IsString()
  auth_id: string;

  @IsOptional()
  @IsString()
  password?: string;

  @IsOptional()
  @IsString()
  fcmToken?: string;

  @IsOptional()
  @IsBoolean()
  auth_id_verified?: boolean;

  @IsOptional()
  @IsString()
  first_name?: string;

  @IsOptional()
  @IsString()
  last_name?: string;

  @IsOptional()
  @IsString()
  picture?: string;

  @IsOptional()
  @IsNumber()
  avatar_id?: number;

  @IsOptional()
  @IsEnum(UserLiveStatus)
  live_status?: UserLiveStatus;

  @IsOptional()
  @IsEnum(UserAccStatus)
  acc_status?: UserAccStatus;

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
  @IsEnum(PlayerRank)
  rank?: PlayerRank;

  @IsOptional()
  @IsNumber()
  @Max(50)
  level?: number;

  @IsOptional()
  @IsNumber()
  level_target?: number;

  @IsOptional()
  @IsNumber()
  tutorial_progress?: number;
}

export class UpdateUserDto extends PartialType(CreateUserDto) {}
