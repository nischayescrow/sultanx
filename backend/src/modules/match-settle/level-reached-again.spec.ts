import { Types } from 'mongoose';
import { cumulativeLxp } from '@/modules/playerlevel/level-curve';
import { RewardGrantItemStatus } from '@/modules/reward-grant/schemas/reward-grant.schema';
import { levelSnap } from './match-progress';
import { MatchSettleService } from './match-settle.service';

/**
 * BF69 (Anti-Cheat #12): a voided match took its LXP back and the level
 * dropped; the level reward stayed. When a later match reaches the level
 * again, its result screen shows the level without a reward.
 */
describe('settle: a level reached again shows no second reward', () => {
  const START = new Date('2026-12-16T10:00:00Z');
  const run = (
    paidAt: string,
    status = RewardGrantItemStatus.GRANTED,
  ) => {
    const svc = Object.create(MatchSettleService.prototype) as Record<
      string,
      any
    >;
    Object.assign(svc, {
      levelNow: async () => levelSnap(5, cumulativeLxp(5) + 10),
      grants: {
        findByKey: async () => ({
          rc: { granted: 50 },
          item: { itemCode: 'PHO-010', status },
          meta: {},
          createdAt: new Date(paidAt),
        }),
      },
    });
    return svc.progress(
      String(new Types.ObjectId()),
      'm1',
      { rxp: null },
      levelSnap(4, cumulativeLxp(5) - 10),
      null,
      START,
    );
  };

  it('paid by this match: level and reward', async () => {
    const out = await run('2026-12-16T10:02:05Z');
    expect(out.level.ups).toEqual([
      expect.objectContaining({ level: 5, rc: 50, item_code: 'PHO-010' }),
    ]);
  });

  it('BF71: an item that does not exist yet is marked (Level Rewards #14 "Coming soon")', async () => {
    const at = '2026-12-16T10:02:05Z';
    const granted = await run(at);
    expect(granted.level.ups[0]).toMatchObject({ item_pending: false });
    const waiting = await run(at, RewardGrantItemStatus.PENDING_CATALOG);
    expect(waiting.level.ups[0]).toMatchObject({ rc: 50, item_pending: true });
  });

  it('paid before this match: the level only', async () => {
    const out = await run('2026-12-16T09:40:00Z');
    expect(out.level.ups).toEqual([
      expect.objectContaining({ level: 5, rc: null, item_code: null }),
    ]);
  });
});
