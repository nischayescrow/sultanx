import * as z from 'zod';
import { ART_KEY_PATTERN } from '../../config/keys/starter.schema';

/** Why the change was made: kept on the request and the audit row. */
const reason = z.string().trim().min(3).max(500);

const price = z.number().int().positive().max(1_000_000).nullable();

const rarity = z.enum(['common', 'rare', 'epic', 'legendary', 'royal']);

const artKey = z
  .string()
  .trim()
  .regex(ART_KEY_PATTERN, 'an art key: lower case letters, digits, _ - or .')
  .nullable();

/** ISO date-time, or null = released by a Drop (ADM-11). */
const releaseAt = z.iso.datetime({ offset: true }).nullable();

const text = (max: number) => z.string().trim().min(1).max(max);

/** `GET /catalog/admin/items?tab&q&lifecycle&page&limit`. */
export const listQuery = z.strictObject({
  tab: z
    .enum(['All', 'Cars', 'Identity', 'Car accessories', 'Stickers', 'Utility'])
    .default('All'),
  q: z.string().trim().max(80).optional(),
  lifecycle: z.enum(['draft', 'scheduled', 'live', 'archived']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/** `GET /catalog/admin/next-id?prefix=RIM`. */
export const nextIdQuery = z.strictObject({
  prefix: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/),
});

/** `POST /catalog/admin/items` (and `…/check` with `mode: create`). */
export const createBody = z.strictObject({
  prefix: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/),
  name: text(80),
  description: z.string().trim().max(300).nullable().default(null),
  rarity,
  priceRc: price.default(null),
  priceRg: price.default(null),
  /** Themed cars only: the car model (MDL-###). */
  modelCode: z
    .string()
    .trim()
    .regex(/^MDL-\d{3}$/)
    .nullable()
    .default(null),
  art: artKey.default(null),
  lifecycle: z.enum(['draft', 'scheduled', 'live']).default('draft'),
  releaseAt: releaseAt.default(null),
  reason: reason.optional(),
});

/** `PATCH /catalog/admin/items/:code`: only the fields sent change. */
export const editBody = z.strictObject({
  /** The `rev` the editor read (409 CATALOG_STALE when someone saved in between). */
  rev: z.number().int().min(0),
  name: text(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  art: artKey.optional(),
  rarity: rarity.optional(),
  priceRc: price.optional(),
  priceRg: price.optional(),
  lifecycle: z.enum(['draft', 'scheduled', 'live', 'archived']).optional(),
  releaseAt: releaseAt.optional(),
  /** Required for a price change on a Live item (goes to ADM-15c). */
  reason: reason.optional(),
});

/** `POST /catalog/admin/items/check`: ADM-15b Checks panel, nothing written. */
export const checkBody = z.discriminatedUnion('mode', [
  createBody.extend({ mode: z.literal('create') }),
  editBody.extend({ mode: z.literal('edit'), code: z.string().trim() }),
]);

/** `GET /catalog/admin/price-changes?status&code&page&limit`. */
export const changesQuery = z.strictObject({
  status: z
    .string()
    .trim()
    .regex(/^[a-z,]+$/)
    .optional(),
  code: z.string().trim().max(20).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Approve / reject (ADM-15c). */
export const decideBody = z.strictObject({ reason: reason.optional() });
export const rejectBody = z.strictObject({ reason });

export type ListQuery = z.infer<typeof listQuery>;
export type CreateBody = z.infer<typeof createBody>;
export type EditBody = z.infer<typeof editBody>;
export type CheckBody = z.infer<typeof checkBody>;
export type ChangesQuery = z.infer<typeof changesQuery>;
