import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { GameModeStatus } from '../schemas/gameMode.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateGameModeDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsNotEmpty()
  @IsString()
  identity: string;

  @IsNotEmpty()
  @IsString()
  purpose: string;

  @IsOptional()
  @IsString()
  map: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(1)
  players: number;

  @IsOptional()
  @IsEnum(GameModeStatus)
  status?: GameModeStatus;
}

export class UpdateGameModeDto extends PartialType(CreateGameModeDto) {}
