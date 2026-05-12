import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { Types } from 'mongoose';
import { PartialType } from '@nestjs/mapped-types';
import { PlayerRankStatus } from '../schemas/player-rank.schema';

export class CreatePlayerRankDto {
  @IsNotEmpty()
  @IsNumber()
  rank: number;

  @IsNotEmpty()
  @IsNumber()
  xpToRank: number;

  @IsNotEmpty()
  @IsString()
  displayName: string;

  @IsNotEmpty()
  @IsString()
  reward_id: Types.ObjectId;

  @IsOptional()
  @IsEnum(PlayerRankStatus)
  status?: PlayerRankStatus;
}

export class UpdatePlayerRankDto extends PartialType(CreatePlayerRankDto) {}
