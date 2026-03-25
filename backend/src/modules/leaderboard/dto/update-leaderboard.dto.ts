import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class UpdateLeaderboardDto {
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  game_mode?: string;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  totalDriftScore?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  totalXp?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  matchesPlayed?: number;

  @IsOptional()
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  wins?: number;
}
