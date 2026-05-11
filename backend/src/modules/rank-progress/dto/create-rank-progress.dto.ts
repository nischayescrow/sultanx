import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PlayerRank } from '../schemas/rank-progress.schema';
import { Type } from 'class-transformer';
import { Types } from 'mongoose';

export class CreateRankProgressDto {
  @IsNotEmpty()
  @IsString()
  user_id: string;

  @IsNotEmpty()
  @IsEnum(PlayerRank)
  prev_rank: PlayerRank;

  @IsNotEmpty()
  @IsEnum(PlayerRank)
  current_rank: PlayerRank;

  @IsNotEmpty()
  @IsString()
  reward_trnx_id: Types.ObjectId;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changed_at: Date;
}

export class UpdateRankProgressDto extends PartialType(CreateRankProgressDto) {}
