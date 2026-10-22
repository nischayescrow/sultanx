import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { WalletCurrency } from '../types/wallet.type';

export class AdminCreditWalletDto {
  @IsMongoId()
  userId: string;

  @IsEnum(WalletCurrency)
  currency: WalletCurrency;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  amount: number;

  /** Why the currency is granted; required and kept in the audit log. */
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note: string;

  /** Same key = same credit (a retried click is not paid twice). */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  idempotencyKey?: string;
}
