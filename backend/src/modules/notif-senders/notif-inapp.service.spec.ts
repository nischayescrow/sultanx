import { ClockService } from '@/modules/clock/clock.service';
import type { RemoteConfigService } from '@/modules/config/config.service';
import { BATTLE_PASSES_DEFAULTS } from '@/modules/config/keys/battle-passes.schema';
import type { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import { SendOutcome } from '@/modules/notif/types/notif.types';
import type { NotifSendersRepository } from './notif-senders.repository';
import { NotifInappService } from './notif-inapp.service';

/** BF25 NT-006 pace card (LOB-07a) and the permission re-ask. */

const DAY = 86_400_000;
const U1 = '64b000000000000000000001';

function setup(now: Date) {
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(now);
  const repo = {
    passState: jest.fn(),
    asks: jest.fn(async () => []),
    firstOf: jest.fn(async () => null),
    accountCreatedAt: jest.fn(async () => null),
    recordAsk: jest.fn(async () => true),
  };
  const sendLog = {
    recentByUsers: jest.fn(async () => new Map()),
    claim: jest.fn(async () => 'id'),
  };
  const config = { get: jest.fn(async () => BATTLE_PASSES_DEFAULTS) };
  const svc = new NotifInappService(
    repo as unknown as NotifSendersRepository,
    sendLog as unknown as SendLogRepository,
    config as unknown as RemoteConfigService,
    clock,
  );
  return { svc, repo, sendLog };
}

describe('BF25 NT-006 Pass pace (LOB-07a)', () => {
  // S1 (January 2027), day 16.5: the T30 path is at tier 15.
  const now = new Date(
    new Date('2027-01-01T00:00:00+03:00').getTime() + 15.5 * DAY,
  );
  const premium = (tier: number) => ({
    userId: U1,
    bpxp: tier * 170,
    tiersBought: 0,
    premium: true,
    updatedAt: now,
  });

  it('Premium, 6 tiers behind: the card with the GDD copy and the bar fields', async () => {
    const { svc, repo } = setup(now);
    repo.passState.mockResolvedValue(premium(9));
    expect(await svc.pace(U1)).toEqual({
      nt: 'NT-006',
      variant: 'A',
      category: 'progression',
      title: 'Pass pace',
      body: "You're on Tier 9. About 10 tiers a week reaches Tier 30 by season end.",
      cta: 'Open Pass',
      deeplink: 'sultanx://battle_pass',
      tier_now: 9,
      tier_target: 30,
      tiers_per_week: 10,
      fill: 0.3,
    });
  });

  it('no card: on pace, no Premium, no pass row', async () => {
    const { svc, repo } = setup(now);
    repo.passState.mockResolvedValue(premium(10));
    expect(await svc.pace(U1)).toBeNull();
    repo.passState.mockResolvedValue({ ...premium(2), premium: false });
    expect(await svc.pace(U1)).toBeNull();
    repo.passState.mockResolvedValue(null);
    expect(await svc.pace(U1)).toBeNull();
  });

  it('once a week: no card after an impression this week', async () => {
    const { svc, repo, sendLog } = setup(now);
    repo.passState.mockResolvedValue(premium(2));
    sendLog.recentByUsers.mockResolvedValue(
      new Map([[U1, [{ nt: 'NT-006', at: new Date(now.getTime() - 60_000) }]]]),
    );
    expect(await svc.pace(U1)).toBeNull();
  });

  it('impression: one cap-exempt send_log row per Captain and week', async () => {
    const { svc, sendLog } = setup(now);
    expect(await svc.shown(U1, 'NT-006')).toBe(true);
    const row = sendLog.claim.mock.calls[0][0];
    expect(row).toMatchObject({
      nt: 'NT-006',
      outcome: SendOutcome.SENT,
      capExempt: true,
      claimKey: `${U1}:NT-006:${new ClockService().weekKey(now)}`,
    });
    sendLog.claim.mockResolvedValue(null);
    expect(await svc.shown(U1, 'NT-006')).toBe(false);
    expect(await svc.shown(U1, 'NT-007')).toBe(false);
  });
});

describe('BF25 permission re-ask', () => {
  const now = new Date('2027-03-10T12:00:00Z');

  it('denied, 31 d after FTU-06, first bid just now: ask and record it', async () => {
    const { svc, repo } = setup(now);
    repo.asks.mockResolvedValue([
      { at: new Date(now.getTime() - 31 * DAY), moment: 'first_daily_claim' },
    ] as never);
    repo.firstOf.mockResolvedValue(new Date(now.getTime() - 60_000) as never);
    expect(await svc.reask(U1, 'first_auction_bid', 'denied')).toEqual({
      ask: true,
      reason: null,
    });
    expect(repo.firstOf).toHaveBeenCalledWith('bid', U1);
    expect(repo.recordAsk).toHaveBeenCalledWith(U1, {
      at: now,
      moment: 'first_auction_bid',
    });
  });

  it('a second re-ask needs 30 d after the first one; never more than 2', async () => {
    const { svc, repo } = setup(now);
    repo.firstOf.mockResolvedValue(new Date(now.getTime() - 60_000) as never);
    repo.asks.mockResolvedValue([
      { at: new Date(now.getTime() - 90 * DAY), moment: 'first_daily_claim' },
      { at: new Date(now.getTime() - 5 * DAY), moment: 'first_auction_bid' },
    ] as never);
    expect(await svc.reask(U1, 'first_sub', 'denied')).toEqual({
      ask: false,
      reason: 'too_soon',
    });
    repo.asks.mockResolvedValue([
      { at: new Date(now.getTime() - 90 * DAY), moment: 'first_auction_bid' },
      { at: new Date(now.getTime() - 60 * DAY), moment: 'first_sub' },
    ] as never);
    expect((await svc.reask(U1, 'first_sub', 'denied')).reason).toBe(
      'max_reasks',
    );
    expect(repo.recordAsk).not.toHaveBeenCalled();
  });

  it('unknown moment: no', async () => {
    const { svc } = setup(now);
    expect((await svc.reask(U1, 'level_up', 'denied')).ask).toBe(false);
  });

  it('FTU-06 ask recorded as the first ask', async () => {
    const { svc, repo } = setup(now);
    await svc.firstAsked(U1);
    expect(repo.recordAsk).toHaveBeenCalledWith(U1, {
      at: now,
      moment: 'first_daily_claim',
    });
  });
});
