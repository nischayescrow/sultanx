import {
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { Types } from 'mongoose';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

export class CreateRankProgressDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  prevRank: PlayerRankNo;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  currentRank: PlayerRankNo;

  @IsNotEmpty()
  @IsString()
  gameDataTrnxId: Types.ObjectId;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changedAt: Date;
}

export class UpdateRankProgressDto extends PartialType(CreateRankProgressDto) {}
