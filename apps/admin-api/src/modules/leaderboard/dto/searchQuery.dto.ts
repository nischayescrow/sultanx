import { Transform } from 'class-transformer';
import { IsMongoId, IsOptional, IsString, MinLength } from 'class-validator';

export class LeaderboardSearchQueryDto {
  @IsOptional()
  @IsString()
  @MinLength(1, {
    message: 'Search text must have at least 1 character length!',
  })
  text?: string;

  @IsOptional()
  @IsMongoId()
  gameMode?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  page: number = 0;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  limit: number = 20;
}
