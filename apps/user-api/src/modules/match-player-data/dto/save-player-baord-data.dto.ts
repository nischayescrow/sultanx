import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class PlayerBoardDataDto {
  @IsNotEmpty()
  @IsString()
  player_name: string;

  /** Real player numeric id as string, or `"AI"` for bots. */
  @IsNotEmpty()
  @IsString()
  playerId: string;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  drift_score: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  peak_drift_speed: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  longest_drift_time: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  equipped_avatar: number;

  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  equipped_avatarFrame: number;
}

export class ValidatePlayersBoardDataDto {
  @IsNotEmpty()
  @IsMongoId()
  match_id: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PlayerBoardDataDto)
  players: PlayerBoardDataDto[];
}
