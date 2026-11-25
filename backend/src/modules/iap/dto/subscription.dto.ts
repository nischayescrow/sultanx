import { IsIn, IsOptional } from 'class-validator';
import type { SubscriptionKind } from '@/modules/config/keys/subscriptions.schema';

/** POST /iap/vaults/claim: one vault, or every vault with a ready claim. */
export class VaultClaimDto {
  @IsOptional()
  @IsIn(['falcon', 'royal'])
  kind?: Extract<SubscriptionKind, 'falcon' | 'royal'>;
}
