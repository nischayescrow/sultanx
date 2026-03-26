import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { RecentActivityType } from '../schemas/recent-player.schema';

export class CreateRecentPlayerDto {
  @IsNotEmpty()
  @IsString()
  recent_player_id: string;

  @IsNotEmpty()
  @IsEnum(RecentActivityType)
  recent_activity: number;

  @IsOptional()
  meta_data?: Record<string, any>;
}
