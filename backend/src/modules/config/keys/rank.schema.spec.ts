import { BadRequestException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '../config.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '../testing/in-memory-config.repos';
import { CONFIG_REGISTRY } from './registry';
import { RANK_DEFAULTS, RankConfig, rankSchema } from './rank.schema';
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
    expect(
      rankSchema.safeParse({ ...RANK_DEFAULTS, streak_scope: 'season' })
        .success,
    ).toBe(true);
    expect(
      rankSchema.safeParse({ ...RANK_DEFAULTS, streak_scope: 'day' }).success,
    ).toBe(false);
  });

  it('G-09: soft reset equals the RA Season Reset sheet (Malik 565)', () => {
    expect(RANK_DEFAULTS.soft_reset).toEqual({
      sultan_x: { rank: 'ameer', sub_tier: 3, xp: 750 },
      malik: { rank: 'fursan', sub_tier: 3, xp: 565 },
      ameer: { rank: 'saqr', sub_tier: 3, xp: 375 },
      fursan: { rank: 'saqr', sub_tier: 2, xp: 250 },
      saqr: { rank: 'saqr', sub_tier: 1, xp: 125 },
      salik: { rank: 'salik', sub_tier: null, xp: 0 },
    });
  });

  it('rejects a missing peak rank, sub-tier shape errors and upward resets', () => {
    const { salik: _salik, ...noSalik } = RANK_DEFAULTS.soft_reset;
    const bad: unknown[] = [
      { ...RANK_DEFAULTS, soft_reset: noSalik },
      withReset('salik', { rank: 'salik', sub_tier: 1, xp: 0 }),
      withReset('saqr', { rank: 'saqr', sub_tier: null, xp: 125 }),
      withReset('saqr', { rank: 'saqr', sub_tier: 4, xp: 125 }),
      withReset('fursan', { rank: 'ameer', sub_tier: 1, xp: 0 }),
      withReset('malik', { rank: 'fursan', sub_tier: 3, xp: -1 }),
      withReset('malik', { rank: 'fursan', sub_tier: 3, xp: 565.5 }),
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
      withReset('malik', { rank: 'fursan', sub_tier: 3, xp: 562 }),
    );
    expect(draft.version).toBe(2);
  });
});
