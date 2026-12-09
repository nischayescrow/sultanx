import * as z from 'zod';

/**
 * One Lobby background that ships in the game build (Lobby Config #33, sheet
 * Lobby Backgrounds): the client has its art under `key`; admin shows `name`.
 * There is no upload, so a key is added here only when its art ships in a
 * build.
 */
export interface LobbyBackgroundDef {
  key: string;
  name: string;
}

/** Lobby Config #33: the default is Desert Plaza (the current Lobby art). */
export const LOBBY_BACKGROUND_DEFAULT_KEY = 'lobby_bg_desert_plaza';

/**
 * The 5 backgrounds in the build (Lobby Config › Lobby Backgrounds; final
 * spec 2026-12-09), the default first. Keep in step with the Unity registry
 * (`LobbyBackgroundRegistry`).
 */
export const LOBBY_BACKGROUNDS: readonly LobbyBackgroundDef[] = [
  { key: LOBBY_BACKGROUND_DEFAULT_KEY, name: 'Desert Plaza' },
  { key: 'lobby_bg_desert_road', name: 'Desert Road' },
  { key: 'lobby_bg_corniche', name: 'Corniche' },
  { key: 'lobby_bg_desert_crown', name: 'Desert Crown · Royal Circuit' },
  { key: 'lobby_bg_night_falcon', name: 'Night Falcon · City of Lights' },
];

export function isBuildBackground(key: string): boolean {
  return LOBBY_BACKGROUNDS.some((b) => b.key === key);
}

/** Engineering bound on stored schedules, not a GDD rule. */
export const LOBBY_BACKGROUND_MAX_SCHEDULES = 200;

const backgroundKey = z.string().refine(isBuildBackground, {
  message: 'Lobby Config #33: not a background in the build',
});

/** An instant with a zone (`Z` or an offset such as `+03:00`, Asia/Riyadh). */
const instant = z.iso.datetime({ offset: true });

/** A scheduled background: [start_at, end_at) on the server clock (Lobby Config #34). */
const scheduleSchema = z
  .strictObject({
    id: z.string().trim().min(1).max(64),
    key: backgroundKey,
    start_at: instant,
    end_at: instant,
  })
  .refine((s) => Date.parse(s.start_at) < Date.parse(s.end_at), {
    message: 'The end must be after the start',
    path: ['end_at'],
  });

export type LobbyBackgroundSchedule = z.infer<typeof scheduleSchema>;

/**
 * `lobby_background` key (BF42 · Lobby Config #33–35, ADM-51):
 * - `manual_key`: shown when no schedule is live; an admin changes it by hand;
 * - `schedules`: a background + start–end window (server clock). While one is
 *   live it overrides the manual background; when it ends the manual one
 *   returns. Schedules cannot overlap (end = next start is fine).
 * The client gets only the resolved key (`lobby_bg_key` in
 * `GET /config/client`), never the schedules. One admin can act alone; every
 * change is logged (Lobby Config #9–11).
 */
export const lobbyBackgroundSchema = z
  .strictObject({
    manual_key: backgroundKey,
    schedules: z.array(scheduleSchema).max(LOBBY_BACKGROUND_MAX_SCHEDULES),
  })
  .superRefine((value, ctx) => {
    const seen = new Map<string, number>();
    value.schedules.forEach((s, index) => {
      const first = seen.get(s.id);
      if (first !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['schedules', index, 'id'],
          message: `Schedule id "${s.id}" is used twice (schedule ${first + 1})`,
        });
      } else seen.set(s.id, index);
    });
    const order = value.schedules
      .map((s, index) => ({ s, index }))
      .sort((a, b) => Date.parse(a.s.start_at) - Date.parse(b.s.start_at));
    for (let i = 1; i < order.length; i++) {
      const prev = order[i - 1];
      const next = order[i];
      if (Date.parse(next.s.start_at) < Date.parse(prev.s.end_at)) {
        ctx.addIssue({
          code: 'custom',
          path: ['schedules', next.index],
          message: `Lobby Config #34: schedules cannot overlap (overlaps schedule ${prev.index + 1})`,
        });
      }
    }
  });

export type LobbyBackgroundConfig = z.infer<typeof lobbyBackgroundSchema>;

export const LOBBY_BACKGROUND_DEFAULTS: LobbyBackgroundConfig = {
  manual_key: LOBBY_BACKGROUND_DEFAULT_KEY,
  schedules: [],
};

/** What the Lobby shows at an instant and why (admin "Showing now"). */
export interface LiveLobbyBackground {
  key: string;
  source: 'schedule' | 'manual';
  /** The live schedule's id; null for the manual background. */
  schedule_id: string | null;
  /** End of the live schedule (exclusive); null for the manual background. */
  ends_at: string | null;
}

/** True while `at` is inside [start_at, end_at). */
export function scheduleLive(s: LobbyBackgroundSchedule, at: Date): boolean {
  const t = at.getTime();
  return Date.parse(s.start_at) <= t && t < Date.parse(s.end_at);
}

/**
 * Lobby Config #34: the live schedule, else the manual background, else
 * Desert Plaza.
 */
export function liveLobbyBackground(
  config: LobbyBackgroundConfig | null | undefined,
  at: Date,
): LiveLobbyBackground {
  const live = config?.schedules.find((s) => scheduleLive(s, at));
  if (live) {
    return {
      key: live.key,
      source: 'schedule',
      schedule_id: live.id,
      ends_at: live.end_at,
    };
  }
  return {
    key: config?.manual_key || LOBBY_BACKGROUND_DEFAULT_KEY,
    source: 'manual',
    schedule_id: null,
    ends_at: null,
  };
}

/** The next schedule that starts after `at`, or null (ADM-51 "Next schedule"). */
export function nextLobbyBackground(
  config: LobbyBackgroundConfig | null | undefined,
  at: Date,
): LobbyBackgroundSchedule | null {
  const t = at.getTime();
  return (
    [...(config?.schedules ?? [])]
      .filter((s) => Date.parse(s.start_at) > t)
      .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))[0] ??
    null
  );
}
