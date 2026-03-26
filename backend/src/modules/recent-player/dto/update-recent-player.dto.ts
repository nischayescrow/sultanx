import { PartialType } from '@nestjs/mapped-types';
import { CreateRecentPlayerDto } from './create-recent-player.dto';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class UpdateRecentPlayerDto extends PartialType(CreateRecentPlayerDto) {
  @IsOptional()
  @IsString()
  user_id?: string;
}
