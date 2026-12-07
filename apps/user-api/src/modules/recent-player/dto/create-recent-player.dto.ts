import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsObject,
  IsOptional,
} from 'class-validator';
import { RecentActivityType } from '../schemas/recent-player.schema';

export class CreateRecentPlayerDto {
  @IsOptional()
  @IsMongoId()
  userId?: string;

  @IsNotEmpty()
  @IsMongoId()
  recentPlayerId: string;

  @IsNotEmpty()
  @IsEnum(RecentActivityType)
  recentActivity: RecentActivityType;

  @IsOptional()
  @IsObject()
  metaData?: Record<string, any>;
}
