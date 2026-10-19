import {
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { LedgerAsset, WalletCurrency } from '../types/wallet.type';

export class WalletTransactionsQueryDto {
  @IsOptional()
  @IsEnum(WalletCurrency)
  currency?: WalletCurrency;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number = 0;
}

/** `GET /wallet/ledger?asset&cursor&limit` (newest first). */
export class LedgerQueryDto {
  @IsOptional()
  @IsEnum(LedgerAsset)
  asset?: LedgerAsset;

  /** `nextCursor` from the previous page. */
  @IsOptional()
  @IsMongoId()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
