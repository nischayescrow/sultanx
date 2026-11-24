import { localInstant } from './notif-policy';
import {
  NotifSchedulerService,
  firstTarget,
  nextDate,
} from './notif-scheduler.service';
import { CampaignRepeat } from './schemas/notif-campaign.schema';
import { InboxMessageType } from '@/modules/inbox/types/inbox.types';

const schedule = (over: Record<string, unknown>) => ({
  schedule: {
    mode: 'recurring' as const,
    local_time: true,
    at: null,
    day: null,
    slot: '19:00',
    repeat: CampaignRepeat.DAILY,
    weekday: null,
    until: null,
    ...over,
  },
});

describe('campaign schedule helpers', () => {
  it('weekly runs land on the weekday; until ends the run', () => {
    const c = schedule({ repeat: CampaignRepeat.WEEKLY, weekday: 4 });
    expect(nextDate(c, '2026-11-02')).toBe('2026-11-05'); // Thursday
    expect(nextDate(schedule({ until: '2026-11-01' }), '2026-11-02')).toBeNull();
  });

  it('a local-time run starts in the earliest zone (UTC+14)', () => {
    const c = schedule({});
    expect(firstTarget(c, '2026-11-05').toISOString()).toBe(
      localInstant('2026-11-05', '19:00', 'Etc/GMT-14').toISOString(),
    );
    const server = schedule({ local_time: false });
    expect(firstTarget(server, '2026-11-05').toISOString()).toBe(
      localInstant('2026-11-05', '19:00', 'Asia/Riyadh').toISOString(),
    );
  });
});

describe('NT-031 Treasury Statement (B7)', () => {
  function setup(changes: unknown[], now: Date) {
    const inbox = { write: jest.fn().mockResolvedValue({ created: true }) };
    const marks = {
      has: jest.fn().mockResolvedValue(false),
      claim: jest.fn().mockResolvedValue(true),
    };
    const sources = {
      activeSince: jest
        .fn()
        .mockResolvedValueOnce(['64b000000000000000000001'])
        .mockResolvedValue([]),
    };
    const values: Record<string, unknown> = {
      prosperity: { changes },
      season_calendar: { seasons: [] },
    };
    const config = {
      get: jest.fn((k: string) => Promise.resolve(values[k])),
      onChange: jest.fn(),
    };
    const clock = { now: () => now, seasonIndex: () => 2 };
    const service = new NotifSchedulerService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      marks as never,
      sources as never,
      {} as never,
      {} as never,
      config as never,
      clock as never,
      inbox as never,
    );
    return { service, inbox, marks };
  }

  const change = (index: number, from: string, emergency = false) => ({
    index,
    effective_from: from,
    emergency,
    statement: { en: `Index ${index}`, ar: null },
    disclosure: emergency ? { en: 'hotfix', ar: null } : null,
  });

  it('an emergency hotfix live now writes the statement to active Captains once', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox, marks } = setup(
      [change(1.05, '2026-10-01T00:00:00.000Z'), change(0.95, '2026-11-04T09:59:00.000Z', true)],
      now,
    );
    await service.treasury();
    expect(inbox.write).toHaveBeenCalledTimes(1);
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.TREASURY_STATEMENT,
        sourceRef: 'prosperity:2026-11-04T09:59:00.000Z',
        vars: expect.objectContaining({ from: 1.05, to: 0.95, season_no: 2 }),
        text: { en: 'Index 0.95', ar: null },
      }),
    );
    expect(marks.claim).toHaveBeenCalledWith('nt031:2026-11-04T09:59:00.000Z', now);
  });

  it('M22 ECO-06 read fields: sources, Regular Captain day/week, hotfix disclosure', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox } = setup(
      [change(1.05, '2026-10-01T00:00:00.000Z'), change(1, '2026-11-04T09:59:00.000Z', true)],
      now,
    );
    await service.treasury();
    expect(inbox.write.mock.calls[0][0].vars).toEqual({
      season_no: 2,
      from: 1.05,
      to: 1,
      emergency: true,
      disclosure: { en: 'hotfix', ar: null },
      applies_to: 'match,mission,daily_bonus,club_challenge,milestone',
      reg_day_from: 315,
      reg_day_to: 300,
      reg_week_from: 2_205,
      reg_week_to: 2_100,
    });
  });

  it('no statement for a future change, old history or an unchanged index', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox } = setup(
      [
        change(1.05, '2026-09-01T00:00:00.000Z'),
        change(1.05, '2026-11-03T00:00:00.000Z'),
        change(1.1, '2026-12-01T00:00:00.000Z'),
      ],
      now,
    );
    await service.treasury();
    expect(inbox.write).not.toHaveBeenCalled();
  });
});
