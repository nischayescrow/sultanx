import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { NT_CONTRACTS, NT_DAILY_REWARD } from './local-notif.plan';

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** One plan entry the client scheduled at session end. */
export class LocalScheduledDto {
  @IsIn([NT_DAILY_REWARD, NT_CONTRACTS])
  nt: string;

  @Matches(DAY_KEY)
  day_key: string;
}

/** One scheduled entry whose time passed before the next open: it was sent. */
export class LocalFiredDto extends LocalScheduledDto {
  @IsISO8601()
  fired_at: string;

  /** The text the device showed (SET-07 "last message"). */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  body?: string;
}

/** `POST /v1/notif/local/report` (BF17). */
export class LocalReportDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => LocalScheduledDto)
  scheduled?: LocalScheduledDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => LocalFiredDto)
  fired?: LocalFiredDto[];
}
