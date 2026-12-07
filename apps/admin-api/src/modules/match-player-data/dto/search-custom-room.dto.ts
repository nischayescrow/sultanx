import {
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
import { RoomType } from '../schemas/match-players-data.schema';

export class SearchCustomRoomQueryDto {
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
  @IsEnum(MatchStatus)
  status?: MatchStatus;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsEnum(RoomType)
  roomType?: RoomType;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true')
  isPrivateRoom?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => (value ? value === 'true' : undefined))
  finished?: boolean;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  page: number = 0;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  limit: number = 20;
}
