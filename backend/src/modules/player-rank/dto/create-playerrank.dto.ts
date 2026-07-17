import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PlayerRankStatus } from '../schemas/player-rank.schema';

export class CreatePlayerRankDto {
  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  rank: number;

  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  xpToRank: number;

  @IsNotEmpty()
  @IsString()
  displayName: string;

  @IsNotEmpty()
  @IsMongoId()
  rewardId: string;

  @IsOptional()
  @IsEnum(PlayerRankStatus)
  status?: PlayerRankStatus;
}

export class UpdatePlayerRankDto extends PartialType(CreatePlayerRankDto) {}
