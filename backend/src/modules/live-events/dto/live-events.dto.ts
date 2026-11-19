import { IsString, Matches } from 'class-validator';

/** Client purchase key (uuid or similar): a retry with the same key is one purchase. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9:_-]{8,80}$/;

/** `POST /live-events/:id/set/buy` (LIV-05). The price is the server's. */
export class BuyEventSetDto {
  @IsString()
  @Matches(IDEMPOTENCY_KEY)
  idempotencyKey: string;
}
