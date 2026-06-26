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
import { PlayerRankName } from '@/modules/user/schemas/user.schema';

export class CreateRankProgressDto {
  @IsNotEmpty()
  @IsString()
  userId: string;

  @IsNotEmpty()
  @IsEnum(PlayerRankName)
  prevRank: PlayerRankName;

  @IsNotEmpty()
  @IsEnum(PlayerRankName)
  currentRank: PlayerRankName;

  @IsNotEmpty()
  @IsString()
  gameDataTrnxId: Types.ObjectId;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changedAt: Date;
}

export class UpdateRankProgressDto extends PartialType(CreateRankProgressDto) {}
