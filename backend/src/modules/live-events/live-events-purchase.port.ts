import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ClientSession } from 'mongoose';

/**
 * The Event Set (LIV-05) is an RG purchase (Discount Engine #18: RG only). It
 * goes through PC-1's M17 store purchase pipeline: RG ledger debit, the
 * items into the M15 inventory, the idempotency key and `apply` (records the
 * set on the Captain's event row) in one transaction.
 *
 * Until M17 is merged the default implementation refuses every purchase
 * (`purchase_unavailable`); tests and local Play Mode use the dev-only grant
 * (`LiveEventsService.devGrantSet`, off in production). Wiring M17 = bind
 * `LIVE_EVENT_PURCHASE` to an M17 adapter in `LiveEventsModule`.
 * A purchase never credits RC (CU-R1) and RG is never earned.
 */
export const LIVE_EVENT_PURCHASE = Symbol('LIVE_EVENT_PURCHASE');

export type LiveEventSetSpendRequest = {
  userId: string;
  eventId: string;
  bundleId: string;
  /** Items to deliver (the ones the Captain does not own yet). */
  items: string[];
  /** RG price from the server's set price (never from the client). */
  rg: number;
  /** Store SKU, e.g. `set:BND-001:ramadan_2027`. */
  sku: string;
  idempotencyKey: string;
};

export type LiveEventSetSpendResult = { orderId: string; created: boolean };

export interface LiveEventPurchasePort {
  spend(
    req: LiveEventSetSpendRequest,
    apply: (session: ClientSession | null) => Promise<void>,
  ): Promise<LiveEventSetSpendResult>;
}

@Injectable()
export class PendingM17SetPurchase implements LiveEventPurchasePort {
  spend(): Promise<LiveEventSetSpendResult> {
    return Promise.reject(
      new ServiceUnavailableException({
        code: 'purchase_unavailable',
        message:
          'Event Set purchases open with the store purchase pipeline (M17).',
      }),
    );
  }
}

/** The dev-only set grant is on outside production when `LIVE_EVENTS_DEV_GRANT=true`. */
export function liveEventsDevGrantEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.NODE_ENV !== 'production' && env.LIVE_EVENTS_DEV_GRANT === 'true';
}
