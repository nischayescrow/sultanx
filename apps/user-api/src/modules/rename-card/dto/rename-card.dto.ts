import { Type } from 'class-transformer';
import { IsIn, IsInt, IsString, Matches } from 'class-validator';

/** `POST /rename-cards/purchase` (STO-27). */
export class BuyRenameCardsDto {
  /** Pack size: 1, 3 or 5 cards (the server holds the price). */
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 3, 5])
  cards!: number;

  /** One per Confirm; a retry with the same key is the same purchase. */
  @IsString()
  @Matches(/^[A-Za-z0-9:_.-]{8,100}$/)
  idempotencyKey!: string;
}
