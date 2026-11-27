import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ClientSession } from 'mongoose';

/**
 * Battle Pass Premium (1,200 RG), Premium Plus (1,250 RG = Premium + 5
 * tiers, Rules #5a) and tier catch-up (60 / 275 RG, rest 50 per tier; total
 * catch-up spend per pass capped at 1,500, a 0-RG catch-up never reaches
 * this port) are RG spends (Battle Pass S1 Rules #5, #8; Currency System). They go through PC-1's M17 purchase pipeline:
 * RG ledger debit, idempotency key and the grant in one transaction.
 *
 * Until M17 is merged the default implementation refuses every spend
 * (`purchase_unavailable`); tests use the dev-only grant
 * (`BattlePassService.devGrant`, off in production). Wiring M17 = bind
 * `BATTLE_PASS_PURCHASE` to an M17 adapter in `BattlePassModule`.
 * A purchase never credits RC (CU-R1) and RG is never earned.
 */
export const BATTLE_PASS_PURCHASE = Symbol('BATTLE_PASS_PURCHASE');

export type BattlePassSpendRequest = {
  userId: string;
  passId: string;
  kind: 'premium' | 'premium_plus' | 'catch_up';
  /** Catch-up / Premium Plus tiers (0 for Premium). */
  tiers: number;
  /** RG price from the pass config (server-side; never from the client). */
  rg: number;
  /** Store SKU for the receipt / ledger, e.g. `bp:BP1:premium`, `bp:BP1:premium_plus`, `bp:BP1:catch_up:5`. */
  sku: string;
  /** Client idempotency key: a retry with the same key is one purchase. */
  idempotencyKey: string;
};

export type BattlePassSpendResult = {
  /** M17 order / ledger id. */
  orderId: string;
  /** False when this key was already paid (replay). */
  created: boolean;
};

export interface BattlePassPurchasePort {
  /**
   * Debits `rg` RG and runs `apply` (records Premium / tiers on the pass row)
   * in the same transaction; throws on insufficient RG, a guest account or
   * any failure, and then nothing is applied.
   */
  spend(
    req: BattlePassSpendRequest,
    apply: (session: ClientSession | null) => Promise<void>,
  ): Promise<BattlePassSpendResult>;
}

/** Until M17: purchases are not available yet (the dev grant covers tests). */
@Injectable()
export class PendingM17Purchase implements BattlePassPurchasePort {
  spend(): Promise<BattlePassSpendResult> {
    return Promise.reject(
      new ServiceUnavailableException({
        code: 'purchase_unavailable',
        message:
          'Battle Pass purchases open with the store purchase pipeline (M17).',
      }),
    );
  }
}

/** The dev-only grant is on outside production when `BATTLE_PASS_DEV_GRANT=true`. */
export function devGrantEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.BATTLE_PASS_DEV_GRANT === 'true';
}
