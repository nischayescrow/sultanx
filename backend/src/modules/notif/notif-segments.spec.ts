import {
  SUBSCRIPTION_KINDS,
  subStatusOf,
  type SubscriptionKind,
} from '@/modules/config/keys/subscriptions.schema';
import { findSegment, inSubStatusSegment } from './notif-segments';
import { NotifSchedulerService } from './notif-scheduler.service';

/** Every set of kinds a Captain can hold (8). */
const HOLDINGS: SubscriptionKind[][] = [[]];
for (const k of SUBSCRIPTION_KINDS)
  for (const s of [...HOLDINGS]) HOLDINGS.push([...s, k]);

describe('§63 SG-06 / SG-07 (sub_status segments)', () => {
  it('both are targetable now (M19 subscriptions); SG-08 still waits on BigQuery', () => {
    expect(findSegment('SG-06')).toMatchObject({
      available: true,
      missing: null,
    });
    expect(findSegment('SG-07')).toMatchObject({
      available: true,
      missing: null,
    });
    expect(findSegment('SG-08')?.available).toBe(false);
  });

  it.each([
    [[], 'none', false, false],
    [['falcon'], 'falcon', true, false],
    [['royal'], 'royal', true, false],
    [['falcon', 'royal'], 'both', true, false],
    [['vip'], 'vip', false, true],
    [['vip', 'royal'], 'vip+royal', false, true],
    [['vip', 'falcon'], 'vip+falcon', false, true],
    [['vip', 'falcon', 'royal'], 'vip+both', false, true],
  ] as [SubscriptionKind[], string, boolean, boolean][])(
    '%j → sub_status %s: SG-06 %s, SG-07 %s (GDD logic as written)',
    (kinds, status, sg06, sg07) => {
      expect(subStatusOf(kinds)).toBe(status);
      expect(inSubStatusSegment('SG-06', status)).toBe(sg06);
      expect(inSubStatusSegment('SG-07', status)).toBe(sg07);
    },
  );

  it('the repository Mongo prefilter on kinds matches the sub_status rule', () => {
    // NotifSourcesRepository.subStatusSegment: SG-06 = holds falcon or royal
    // and not vip; SG-07 = holds vip.
    for (const kinds of HOLDINGS) {
      const status = subStatusOf(kinds);
      const sg06 =
        kinds.some((k) => k === 'falcon' || k === 'royal') &&
        !kinds.includes('vip');
      expect(inSubStatusSegment('SG-06', status)).toBe(sg06);
      expect(inSubStatusSegment('SG-07', status)).toBe(kinds.includes('vip'));
    }
  });

  it('the scheduler pages SG-06 / SG-07 from the subscriptions source', async () => {
    const now = new Date('2026-11-25T10:00:00Z');
    const sources = {
      subStatusSegment: jest
        .fn()
        .mockResolvedValue(['64b000000000000000000001']),
    };
    const svc = new NotifSchedulerService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      sources as never,
      {} as never,
      {} as never,
      { onChange: jest.fn() } as never,
      { now: () => now } as never,
      {} as never,
    );
    expect(await svc.segmentPage('SG-06', null, 10)).toEqual([
      '64b000000000000000000001',
    ]);
    expect(sources.subStatusSegment).toHaveBeenCalledWith(
      'SG-06',
      now,
      null,
      10,
    );
    await svc.segmentPage('SG-07', 'abc', 5);
    expect(sources.subStatusSegment).toHaveBeenLastCalledWith(
      'SG-07',
      now,
      'abc',
      5,
    );
  });
});
