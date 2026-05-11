import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';
import { Types } from 'mongoose';
import { PartialType } from '@nestjs/mapped-types';

export class CreatePlayerlevelDto {
  @IsNotEmpty() 
  @IsNumber()
  level: number;

  @IsNotEmpty()
  @IsNumber()
  xpToLevel: number;

  @IsNotEmpty()
  @IsString()
  displayName: string;

  @IsNotEmpty()
  @IsString()
  reward_id: Types.ObjectId;

  @IsOptional()
  @IsEnum(PlayerLevelStatus)
  status?: PlayerLevelStatus;
}

export class UpdatePlayerlevelDto extends PartialType(CreatePlayerlevelDto) {}
