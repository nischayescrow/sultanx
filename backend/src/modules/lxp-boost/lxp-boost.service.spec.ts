import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { highestLxpMultiplier, LxpBoostService } from './lxp-boost.service';
import type { LxpBoostRepository } from './repositories/lxp-boost.repository';
import { LxpBoostSource } from './types/lxp-boost.types';
import { InMemoryLxpBoosts } from './testing/in-memory-lxp-boost.repo';

describe('LxpBoostService (P5.2.5, DR R6, H-#15)', () => {
  const userId = new Types.ObjectId().toString();
  const claimAt = new Date('2026-10-20T07:00:00Z');
  let repo: InMemoryLxpBoosts;
  let service: LxpBoostService;

  beforeEach(() => {
    repo = new InMemoryLxpBoosts();
    service = new LxpBoostService(repo as unknown as LxpBoostRepository);
  });

  const grant = (
    ref: string,
    multiplier: number,
    durationS: number,
    at = claimAt,
  ) =>
    service.grant({
      userId,
      source: LxpBoostSource.DAILY_REWARD,
      sourceRef: ref,
      multiplier,
      durationS,
      startsAt: at,
    });

  it('the timer starts on grant: 1.5× for 2 h ends 2 h later', async () => {
    const boost = await grant('daily_reward:u:2026-10-20', 1.5, 7200);
    expect(boost.starts_at).toBe('2026-10-20T07:00:00.000Z');
    expect(boost.ends_at).toBe('2026-10-20T09:00:00.000Z');
  });

  it('a second grant with the same ref returns the first boost', async () => {
    const a = await grant('ref-1', 1.5, 7200);
    const b = await grant('ref-1', 1.5, 7200, new Date('2026-10-20T08:00:00Z'));
    expect(b).toEqual(a);
    expect(repo.rows).toHaveLength(1);
  });

  it('only the highest active boost applies (no stacking)', async () => {
    await grant('a', 1.5, 7200);
    await grant('b', 2, 3600);
    const at = new Date('2026-10-20T07:30:00Z');
    expect(await service.multiplierFor(userId, at)).toBe(2);
    // After the 2× ends, the 1.5× still runs.
    expect(
      await service.multiplierFor(userId, new Date('2026-10-20T08:30:00Z')),
    ).toBe(1.5);
    // After both end: no boost.
    expect(
      await service.multiplierFor(userId, new Date('2026-10-20T09:00:00Z')),
    ).toBe(1);
    expect(
      await service.active(userId, new Date('2026-10-20T09:00:00Z')),
    ).toBeNull();
  });

  describe('no stacking with an LXP Boost weekend (DR R6, H-#15)', () => {
    it('highestLxpMultiplier takes the highest, never the product', () => {
      expect(highestLxpMultiplier(1.5, 2)).toBe(2);
      expect(highestLxpMultiplier(2, 1.5)).toBe(2);
      expect(highestLxpMultiplier(2, 2)).toBe(2);
      expect(highestLxpMultiplier(1.5)).toBe(1.5);
    });

    it('ignores missing, ≤1 and non-finite values; none → 1', () => {
      expect(highestLxpMultiplier()).toBe(1);
      expect(highestLxpMultiplier(null, undefined)).toBe(1);
      expect(highestLxpMultiplier(0.5, 1)).toBe(1);
      expect(highestLxpMultiplier(Number.NaN, Infinity, 1.5)).toBe(1.5);
    });

    it('a 2× weekend over a 1.5× boost gives 2×, not 3×', async () => {
      await grant('a', 1.5, 7200);
      const at = new Date('2026-10-20T07:30:00Z');
      expect(await service.multiplierFor(userId, at, 2)).toBe(2);
    });

    it('a 2× boost over a 1.5× weekend gives 2×', async () => {
      await grant('a', 2, 7200);
      const at = new Date('2026-10-20T07:30:00Z');
      expect(await service.multiplierFor(userId, at, 1.5)).toBe(2);
    });

    it('a weekend with no boost applies alone; after the boost ends too', async () => {
      const at = new Date('2026-10-20T07:30:00Z');
      expect(await service.multiplierFor(userId, at, 2)).toBe(2);
      await grant('a', 1.5, 600);
      expect(
        await service.multiplierFor(
          userId,
          new Date('2026-10-20T08:00:00Z'),
          2,
        ),
      ).toBe(2);
    });
  });

  it('rejects a multiplier ≤1 or >10 and a non-positive duration', async () => {
    await expect(grant('x', 1, 60)).rejects.toBeInstanceOf(BadRequestException);
    await expect(grant('x', 11, 60)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(grant('x', 2, 0)).rejects.toBeInstanceOf(BadRequestException);
  });
});
