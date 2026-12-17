import * as z from 'zod';

/** Why the change was made; stored on the version and the audit row. */
const reason = z.string().trim().min(1).max(500).optional();

const version = z.coerce.number().int().min(1).max(1_000_000);

/**
 * BF68 B2: the live version the editor loaded (0 = the registry default, no
 * row yet). Optional: a client that sends none is not checked (see
 * `assertFreshBase`). If the live version is another one by now, a draft,
 * go-live or rollback is refused with 409 CONFIG_STALE_BASE.
 */
const baseVersion = z.coerce.number().int().min(0).max(1_000_000).optional();

/** `POST /config/admin/:key/validate` and `…/drafts`: a full payload of the key. */
export const payloadBody = z
  .strictObject({ payload: z.unknown(), reason, base_version: baseVersion })
  .refine((b) => b.payload !== undefined, 'payload is required');

/** `POST …/versions/:version/approve` and `…/activate`. */
export const reasonOnlyBody = z
  .strictObject({ reason, base_version: baseVersion })
  .optional();

/** `POST /config/admin/:key/rollback`: a retired version to make active again. */
export const rollbackBody = z.strictObject({
  version,
  reason,
  base_version: baseVersion,
});

/** `:version` route param. */
export const versionParam = version;

/** `GET /config/admin/:key/history?limit&page`. */
export const historyQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type PayloadBody = z.infer<typeof payloadBody>;
export type RollbackBody = z.infer<typeof rollbackBody>;
export type HistoryQuery = z.infer<typeof historyQuery>;
