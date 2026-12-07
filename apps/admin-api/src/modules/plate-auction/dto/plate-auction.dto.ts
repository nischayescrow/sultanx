import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  PLATE_AUCTION_STATUSES,
  PLATE_COUNTRIES,
  type PlateAuctionStatus,
} from '../types/plate-auction.type';

/** ADM-14 list filter (DriftGame `GET plate-auction/admin`). */
export class ListPlateAuctionsQueryDto {
  @IsOptional()
  @IsIn(PLATE_AUCTION_STATUSES)
  status?: PlateAuctionStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

/** ADM-14 Batch summary: the 2-digit count for one country's week (#31). */
export class TwoDigitWeekQueryDto {
  @IsIn(PLATE_COUNTRIES)
  country: string;

  /** Any moment in the week (the batch's Opens); default now. */
  @IsOptional()
  @IsDateString()
  at?: string;
}

/** One Crown plate: a GCC country, an optional code letter and 1–5 digits or a 2–12 letter name. */
export class CrownBatchPlateDto {
  @IsIn(PLATE_COUNTRIES)
  country: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]?$/)
  code?: string;

  @IsString()
  @Matches(/^(\d{1,5}|[A-Za-z]{2,12})$/)
  number: string;
}

/**
 * A Crown batch release (Number Plate Economy #12, #31). DriftGame checks
 * that every plate is on the Crown list, unowned and not in an auction, the
 * Crown length (24–72 h) and the 2-digit weekly cap per country.
 */
export class CreateCrownBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CrownBatchPlateDto)
  plates: CrownBatchPlateDto[];

  /** ADM-14 batch type: Headline / 1-digit (Crown rules) or the #31 2-digit batch; DriftGame checks every plate fits. */
  @IsOptional()
  @IsIn(['headline', 'two_digit'])
  batchType?: 'headline' | 'two_digit';

  @IsOptional()
  @IsString()
  @Length(1, 60)
  batchId?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  /** Crown plates only; a 2-digit batch runs the fixed `plates.two_digit.hours`. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(168)
  durationHours?: number;
}
