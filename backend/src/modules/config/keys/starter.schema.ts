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
 * - No admin board yet (Ashish §38 asked which screen holds it): the generic
 *   config API edits it (Design or Admin).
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
  /** Art an empty Photo slot shows (the grey photo). */
  blank_photo: artKey,
  /** Art an empty Photo Frame slot shows (the plain frame). */
  blank_frame: artKey,
});

export type StarterConfig = z.infer<typeof starterSchema>;

export const STARTER_DEFAULTS: StarterConfig = {
  blank_photo: 'grey_photo',
  blank_frame: 'plain_frame',
};

/** What the profile / friend-card reads send (`blank_art`). */
export interface BlankArtView {
  photo: string;
  photo_frame: string;
}

export function blankArtView(cfg: StarterConfig): BlankArtView {
  return { photo: cfg.blank_photo, photo_frame: cfg.blank_frame };
}

/** The Garage loadout's camelCase twin (`blankArt`). */
export interface GarageBlankArtView {
  photo: string;
  photoFrame: string;
}

export function garageBlankArtView(cfg: StarterConfig): GarageBlankArtView {
  return { photo: cfg.blank_photo, photoFrame: cfg.blank_frame };
}

/**
 * The active `starter` payload, or the defaults when config can't be read
 * (the reads never fail over a placeholder).
 */
export async function starterArt(
  config: { get(key: 'starter'): Promise<StarterConfig> } | null | undefined,
): Promise<StarterConfig> {
  try {
    const active = config ? await config.get('starter') : null;
    if (active?.blank_photo && active.blank_frame) return active;
  } catch {
    // fall through to the defaults
  }
  return STARTER_DEFAULTS;
}
