import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDate,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PLATE_AUCTION_DEFAULTS } from '../constants/plate-auction.constants';

/**
 * A bid (STO-25). `amount` is the Captain's max: a plain Bid sends the next
 * minimum; Max bid sends a higher max and the system bids up to it. The full
 * max is held in escrow until close.
 */
export class PlacePlateBidDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount: number;

  @IsString()
  @Length(8, 80)
  idempotencyKey: string;
}

export class CrownBatchPlateDto {
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  country: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]?$/)
  code?: string;

  /** 1–5 digits (leading zeros count) or a 2–12 letter name. */
  @IsString()
  @Matches(/^(\d{1,5}|[A-Za-z]{2,12})$/)
  number: string;
}

/**
 * Live-ops Crown release (#12, #31): a batch of Crown plates. Each plate
 * runs on the Crown rules, or the 2-digit batch rules when it is a 2-digit
 * number without code A; prices, steps and lengths come from admin config.
 */
export class CreateCrownBatchDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PLATE_AUCTION_DEFAULTS.maxBatch)
  @ValidateNested({ each: true })
  @Type(() => CrownBatchPlateDto)
  plates: CrownBatchPlateDto[];

  /**
   * ADM-14 batch type (Ashish Q28): `headline` = Headline / 1-digit (Crown
   * rules), `two_digit` = the #31 2-digit batch. When sent, every plate must
   * run on that type's rules (BATCH_TYPE_MISMATCH otherwise).
   */
  @IsOptional()
  @IsIn(['headline', 'two_digit'])
  batchType?: 'headline' | 'two_digit';

  @IsOptional()
  @IsString()
  @Length(1, 60)
  batchId?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startsAt?: Date;

  /** Crown plates only (2-digit batches are a fixed length). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(168)
  durationHours?: number;
}

/** ADM-14 Batch summary: the 2-digit count for one country's week (#31). */
export class TwoDigitWeekQueryDto {
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  country: string;

  /** Any moment in the week (the batch's Opens); default now. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  at?: Date;
}

export class PlateAuctionIdParamDto {
  @IsMongoId()
  id: string;
}
