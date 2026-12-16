import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '../config.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '../testing/in-memory-config.repos';
import { CONFIG_REGISTRY } from './registry';
import {
  carryPctFor,
  LAUNCH_SUB_TIER_SIZE,
  RANK_DEFAULTS,
  RankConfig,
  rankSchema,
  softResetXp,
  upgradeStoredRank,
} from './rank.schema';
import { DEFAULT_RANK_LADDER } from '@/modules/rank-config/defaults/default-rank-config';
import { RANK_NAME_BY_NO } from '@/modules/player-rank-state/season-rank-reset';
import { UserRole } from '@/modules/user/schemas/user.schema';

function setup() {
  const entries = new InMemoryConfigEntries();
  const redis = fakeRedis();
  const service = new RemoteConfigService(
    entries as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: jest.fn().mockResolvedValue(undefined) } as never,
    new ClockService(),
  );
  return { service, entries };
}

const withReset = (
  peak: keyof RankConfig['soft_reset'],
  target: unknown,
): unknown => ({
  ...RANK_DEFAULTS,
  soft_reset: { ...RANK_DEFAULTS.soft_reset, [peak]: target },
});

describe('rank config key (G-08, G-09)', () => {
  it('is registered, design-editable, and the defaults validate', () => {
    expect(CONFIG_REGISTRY.rank.schema).toBe(rankSchema);
    expect(CONFIG_REGISTRY.rank.editors).toEqual([UserRole.DESIGN]);
    expect(rankSchema.parse(RANK_DEFAULTS)).toEqual(RANK_DEFAULTS);
  });

  it('G-08: streak scope defaults to session (RA Formulas #7)', () => {
    expect(RANK_DEFAULTS.streak_scope).toBe('session');
    // The schema still reads "season" on purpose: an older stored version
    // must open in the history and a live row must not fall back to the
    // defaults. ConfigAdminService refuses it on a draft, go-live and
    // rollback (§139 update 10; config-admin.service.spec.ts).
    expect(
      rankSchema.safeParse({ ...RANK_DEFAULTS, streak_scope: 'season' })
        .success,
    ).toBe(true);
    expect(
      rankSchema.safeParse({ ...RANK_DEFAULTS, streak_scope: 'day' }).success,
    ).toBe(false);
  });

  it('G-09 / NEW-10: soft reset stores the carry % of the RA Season Reset sheet', () => {
    expect(RANK_DEFAULTS.soft_reset).toEqual({
      sultan_x: { rank: 'ameer', sub_tier: 3, carry_pct: 75 },
      malik: { rank: 'fursan', sub_tier: 3, carry_pct: 75 },
      ameer: { rank: 'saqr', sub_tier: 3, carry_pct: 75 },
      fursan: { rank: 'saqr', sub_tier: 2, carry_pct: 50 },
      saqr: { rank: 'saqr', sub_tier: 1, carry_pct: 25 },
      salik: { rank: 'salik', sub_tier: null, carry_pct: 0 },
    });
    // RXP = MROUND(sub-tier size x carry %, 5): exactly 750, 565, 375, 250, 125, 0.
    expect(
      Object.values(RANK_DEFAULTS.soft_reset).map((r) =>
        softResetXp(r.carry_pct, LAUNCH_SUB_TIER_SIZE[r.rank]),
      ),
    ).toEqual([750, 565, 375, 250, 125, 0]);
  });

  it('NEW-10: the launch sub-tier sizes equal the default rank ladder', () => {
    for (const tier of DEFAULT_RANK_LADDER) {
      expect(LAUNCH_SUB_TIER_SIZE[RANK_NAME_BY_NO[tier.rank]]).toBe(
        tier.xpPerSubTier,
      );
    }
  });

  it('NEW-10: a stored pre-NEW-10 `xp` table reads as the same carry %', () => {
    const old = {
      streak_scope: 'session',
      soft_reset: {
        sultan_x: { rank: 'ameer', sub_tier: 3, xp: 750 },
        malik: { rank: 'fursan', sub_tier: 3, xp: 565 },
        ameer: { rank: 'saqr', sub_tier: 3, xp: 375 },
        fursan: { rank: 'saqr', sub_tier: 2, xp: 250 },
        saqr: { rank: 'saqr', sub_tier: 1, xp: 125 },
        salik: { rank: 'salik', sub_tier: null, xp: 0 },
      },
    };
    expect(upgradeStoredRank(old)).toEqual(RANK_DEFAULTS);
    expect(upgradeStoredRank(RANK_DEFAULTS)).toBe(RANK_DEFAULTS);
    expect(CONFIG_REGISTRY.rank.upgradeStored).toBe(upgradeStoredRank);
    // An admin-edited xp that no whole % reaches maps to the nearest one.
    expect(carryPctFor(562, 750)).toBe(75);
    expect(carryPctFor(100, 1000)).toBe(10);
  });

  it('rejects a missing peak rank, sub-tier shape errors and upward resets', () => {
    const { salik: _salik, ...noSalik } = RANK_DEFAULTS.soft_reset;
    const bad: unknown[] = [
      { ...RANK_DEFAULTS, soft_reset: noSalik },
      withReset('salik', { rank: 'salik', sub_tier: 1, carry_pct: 0 }),
      withReset('saqr', { rank: 'saqr', sub_tier: null, carry_pct: 25 }),
      withReset('saqr', { rank: 'saqr', sub_tier: 4, carry_pct: 25 }),
      withReset('fursan', { rank: 'ameer', sub_tier: 1, carry_pct: 0 }),
      withReset('malik', { rank: 'fursan', sub_tier: 3, carry_pct: -1 }),
      withReset('malik', { rank: 'fursan', sub_tier: 3, carry_pct: 75.5 }),
      withReset('malik', { rank: 'fursan', sub_tier: 3, carry_pct: 101 }),
      // NEW-10: the RXP is calculated, never stored.
      withReset('malik', {
        rank: 'fursan',
        sub_tier: 3,
        carry_pct: 75,
        xp: 565,
      }),
      { ...RANK_DEFAULTS, decay: true },
    ];
    for (const payload of bad) {
      expect(rankSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('is seeded as v1 and a draft goes through schema validation', async () => {
    const { service, entries } = setup();
    await service.onModuleInit();

    expect(entries.rows.filter((r) => r.key === 'rank')).toHaveLength(1);
    await expect(service.get('rank')).resolves.toEqual(RANK_DEFAULTS);
    await expect(
      service.createDraft('rank', { ...RANK_DEFAULTS, streak_scope: 'week' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const draft = await service.createDraft(
      'rank',
      withReset('malik', { rank: 'fursan', sub_tier: 3, carry_pct: 70 }),
    );
    expect(draft.version).toBe(2);
  });
});
