import { PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CreateParticipatedPlayerDto,
  CreatePlayerRewardsDto,
  CreatePlayerStateDto,
} from './create-match-history.dto';
import { MatchStatus } from '../schemas/match-history.schema';
import { Types } from 'mongoose';

export class UpdateParticipatedPlayerDto extends PartialType(
  CreateParticipatedPlayerDto,
) {
  @IsNotEmpty()
  @IsString()
  id: string;
}
export class UpdatePlayerRewardsDto extends PartialType(
  CreatePlayerRewardsDto,
) {}

export class UpdatePlayerStateDto extends PartialType(CreatePlayerStateDto) {}

export class UpdateMatchHistoryDto {
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  room_id?: string;

  @IsOptional()
  @IsNotEmpty()
  @IsString()
  game_mode?: string;

  @IsOptional()
  @IsNotEmpty()
  @IsString()
  map_id?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateParticipatedPlayerDto)
  players?: UpdateParticipatedPlayerDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdatePlayerRewardsDto)
  rewards?: UpdatePlayerRewardsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdatePlayerStateDto)
  state?: UpdatePlayerStateDto;

  @IsOptional()
  @IsNotEmpty()
  @IsEnum(MatchStatus)
  status?: number;

  @IsOptional()
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  started_at?: Date;

  @IsOptional()
  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  ended_at?: Date;
}
