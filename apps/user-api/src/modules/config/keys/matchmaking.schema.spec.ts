import {
  QUEUE_FORMING_GRACE_MS,
  QUEUE_SILENT_MS,
} from '@/modules/matchmaking/matchmaking.service';
import { MATCHMAKING_DEFAULTS, matchmakingSchema } from './matchmaking.schema';
import { CONFIG_REGISTRY } from './registry';

describe('matchmaking config key (Lobby Config #29, BF8)', () => {
  it('defaults are the GDD values: poll 2 s, silent 15 s, grace 60 s, start window 5 min, Search stopped 15 s', () => {
    expect(MATCHMAKING_DEFAULTS).toEqual({
      poll_s: 2,
      silent_s: 15,
      forming_grace_s: 60,
      start_window_s: 300,
      search_stopped_s: 15,
    });
    expect(CONFIG_REGISTRY.matchmaking.defaults).toBe(MATCHMAKING_DEFAULTS);
    expect(CONFIG_REGISTRY.matchmaking.editors).toEqual([]);
    expect(matchmakingSchema.safeParse(MATCHMAKING_DEFAULTS).success).toBe(
      true,
    );
    expect(QUEUE_SILENT_MS).toBe(15_000);
    expect(QUEUE_FORMING_GRACE_MS).toBe(60_000);
  });

  it('rejects a silent drop shorter than two polls, decimals and extra fields', () => {
    const ok = (patch: object) =>
      matchmakingSchema.safeParse({ ...MATCHMAKING_DEFAULTS, ...patch })
        .success;
    expect(ok({ poll_s: 5, silent_s: 9 })).toBe(false);
    expect(ok({ poll_s: 5, silent_s: 10 })).toBe(true);
    expect(ok({ search_stopped_s: 12.5 })).toBe(false);
    expect(ok({ sweep_s: 2 })).toBe(false);
  });
});
