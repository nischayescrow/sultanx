import * as z from 'zod';

/**
 * `starter` key (BF11 · Garage System › Starter Loadout + Equip Slots, GDD
 * 2026-11-24): the default blank image an empty Photo / Photo Frame slot
 * shows, "set in the admin panel".
 *
 * - **A placeholder, not an item:** no item ID, not in inventory, not sold,
 *   never listed in the Garage grid. The equipped ids stay -1 (BF10); the
 *   client draws this art for -1 only.
 * - **Same placeholder everywhere:** Garage, Mini-Card and Profile Card (and
 *   every surface that draws a Captain's photo: Lobby card, friend rows,
 *   request / Spectate popups).
 * - Each value is an **art key** the client resolves to art it ships (as
 *   `popups.items[].art`). Defaults: the grey photo + plain frame.
 * - M26c (GDD 2026-11-26, Ashish §38 / §42): edited in **ADM-15 Item catalog
 *   › Defaults** as `starter.default_photo` / `starter.default_frame`; final
 *   art = `Profile_100` (512²) and `Frame_01` (236²), shipped by the client
 *   as the art keys `profile_100` / `frame_01`. BF11's `blank_photo` /
 *   `blank_frame` (temporary art `grey_photo` / `plain_frame`) are read as
 *   the new names (`upgradeStoredStarter`).
 */

/** Art key: lower case letters, digits, `_`, `-` or `.` (1–64 characters). */
export const ART_KEY_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

const artKey = z
  .string()
  .trim()
  .regex(
    ART_KEY_PATTERN,
    'an art key: lower case letters, digits, _ - or . (1-64 characters)',
  );

export const starterSchema = z.strictObject({
  /** Art an empty Photo slot shows (`starter.default_photo`, ADM-15 › Defaults). */
  default_photo: artKey,
  /** Art an empty Photo Frame slot shows (`starter.default_frame`). */
  default_frame: artKey,
});

export type StarterConfig = z.infer<typeof starterSchema>;

/** GDD 2026-11-26 final art: Profile_100 (512²) + Frame_01 (236²). */
export const STARTER_DEFAULTS: StarterConfig = {
  default_photo: 'profile_100',
  default_frame: 'frame_01',
};

/** BF11's temporary art keys (before the final art, Ashish §42 #2). */
export const STARTER_BF11_ART = {
  photo: 'grey_photo',
  frame: 'plain_frame',
} as const;

/**
 * A payload saved before M26c (`blank_photo` / `blank_frame`) read with the
 * GDD names; anything else as it is.
 */
export function upgradeStoredStarter(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return stored;
  }
  const s = stored as Record<string, unknown>;
  if (!('blank_photo' in s) && !('blank_frame' in s)) return stored;
  const { blank_photo, blank_frame, ...rest } = s;
  return {
    ...rest,
    default_photo: rest.default_photo ?? blank_photo,
    default_frame: rest.default_frame ?? blank_frame,
  };
}

/** What the profile / friend-card reads send (`blank_art`). */
export interface BlankArtView {
  photo: string;
  photo_frame: string;
}

export function blankArtView(cfg: StarterConfig): BlankArtView {
  return { photo: cfg.default_photo, photo_frame: cfg.default_frame };
}

/** The Garage loadout's camelCase twin (`blankArt`). */
export interface GarageBlankArtView {
  photo: string;
  photoFrame: string;
}

export function garageBlankArtView(cfg: StarterConfig): GarageBlankArtView {
  return { photo: cfg.default_photo, photoFrame: cfg.default_frame };
}

/**
 * The active `starter` payload, or the defaults when config can't be read
 * (the reads never fail over a placeholder).
 */
export async function starterArt(
  config: { get(key: 'starter'): Promise<StarterConfig> } | null | undefined,
): Promise<StarterConfig> {
  try {
    const raw = config ? await config.get('starter') : null;
    const active = upgradeStoredStarter(raw) as Partial<StarterConfig> | null;
    if (active?.default_photo && active.default_frame) {
      return {
        default_photo: active.default_photo,
        default_frame: active.default_frame,
      };
    }
  } catch {
    // fall through to the defaults
  }
  return STARTER_DEFAULTS;
}
