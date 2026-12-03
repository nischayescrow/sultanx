import { catalogItem } from './catalog.data';

/**
 * BF35 (GDD 2026-12-02 · Garage System › Starter Loadout + Equip Slots;
 * Categories #3 / #4): every account owns and has equipped the hidden starter
 * items PHO-S01 Default Photo and PFR-S01 Default Frame, so the Photo and
 * Photo Frame slots are never empty (no null / -1 state). Their art is the
 * `starter` config (ADM-15 Item catalog › Defaults: Profile_100 / Frame_01),
 * sent as `blank_art` / `blankArt` next to the ids.
 *
 * A stored null (an account the BF35 migration has not reached, a deleted
 * read) and the old BF10 -1 both read as the starter item: one place.
 */
export const STARTER_PHOTO_CODE = 'PHO-S01';
export const STARTER_FRAME_CODE = 'PFR-S01';

/** PHO-S01's asset id (photo 901: the -S## series, 900 + n). */
export const STARTER_PHOTO_ID: number =
  catalogItem(STARTER_PHOTO_CODE)?.assetId ?? 901;
/** PFR-S01's asset id (photo frame 901). */
export const STARTER_FRAME_ID: number =
  catalogItem(STARTER_FRAME_CODE)?.assetId ?? 901;

function slot(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** The equipped photo id, or PHO-S01 when the slot reads empty (null / -1). */
export function photoOrStarter(v: unknown): number {
  return slot(v) ?? STARTER_PHOTO_ID;
}

/** The equipped photo frame id, or PFR-S01 when the slot reads empty. */
export function frameOrStarter(v: unknown): number {
  return slot(v) ?? STARTER_FRAME_ID;
}
