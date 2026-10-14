import { Type } from 'class-transformer';
import {
  IsEnum,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Min,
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

  @IsOptional()
  @IsString()
  note?: string;
}
