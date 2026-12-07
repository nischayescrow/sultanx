import * as z from 'zod';
import { localizedText } from './localized-text';
import { forbidLobbyKeys } from './lobby.schema';
import { findSegment } from '@/modules/notif/notif-segments';

/**
 * ADM-07 Audience (BF34b #5): "all" or one ADM-27 segment id. Only a segment
 * the game can resolve today (`available`) is accepted.
 */
export const popupAudience = z.union([
  z.literal('all'),
  z
    .string()
    .regex(/^SG-\d{2}$/, 'audience must be "all" or a segment id (SG-##)')
    .refine((id) => findSegment(id)?.available === true, {
      message: 'segment is unknown or cannot be targeted yet (ADM-27)',
    }),
]);

/** What the popup button opens (ADM-07 "Target"). */
export const POPUP_TARGET_KINDS = [
  'event',
  'offer',
  'drop',
  'battle_pass',
  'screen',
] as const;
export type PopupTargetKind = (typeof POPUP_TARGET_KINDS)[number];

/**
 * Store offers and drops are offer popups: none before Match 15
 * (Onboarding R4). Battle Pass Premium is the stated exception.
 */
export const OFFER_TARGET_KINDS: ReadonlySet<PopupTargetKind> = new Set([
  'offer',
  'drop',
]);
export const OFFER_POPUP_MIN_MATCHES = 15;

/**
 * Ashish 2026-12-01 rows 14 + 16 (Maulik §104, replaces §102 #3): one
 * global cooldown per Captain across every popup (offer, drop, event,
 * screen); only Battle Pass popups are exempt. The 1-per-session limit and
 * the per-popup caps still apply on top.
 */
export const COOLDOWN_TARGET_KINDS: ReadonlySet<PopupTargetKind> = new Set(
  POPUP_TARGET_KINDS.filter((k) => k !== 'battle_pass'),
);

export const POPUP_PLATFORMS = ['android', 'ios'] as const;
export type PopupPlatform = (typeof POPUP_PLATFORMS)[number];

/** Defaults until Live Ops changes them (admin decision 2026-10-22). */
export const POPUP_DEFAULT_MAX_PER_SESSION = 1;
export const POPUP_DEFAULT_COOLDOWN_H = 24;

const isoInstant = z.iso.datetime();

const popupItem = z
  .strictObject({
    /** Permanent id, `POP-###`. */
    id: z.string().regex(/^POP-\d{3}$/, 'id must be POP-### (permanent)'),
    enabled: z.boolean(),
    target: z.strictObject({
      kind: z.enum(POPUP_TARGET_KINDS),
      /** Event id, offer (BND- / DSC-), drop id or screen id; null for the Battle Pass. */
      ref: z.string().trim().min(1).max(64).nullable(),
    }),
    title: localizedText(60),
    body: localizedText(200),
    /** Button label (ADM-07 "Button label"). */
    cta: localizedText(30),
    /** Art asset key; null = the target's default art. */
    art: z.string().trim().min(1).max(128).nullable(),
    /** Server clock; `from` inclusive, `to` exclusive. */
    window: z.strictObject({ from: isoInstant, to: isoInstant }),
    /** 1 = highest (ADM-07); ties go to the earlier window start. */
    priority: z.number().int().min(1).max(100),
    /** "All Captains" or one ADM-27 segment (BF34b #5). */
    audience: popupAudience,
    platforms: z
      .array(z.enum(POPUP_PLATFORMS))
      .min(1)
      .refine((p) => new Set(p).size === p.length, 'platforms repeat'),
    /** Builds below it never see the popup; null = every build. */
    min_build: z.number().int().min(1).max(2_000_000_000).nullable(),
    /**
     * Times per session for this popup (default 1). Not in the GDD and, with
     * the global limit at 1, it has no effect: kept so stored configs still
     * read, hidden in the admin (Maulik §102 #3).
     */
    per_session: z.number().int().min(1).max(5).default(1),
    /**
     * Not used since Ashish row 14 (Maulik §104): the global
     * `cooldown_h` of the key decides. Kept so stored configs still read;
     * hidden in the admin.
     */
    cooldown_h: z
      .number()
      .int()
      .min(0)
      .max(720)
      .default(POPUP_DEFAULT_COOLDOWN_H),
    /** Optional extra caps per Captain: per Asia/Riyadh day, per window. */
    per_day: z.number().int().min(1).max(24).nullable(),
    per_window: z.number().int().min(1).max(1_000).nullable(),
  })
  .superRefine((item, ctx) => {
    if (Date.parse(item.window.from) >= Date.parse(item.window.to)) {
      ctx.addIssue({
        code: 'custom',
        path: ['window'],
        message: 'window.from must be before window.to',
      });
    }
    if (item.target.kind !== 'battle_pass' && item.target.ref === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['target', 'ref'],
        message: `target.ref is required for ${item.target.kind}`,
      });
    }
  });

export type PopupItem = z.infer<typeof popupItem>;

/**
 * `popups` key: Lobby surfacing popups (Lobby Config R18, Live Events R10,
 * ADM-07; rules decided 2026-10-22: 1 per session, 24 h cooldown, priority,
 * none before Session 1 onboarding ends). Popups never carry rewards (LC-R2).
 * Editable by ADMIN and LIVE_OPS; one admin can act alone (LC-R11).
 */
export const popupsSchema = z
  .strictObject({
    /**
     * Popups per session across all popups: Lobby Config #21 "At most 1
     * surfacing popup per app session" (Maulik §102 #3). 1 = on, 0 = off.
     */
    max_per_session: z.number().int().min(0).max(1),
    /**
     * Ashish rows 14 + 16: hours a Captain waits after any popup before
     * the next popup (default 24). Battle Pass popups
     * are exempt.
     */
    cooldown_h: z
      .number()
      .int()
      .min(0)
      .max(720)
      .default(POPUP_DEFAULT_COOLDOWN_H),
    items: z.array(popupItem).max(50),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.items.forEach((item, i) => {
      if (seen.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'id'],
          message: `duplicate popup id ${item.id}`,
        });
      }
      seen.add(item.id);
    });
    forbidLobbyKeys(value, ctx, []);
  });

export type PopupsConfig = z.infer<typeof popupsSchema>;

/**
 * A stored payload in the §102 #3 shape: a global `max_per_session` above 1
 * (allowed before, up to 5) reads as 1, the GDD limit. A payload stored
 * before row 14 has no global `cooldown_h`: it reads as 24 h.
 */
export function upgradeStoredPopups(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const s = stored as { max_per_session?: unknown; cooldown_h?: unknown };
  const capped = typeof s.max_per_session === 'number' && s.max_per_session > 1;
  const noCooldown = s.cooldown_h === undefined;
  if (!capped && !noCooldown) return stored;
  return {
    ...stored,
    ...(capped ? { max_per_session: 1 } : {}),
    ...(noCooldown ? { cooldown_h: POPUP_DEFAULT_COOLDOWN_H } : {}),
  };
}

export const POPUPS_DEFAULTS: PopupsConfig = {
  max_per_session: POPUP_DEFAULT_MAX_PER_SESSION,
  cooldown_h: POPUP_DEFAULT_COOLDOWN_H,
  items: [],
};

/** Live for `at`: enabled and inside its window. */
export function popupLive(item: PopupItem, at: Date): boolean {
  const t = at.getTime();
  return (
    item.enabled &&
    Date.parse(item.window.from) <= t &&
    t < Date.parse(item.window.to)
  );
}

/**
 * Platform and build filter. A popup with a minimum build is not served when
 * the build is unknown ("older builds never see it").
 */
export function popupFitsClient(
  item: PopupItem,
  client: { build?: number; platform?: PopupPlatform },
): boolean {
  if (client.platform && !item.platforms.includes(client.platform)) {
    return false;
  }
  if (item.min_build !== null) {
    return client.build !== undefined && client.build >= item.min_build;
  }
  return true;
}

/** Priority order: 1 first, then the earlier window start, then id. */
export function byPopupPriority(a: PopupItem, b: PopupItem): number {
  return (
    a.priority - b.priority ||
    Date.parse(a.window.from) - Date.parse(b.window.from) ||
    a.id.localeCompare(b.id)
  );
}
