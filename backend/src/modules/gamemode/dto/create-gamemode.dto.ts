import { Type } from 'class-transformer';
import { PartialType, PickType } from '@nestjs/mapped-types';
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

/**
 * Only display fields. Identity and code are ids DriftGame and Unity rely
 * on; player counts and session length are design values (Lobby_Config R2).
 * The mode roster is fixed (Game_Modes_Structure KP1). On/off is not here:
 * DriftGame's mode gate reads only the `lobby` key (Lobby Config, MF1).
 */
export class UpdateGameModeDto extends PartialType(
  PickType(CreateGameModeDto, ['name', 'purpose', 'map'] as const),
) {}
