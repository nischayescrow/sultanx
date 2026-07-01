import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MatchStatus } from '../schemas/match-history.schema';

export class FrontEndUpdateMatchDto {
  @IsOptional()
  @IsNotEmpty()
  @IsEnum(MatchStatus)
  status?: MatchStatus;

  @IsOptional()
  @IsNotEmpty()
  @IsDate()
  @Type(() => Date)
  ended_at?: Date;
}
