import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ClientSession } from 'mongoose';

/**
 * The Event Set (LIV-05) is an RG purchase (Discount Engine #18: RG only). It
 * goes through PC-1's M17 store purchase pipeline: RG ledger debit, the
 * items into the M15 inventory, the idempotency key and `apply` (records the
 * set on the Captain's event row) in one transaction.
 *
 * Bound to `M17EventSetPurchase` (live-events-purchase.adapter.ts).
 * `PendingM17SetPurchase` (refuses with `purchase_unavailable`) stays for unit
 * tests; the dev-only grant (`LiveEventsService.devGrantSet`, off in
 * production) stays for local Play Mode.
 * A purchase never credits RC (CU-R1) and RG is never earned.
 *
 * Adapter contract (Maulik §34):
 * - `spend` = M17 `StorePurchaseService.spend` (kind `event_set`, RG, `deal:
 *   null`, `rg` as the final price). Inside its `apply(session)` it grants each
 *   of `req.items` with `StoreGrantService.grant(userId, item, at, session)`,
 *   then calls this `apply(session)`: debit + order + grants + the set row in
 *   one transaction. An owned item aborts it (409 `ALREADY_OWNED`).
 * - M17 does the RG balance check (`insufficient_rg`) and refuses while
 *   `store.bundles_enabled` is off (`BUNDLES_PAUSED`).
 * - `ordered` = the Captain already has a completed order for `sku` (buy once
 *   per event, §34 #2); checked before `spend`.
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
  /** Sum of the list prices of `items` (the order's list price, Discount Engine #12). */
  listRg: number;
  /** Server time of the purchase (the grants' `at`). */
  at: Date;
  /** Store item code `event_set:<eventId>:BND-###` (§34 #2), from `eventSetSku`. */
  sku: string;
  idempotencyKey: string;
};

export type LiveEventSetSpendResult = { orderId: string; created: boolean };

/** One Event Set per event: the store item code of that event's set. */
export function eventSetSku(eventId: string, bundleId: string): string {
  return `event_set:${eventId}:${bundleId}`;
}

export interface LiveEventPurchasePort {
  spend(
    req: LiveEventSetSpendRequest,
    apply: (session: ClientSession | null) => Promise<void>,
  ): Promise<LiveEventSetSpendResult>;
  /** True when the Captain already has a completed order for `sku`. */
  ordered(userId: string, sku: string): Promise<boolean>;
}

@Injectable()
export class PendingM17SetPurchase implements LiveEventPurchasePort {
  ordered(): Promise<boolean> {
    return Promise.resolve(false);
  }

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
