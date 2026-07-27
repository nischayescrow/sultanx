import {
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

export class CreateRankProgressDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  prevRank: PlayerRankNo;

  @IsNotEmpty()
  @IsEnum(PlayerRankNo)
  currentRank: PlayerRankNo;

  @IsNotEmpty()
  @IsMongoId()
  gameDataTrnxId: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  changedAt: Date;
}

export class UpdateRankProgressDto extends PartialType(CreateRankProgressDto) {}
