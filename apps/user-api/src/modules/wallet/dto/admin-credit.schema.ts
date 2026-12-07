import * as z from 'zod';
import { WalletCurrency } from '../types/wallet.type';

/**
 * `POST /wallet/admin/credit` (admin website, M26 decision 1): an ADMIN
 * correction through the ledger. The key makes a retried call a replay.
 */
export const adminCreditBody = z.strictObject({
  user_id: z.string().regex(/^[0-9a-f]{24}$/i, 'expected a Mongo user id'),
  currency: z.enum([WalletCurrency.RC, WalletCurrency.RG]),
  amount: z.number().int().min(1).max(1_000_000),
  /** Shown on the audit row; required for every correction. */
  reason: z.string().trim().min(3).max(500),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/, '8–64 letters, digits, - or _'),
});

export type AdminCreditBody = z.infer<typeof adminCreditBody>;
