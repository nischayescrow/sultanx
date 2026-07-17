import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { CreateLocalizedTextDto } from '@/modules/localization/dto/createLocalizedText.dto';
import { PlayerRankStatus } from '../schemas/player-rank.schema';

export class CreatePlayerRankDocDto {
  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  rank: number;

  @IsNotEmpty()
  @IsNumber()
  @IsPositive()
  xpToRank: number;

  @IsNotEmpty()
  @ValidateNested()
  @Type(() => CreateLocalizedTextDto)
  displayName: CreateLocalizedTextDto;

  @IsNotEmpty()
  @IsMongoId()
  rewardId: string;

  @IsOptional()
  @IsEnum(PlayerRankStatus)
  status?: PlayerRankStatus;
}

export class UpdatePlayerRankDocDto extends PartialType(
  CreatePlayerRankDocDto,
) {}
