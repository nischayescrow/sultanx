import { Type } from 'class-transformer';
import {
  IsEnum,
  IsMongoId,
  IsNumber,
  IsString,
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
  @IsNumber()
  @Min(1)
  amount: number;

  /** Why the currency is granted; required and kept in the audit log. */
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note: string;
}
