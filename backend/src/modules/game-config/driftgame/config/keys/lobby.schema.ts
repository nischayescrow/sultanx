// Copied from DriftGame backend/src/modules/config/keys/lobby.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';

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

function forbidKeys(value: unknown, ctx: z.RefinementCtx, path: PropertyKey[]) {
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
    forbidKeys(child, ctx, [...path, key]);
  }
}

const localizedMessage = z.strictObject({
  en: z.string().trim().min(1).max(200),
  ar: z.string().trim().min(1).max(200),
});

/** LC-R3: a disabled mode is hidden, or shown locked with the admin message. */
const offState = {
  when_off: z.enum(['hidden', 'locked']),
  message: localizedMessage.nullable(),
};

/** Seconds; null = not set yet (matchmaking queue is P4, no GDD default). */
const queueTimeout = z.number().int().min(5).max(600).nullable();

/** Drift Duel / Elimination (LC per-mode sheet). */
const queuedMode = z.strictObject({
  auto_enabled: z.boolean(),
  custom_enabled: z.boolean(),
  queue_timeout_s: queueTimeout,
  /** MMR band width; null = not set yet (no GDD default). */
  mmr_band: z.number().int().min(0).max(10_000).nullable(),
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
  queue_timeout_s: queueTimeout,
  ranked_enabled: z.boolean(),
  ...offState,
});

/** DHC Long: post-launch. */
const plainMode = z.strictObject({
  auto_enabled: z.boolean(),
  custom_enabled: z.boolean(),
  queue_timeout_s: queueTimeout,
  ...offState,
});

/**
 * `lobby` key: mode availability and operational knobs (Lobby_Config LC-R1–R7,
 * per-mode sheet), Drift Club room settings (H-#10) and the bot-fill wait (H-D2).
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
    }),
    /** H-D2: seconds a ranked queue waits before bots may fill (default 30). */
    bot_fill_wait_s: z.number().int().min(0).max(300),
  })
  .superRefine((value, ctx) => forbidKeys(value, ctx, []));

export type LobbyConfig = z.infer<typeof lobbySchema>;

const off = { when_off: 'locked' as const, message: null };
const queued = {
  auto_enabled: true,
  custom_enabled: true,
  queue_timeout_s: null,
  mmr_band: null,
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
      queue_timeout_s: null,
      ranked_enabled: false,
      ...off,
    },
    dhc_mini: {
      auto_enabled: false,
      custom_enabled: false,
      queue_timeout_s: null,
      ranked_enabled: false,
      ...off,
    },
    dhc_long: {
      auto_enabled: false,
      custom_enabled: false,
      queue_timeout_s: null,
      ...off,
    },
  },
  club: { room_size: 8, challenge_s: 60, roam_s: 120, max_shards: null },
  bot_fill_wait_s: 30,
};
