/**
 * BF9 · Per-car Garage slots (rims, underglow, exhaust, trail, plate deco,
 * engine, horn). Asset id 0 is a real item (TRL-001 Sand Scratch, UGL-001
 * White Glow, EXH-001, ENG-001, HRN-001 …); before BF9 these slots used 0 for
 * "empty", so those items could not be equipped.
 *
 * - Stored: `null` = empty (as `eqpPlateNumber` since M16).
 * - Sent to the client: `EMPTY_SLOT` (-1) = empty. Every client build parses
 *   these fields as numbers (the M16 Garage as `int`, which a JSON null
 *   breaks), and older builds already read a negative id as "nothing".
 * - Requests: `null` or a negative id empties a slot.
 *
 * Rollout (old rows, older builds):
 * - rows the BF9 API writes carry `slotEmptyNull: true`; on a row without it
 *   (written before BF9) a 0 is an empty slot. The API upgrades such a row
 *   when it writes it, and `20261121090000-bf9SlotNullEmpty` converts the rest;
 * - a stored 0 the player does not own (asset 0 of that slot's type) can only
 *   be an old empty, so it reads as empty too;
 * - a requested 0 the player does not own is an older build emptying the
 *   slot, so it becomes null; a 0 the player owns is that item.
 */

/** Wire value of an empty per-car slot in responses. */
export const EMPTY_SLOT = -1;

/** Slot field → the owned list it is checked against. */
export const PER_CAR_SLOT_OWN = {
  eqpRims: 'ownRims',
  eqpExhaustFx: 'ownExhaustFx',
  eqpUnderglow: 'ownUnderglows',
  eqpDriftTail: 'ownDriftTails',
  eqpEngineSound: 'ownEngineSounds',
  eqpHornSound: 'ownHornSounds',
  eqpPlateDecoration: 'ownPlateDecorations',
} as const;

export type PerCarSlotField = keyof typeof PER_CAR_SLOT_OWN;

export const PER_CAR_SLOT_FIELDS = Object.keys(
  PER_CAR_SLOT_OWN,
) as PerCarSlotField[];

/** A player inventory (these helpers read its `own*` lists). */
export type SlotOwnership = object;

function ownsAssetZero(inventory: SlotOwnership, field: PerCarSlotField) {
  const owned = (inventory as Record<string, unknown>)[PER_CAR_SLOT_OWN[field]];
  return (
    Array.isArray(owned) &&
    owned.some((a: { assetId?: unknown } | null) => a?.assetId === 0)
  );
}

/** A slot value to store: a whole asset id ≥ 0, else null (empty). */
export function toStoredSlot(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : null;
}

/**
 * A car-config row written before BF9 (no `slotEmptyNull` mark): its 0s, on
 * the row and in its `defaultConfig`, are empty slots.
 */
export function isPreBf9Row(row: object | null | undefined): boolean {
  return (
    (row as { slotEmptyNull?: unknown } | null | undefined)?.slotEmptyNull !==
    true
  );
}

/**
 * One stored slot: its asset id, or null when empty. A 0 reads as empty on a
 * pre-BF9 row (`preBf9`), and, with `inventory`, when the player does not own
 * asset 0 of that type (it can only be an old empty).
 */
export function readSlot(
  config: object | null | undefined,
  field: PerCarSlotField,
  inventory?: SlotOwnership | null,
  preBf9 = false,
): number | null {
  const value = toStoredSlot((config as Record<string, unknown>)?.[field]);
  if (
    value === 0 &&
    (preBf9 || (inventory && !ownsAssetZero(inventory, field)))
  ) {
    return null;
  }
  return value;
}

/** One stored slot as a response sends it: the asset id, or -1 when empty. */
export function slotForClient(
  config: object | null | undefined,
  field: PerCarSlotField,
  inventory?: SlotOwnership | null,
  preBf9 = false,
): number {
  return readSlot(config, field, inventory, preBf9) ?? EMPTY_SLOT;
}

/**
 * The extra `$set` that turns a pre-BF9 row into the BF9 form when the API
 * writes it: every 0 the write leaves alone (row and `defaultConfig`) becomes
 * null, and the row is marked. Empty for a row already marked.
 */
export function bf9RowUpgrade(
  row: object | null | undefined,
  write: object,
): Record<string, unknown> {
  if (!row || !isPreBf9Row(row)) return {};
  const r = row as Record<string, unknown>;
  const w = write as Record<string, unknown>;
  const kit = (r.defaultConfig ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = { slotEmptyNull: true };
  for (const field of PER_CAR_SLOT_FIELDS) {
    if (w[field] === undefined && r[field] === 0) set[field] = null;
    if (kit[field] === 0) set[`defaultConfig.${field}`] = null;
  }
  return set;
}

/**
 * A client's slot request, before validation: null or a negative id empties
 * the slot (null), and a 0 the player does not own is an older build
 * emptying it (null). Fields the request does not name stay absent. Changes
 * `loadout` in place and returns it.
 */
export function normalizeSlotRequest<T extends object>(
  loadout: T,
  inventory: SlotOwnership,
): T {
  const fields = loadout as Record<string, unknown>;
  for (const field of PER_CAR_SLOT_FIELDS) {
    const value = fields[field];
    if (value === undefined) continue;
    if (
      value === null ||
      (typeof value === 'number' && value < 0) ||
      (value === 0 && !ownsAssetZero(inventory, field))
    ) {
      fields[field] = null;
    }
  }
  return loadout;
}
