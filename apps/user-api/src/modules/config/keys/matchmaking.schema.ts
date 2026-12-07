import * as z from 'zod';

/**
 * `matchmaking` key (Lobby Config #29; BF8): the Auto Room queue timings,
 * engineering defaults in server config.
 * - `poll_s`: a searching client polls `GET /matchmaking/queue` this often
 *   (the heartbeat);
 * - `silent_s`: a search with no poll for this long is dropped (disconnect:
 *   no queue hold, Room R31);
 * - `forming_grace_s`: a claimed group whose match row is not there after
 *   this long was never formed (its Captains search again);
 * - `start_window_s`: a queue-formed match must start within this window;
 * - `search_stopped_s`: if the race does not arrive this long after the
 *   countdown, the client shows 'Search stopped' (OK → Lobby, no penalty).
 */
export const matchmakingSchema = z
  .strictObject({
    poll_s: z.number().int().min(1).max(10),
    silent_s: z.number().int().min(5).max(120),
    forming_grace_s: z.number().int().min(10).max(600),
    start_window_s: z.number().int().min(60).max(1800),
    search_stopped_s: z.number().int().min(5).max(120),
  })
  .refine((c) => c.silent_s >= c.poll_s * 2, {
    message: 'silent_s must cover at least two polls',
    path: ['silent_s'],
  });

export type MatchmakingConfig = z.infer<typeof matchmakingSchema>;

/** The GDD values (Lobby Config #29). */
export const MATCHMAKING_DEFAULTS: MatchmakingConfig = {
  poll_s: 2,
  silent_s: 15,
  forming_grace_s: 60,
  start_window_s: 300,
  search_stopped_s: 15,
};
