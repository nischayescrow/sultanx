import {
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import { RecentActivityType } from '../schemas/recent-player.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateRecentPlayerDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsNotEmpty()
  @IsString()
  recentPlayerId: string;

  @IsNotEmpty()
  @IsEnum(RecentActivityType)
  recentActivity: RecentActivityType;

  @IsOptional()
  @IsObject()
  metaData?: Record<string, any>;
}

export class UpdateRecentPlayerDto extends PartialType(CreateRecentPlayerDto) {}
