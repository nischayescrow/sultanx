import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';

export class CreatePlayerlevelDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  level: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  xpToLevel: number;

  @IsString()
  @IsNotEmpty()
  displayName: string;

  @IsString()
  @IsNotEmpty()
  rewardId: string;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(PlayerLevelStatus)
  status?: PlayerLevelStatus;
}

export class UpdatePlayerlevelDto extends PartialType(CreatePlayerlevelDto) {}
