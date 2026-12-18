import { AssetType } from '../assetData/schemas/assetData.schema';
import { catalogItem, packPhotosOf } from './catalog.data';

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

/**
 * The equipped photo id, or PHO-S01 when the slot reads empty (null / -1).
 * BF70 · TC-304: a photo pack (no picture of its own) reads as its first photo.
 */
export function photoOrStarter(v: unknown): number {
  const id = slot(v) ?? STARTER_PHOTO_ID;
  return packPhotosOf(AssetType.PHOTO, id)[0] ?? id;
}

/** The equipped photo frame id, or PFR-S01 when the slot reads empty. */
export function frameOrStarter(v: unknown): number {
  return slot(v) ?? STARTER_FRAME_ID;
}

/** The identity fields of a profile read (UI 2 ids, else the legacy ones). */
export type IdentitySource = {
  photo_id?: unknown;
  photo_frame_id?: unknown;
  name_frame_id?: unknown;
  avatar_id?: unknown;
  equipped_avatarFrame?: unknown;
  equipped_nameFrame?: unknown;
};

/** A Captain's photo / photo frame / name frame ids on a list row. */
export type IdentityIds = {
  photo_id: number;
  photo_frame_id: number;
  name_frame_id: number;
};

/**
 * A Captain's photo, photo frame and name frame ids for any list row, as the
 * friend card sends them (user report 2026-12-03: the crew rows sent only the
 * legacy `avatar_id` / `equipped_*`, the client drew the board's sample). The
 * UI 2 ids first, else the legacy ones; photo / frame never empty (PHO-S01 /
 * PFR-S01); name frame -1 = none.
 */
export function identityIds(p: IdentitySource | null | undefined): IdentityIds {
  const nf = slot(p?.name_frame_id ?? p?.equipped_nameFrame);
  return {
    photo_id: photoOrStarter(p?.photo_id ?? p?.avatar_id),
    photo_frame_id: frameOrStarter(
      p?.photo_frame_id ?? p?.equipped_avatarFrame,
    ),
    name_frame_id: nf ?? -1,
  };
}
