import {
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MatchStatus } from '../schemas/match-history.schema';
import { PartialType } from '@nestjs/mapped-types';

export class CreateMatchHistoryDto {
  @IsNotEmpty()
  @IsString()
  roomId: string;

  @IsNotEmpty()
  @IsMongoId()
  gameMode: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  startedAt: Date;

  @IsOptional()
  @IsEnum(MatchStatus)
  status?: MatchStatus;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endedAt?: Date;
}

export class UpdateMatchHistoryDto extends PartialType(CreateMatchHistoryDto) {}
