import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { IAP_PRODUCT_ID } from '@/modules/config/keys/iap.schema';

/**
 * POST /iap/google/verify: the purchase the client got from Google Play
 * Billing. Only the product id and the token: the server works out the RG.
 */
export class IapVerifyDto {
  /** Play product id, e.g. rg_999. */
  @IsString()
  @Matches(IAP_PRODUCT_ID)
  productId: string;

  @IsString()
  @MinLength(10)
  @MaxLength(512)
  purchaseToken: string;
}
