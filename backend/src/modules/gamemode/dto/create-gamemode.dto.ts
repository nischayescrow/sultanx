import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { GameModeStatus } from '../schemas/gameMode.schema';

export class CreateGameModeDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  identity: string;

  @IsString()
  @IsNotEmpty()
  purpose: string;

  @IsOptional()
  @IsString()
  map?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  players: number;

  /** Session length in minutes. Defaults to 2 when omitted. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sessionTime?: number;

  @IsOptional()
  @Type(() => Number)
  @IsEnum(GameModeStatus)
  status?: GameModeStatus;
}

export class UpdateGameModeDto extends PartialType(CreateGameModeDto) {}
