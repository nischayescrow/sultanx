import * as z from 'zod';
import { localizedText } from './localized-text';

/**
 * LC-R2: Lobby Config cannot change scoring, reward rates, economy values or
 * mode player counts. Strict objects already reject unknown keys; this list
 * gives those keys a clear error and stops them being added to the schema.
 * (Drift Club room size is the one player count that is admin config, H-#10.)
 */
export const LOBBY_FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  'scoring',
  'score',
  'points',
  'exp',
  'xp',
  'rc',
  'lxp',
  'rxp',
  'bpxp',
  'reward',
  'rewards',
  'rate',
  'rates',
  'multiplier',
  'economy',
  'players',
  'player_count',
  'max_players',
]);

export function forbidLobbyKeys(
  value: unknown,
  ctx: z.RefinementCtx,
  path: PropertyKey[],
) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (LOBBY_FORBIDDEN_KEYS.has(key.toLowerCase())) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, key],
        message:
          'LC-R2: Lobby Config cannot change scoring, rewards, economy or player counts',
      });
    }
    forbidLobbyKeys(child, ctx, [...path, key]);
  }
}

/** `ar` optional until Phase 2 (admin decision 2026-10-22). */
const localizedMessage = localizedText(200);

/**
 * LC-R3: a disabled mode is hidden, or shown locked with the admin message
 * and an optional 'Will open by' timer (`opens_at`, display only: the mode
 * opens when an admin switches it on, LC-R7). Versions stored before G02
 * have no `opens_at` and read as null.
 */
const offState = {
  when_off: z.enum(['hidden', 'locked']),
  message: localizedMessage.nullable(),
  opens_at: z.iso.datetime().nullable().default(null),
};

/**
 * Seconds an auto queue waits before bots may fill (LC per-mode sheet,
 * default 30 s). Per mode since 2026-10-22; the queue itself never times out
 * (LC-R1), so there is no queue timeout.
 */
const botFillWait = z.number().int().min(0).max(300);

/** Drift Duel / Elimination (LC per-mode sheet). */
const queuedMode = z.strictObject({
  auto_enabled: z.boolean(),
  custom_enabled: z.boolean(),
  bot_fill_wait_s: botFillWait,
  /**
   * MMR band (±) at the search start; null = no band. BF26 (Maulik §89 #2):
   * the EX-005 control arm A is the GDD baseline (AB Testing #52), so the
   * default is ±100 (migration bf26Ex005MatchmakingBands).
   */
  mmr_band: z.number().int().min(0).max(10_000).nullable(),
  /**
   * BF26 EX-005: the band widens by this much MMR per `mmr_band_widen_every_s`
   * the anchor has waited (A/B Specs: A ±100 widening +25 / 30 s, B ±150
   * widening +50 / 30 s); null = no widening. Default = arm A.
   */
  mmr_band_widen: z.number().int().min(0).max(10_000).nullable().default(25),
  mmr_band_widen_every_s: z.number().int().min(1).max(600).default(30),
  /**
   * BF26 EX-005: the widened band never passes this (A/B Specs: "both cap at
   * ±400 MMR, then normal bot-fill rules"); null = no cap. Default = arm A.
   */
  mmr_band_cap: z.number().int().min(0).max(10_000).nullable().default(400),
  /** New-player pool size in matches (default 10). */
  new_player_pool_matches: z.number().int().min(0).max(1_000),
  ...offState,
});

const trainingMode = z.strictObject({ enabled: z.boolean(), ...offState });

const clubMode = z.strictObject({
  auto_enabled: z.boolean(),
  custom_enabled: z.boolean(),
  ...offState,
});

/** Royal Chase / DHC Mini: post-launch, with a ranked activation switch. */
const rankedSwitchMode = z.strictObject({
  auto_enabled: z.boolean(),
  custom_enabled: z.boolean(),
  bot_fill_wait_s: botFillWait,
  ranked_enabled: z.boolean(),
  ...offState,
});

/** DHC Long: post-launch. */
const plainMode = z.strictObject({
  auto_enabled: z.boolean(),
  custom_enabled: z.boolean(),
  bot_fill_wait_s: botFillWait,
  ...offState,
});

/**
 * `lobby` key: mode availability and operational knobs (Lobby_Config LC-R1–R7,
 * per-mode sheet, incl. the bot-fill wait per mode) and Drift Club room
 * settings (H-#10).
 * Editable by ADMIN and LIVE_OPS (LC-R8).
 */
export const lobbySchema = z
  .strictObject({
    modes: z.strictObject({
      training: trainingMode,
      drift_club: clubMode,
      drift_duel: queuedMode,
      elimination: queuedMode,
      royal_chase: rankedSwitchMode,
      dhc_mini: rankedSwitchMode,
      dhc_long: plainMode,
    }),
    club: z.strictObject({
      /** H-#10: admin config, default 8 (8 = all telemetry slots 0–7). */
      room_size: z.number().int().min(1).max(8),
      /** H-#10: 60 s challenge + 120 s free roam. */
      challenge_s: z.number().int().min(10).max(600),
      roam_s: z.number().int().min(0).max(1_800),
      /** Max concurrent public shards; null = no limit set. */
      max_shards: z.number().int().min(1).max(10_000).nullable(),
      /**
       * Drift Club #59 / LC-R1: room length in minutes (default 60); Auto
       * rooms from creation, Custom rooms from Start. Versions stored before
       * MF9 read as 60.
       */
      room_min: z.number().int().min(1).max(240).default(60),
    }),
  })
  .superRefine((value, ctx) => forbidLobbyKeys(value, ctx, []));

export type LobbyConfig = z.infer<typeof lobbySchema>;

/**
 * Reads a `lobby` version stored before MF1 (one global `bot_fill_wait_s`,
 * per-mode `queue_timeout_s`) in today's shape, so old versions and match
 * snapshots keep resolving. Migration 20261022065035 rewrites the active
 * version; admin writes in the old shape are still rejected.
 */
export function upgradeStoredLobby(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object' || !('bot_fill_wait_s' in stored)) {
    return stored;
  }
  const { bot_fill_wait_s: wait, ...rest } = stored as Record<string, unknown>;
  if (!rest.modes || typeof rest.modes !== 'object') return stored;
  const modes: Record<string, unknown> = {};
  for (const [code, value] of Object.entries(rest.modes)) {
    if (!value || typeof value !== 'object' || !('queue_timeout_s' in value)) {
      modes[code] = value;
      continue;
    }
    const mode: Record<string, unknown> = {
      ...(value as Record<string, unknown>),
      bot_fill_wait_s: wait,
    };
    delete mode.queue_timeout_s;
    modes[code] = mode;
  }
  return { ...rest, modes };
}

const off = { when_off: 'locked' as const, message: null, opens_at: null };
/** LC per-mode sheet default. */
const BOT_FILL_WAIT_S = 30;
const queued = {
  auto_enabled: true,
  custom_enabled: true,
  bot_fill_wait_s: BOT_FILL_WAIT_S,
  // BF26 EX-005 arm A = the GDD baseline (Maulik §89 #2)
  mmr_band: 100,
  mmr_band_widen: 25,
  mmr_band_widen_every_s: 30,
  mmr_band_cap: 400,
  new_player_pool_matches: 10,
  ...off,
};

/** Launch modes on; post-launch modes off and shown locked (UI registry: Visibility). */
export const LOBBY_DEFAULTS: LobbyConfig = {
  modes: {
    training: { enabled: true, ...off },
    drift_club: { auto_enabled: true, custom_enabled: true, ...off },
    drift_duel: { ...queued },
    elimination: { ...queued },
    royal_chase: {
      auto_enabled: false,
      custom_enabled: false,
      bot_fill_wait_s: BOT_FILL_WAIT_S,
      ranked_enabled: false,
      ...off,
    },
    dhc_mini: {
      auto_enabled: false,
      custom_enabled: false,
      bot_fill_wait_s: BOT_FILL_WAIT_S,
      ranked_enabled: false,
      ...off,
    },
    dhc_long: {
      auto_enabled: false,
      custom_enabled: false,
      bot_fill_wait_s: BOT_FILL_WAIT_S,
      ...off,
    },
  },
  club: {
    room_size: 8,
    challenge_s: 60,
    roam_s: 120,
    max_shards: null,
    room_min: 60,
  },
};
