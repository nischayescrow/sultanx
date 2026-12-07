import { CONFIG_REGISTRY } from './registry';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { ACH_DEFS_DEFAULTS, achDefsSchema } from './ach-defs.schema';
import {
  SEASON_TRAILS_DEFAULTS,
  seasonTrailsSchema,
} from './season-trails.schema';

const clone = () => structuredClone(ACH_DEFS_DEFAULTS);

describe('ach_defs key (MF5)', () => {
  it('is registered: Design edits, no LEAD approval (ADM-46)', () => {
    expect(CONFIG_REGISTRY.ach_defs.schema).toBe(achDefsSchema);
    expect(CONFIG_REGISTRY.ach_defs.editors).toEqual([UserRole.DESIGN]);
    expect(CONFIG_REGISTRY.ach_defs).not.toHaveProperty('approval');
    expect(achDefsSchema.parse(ACH_DEFS_DEFAULTS)).toEqual(ACH_DEFS_DEFAULTS);
  });

  it('defaults = the GDD 2026-10-24 thresholds and the 35 titles TTL-014…048', () => {
    const byId = Object.fromEntries(
      ACH_DEFS_DEFAULTS.achievements.map((a) => [a.id, a]),
    );
    expect(byId['ACH-001'].thresholds).toEqual([1, 10, 50, 200, 500]);
    expect(byId['ACH-002'].thresholds).toEqual([2, 3, 5, 7, 10]);
    expect(byId['ACH-003'].thresholds).toEqual([1, 4, 10, 30, 80]);
    expect(byId['ACH-004'].thresholds).toEqual([1, 5, 15, 60, 150]);
    expect(byId['ACH-005'].thresholds).toEqual([10, 50, 100, 200, 500]);
    expect(byId['ACH-006'].thresholds).toEqual([1, 10, 50, 200, 500]);
    expect(byId['ACH-007'].thresholds).toEqual([
      100_000, 500_000, 1_000_000, 2_000_000, 5_000_000,
    ]);
    expect(byId['ACH-001'].titles).toEqual([
      'TTL-014',
      'TTL-015',
      'TTL-016',
      'TTL-017',
      'TTL-018',
    ]);
    expect(byId['ACH-007'].titles[4]).toBe('TTL-048');
    const all = ACH_DEFS_DEFAULTS.achievements.flatMap((a) => a.titles);
    expect(new Set(all).size).toBe(35);
  });

  it('records the counting scope: Auto Rooms + Drift Club public rooms; Custom Rooms never (R3, R6)', () => {
    expect(ACH_DEFS_DEFAULTS.counting_scope).toEqual({
      rooms: 'auto_rooms',
      drift_club_public_rooms: true,
      custom_rooms: false,
      modes: ['drift_duel', 'elimination', 'drift_club'],
    });
    const custom = clone();
    (custom.counting_scope as { custom_rooms: boolean }).custom_rooms = true;
    expect(achDefsSchema.safeParse(custom).success).toBe(false);
  });

  it.each([
    [
      'thresholds that do not rise',
      (c: ReturnType<typeof clone>) =>
        (c.achievements[1].thresholds = [2, 2, 5, 7, 10]),
    ],
    [
      'four tiers',
      (c: ReturnType<typeof clone>) =>
        (c.achievements[0].thresholds = [1, 10, 50, 200]),
    ],
    [
      'a title used twice',
      (c: ReturnType<typeof clone>) =>
        (c.achievements[1].titles[0] = 'TTL-014'),
    ],
    [
      'an achievement listed twice',
      (c: ReturnType<typeof clone>) =>
        (c.achievements[1].id = 'ACH-001'),
    ],
    [
      'a bad title id',
      (c: ReturnType<typeof clone>) =>
        (c.achievements[0].titles[0] = 'TITLE-1'),
    ],
  ])('refuses %s', (_label, mutate) => {
    const c = clone();
    mutate(c);
    expect(achDefsSchema.safeParse(c).success).toBe(false);
  });

  it('a lower Drift Club threshold validates (set from soft-launch data)', () => {
    const c = clone();
    c.achievements[4].thresholds = [5, 50, 100, 200, 500];
    expect(achDefsSchema.safeParse(c).success).toBe(true);
  });
});

describe('season_trails key (MF5)', () => {
  const trails = (n: number) => ({
    saqr: `TRL-${n}1`,
    fursan: `TRL-${n}2`,
    ameer: `TRL-${n}3`,
    malik: `TRL-${n}4`,
    sultan_x: `TRL-${n}5`,
  });

  it('is registered: Live Ops edits, empty by default', () => {
    expect(CONFIG_REGISTRY.season_trails.editors).toEqual([UserRole.LIVE_OPS]);
    expect(SEASON_TRAILS_DEFAULTS).toEqual({ seasons: [] });
    expect(
      seasonTrailsSchema.safeParse({
        seasons: [
          { season_id: 1, trails: trails(10) },
          { season_id: 2, trails: trails(20) },
        ],
      }).success,
    ).toBe(true);
  });

  it('needs all five tints (Salik has none) and TRL-### ids', () => {
    const { sultan_x: _base, ...four } = trails(10);
    expect(
      seasonTrailsSchema.safeParse({
        seasons: [{ season_id: 1, trails: four }],
      }).success,
    ).toBe(false);
    expect(
      seasonTrailsSchema.safeParse({
        seasons: [
          { season_id: 1, trails: { ...trails(10), salik: 'TRL-100' } },
        ],
      }).success,
    ).toBe(false);
    expect(
      seasonTrailsSchema.safeParse({
        seasons: [{ season_id: 1, trails: { ...trails(10), saqr: 'DEC-001' } }],
      }).success,
    ).toBe(false);
  });

  it('a trail is never re-issued: one id once in the whole key; a season once', () => {
    const reused = seasonTrailsSchema.safeParse({
      seasons: [
        { season_id: 1, trails: trails(10) },
        { season_id: 2, trails: { ...trails(20), malik: 'TRL-104' } },
      ],
    });
    expect(reused.success).toBe(false);
    expect(JSON.stringify(reused.error?.issues)).toMatch(/never re-issued/);
    expect(
      seasonTrailsSchema.safeParse({
        seasons: [
          { season_id: 1, trails: trails(10) },
          { season_id: 1, trails: trails(20) },
        ],
      }).success,
    ).toBe(false);
  });
});
