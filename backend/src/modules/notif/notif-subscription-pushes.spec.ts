import { riyadhDayKey, riyadhStartOfNextDay } from '@/modules/clock/clock.util';
import { findNt } from './notif.catalog';
import { NotifSourcesRepository } from './repositories/notif-sources.repository';
import { lintCopy, hasLintErrors } from './notif-linter';
import {
  NotifSchedulerService,
  headlineAuction,
  type SubscriptionAudience,
} from './notif-scheduler.service';

/** Asia/Riyadh (UTC+3): the fallback zone of Captains without a device zone. */
const riyadh = (day: string, hh: number, mm = 0) =>
  new Date(
    `${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+03:00`,
  );

const U = ['64b000000000000000000001', '64b000000000000000000002'];

function setup(now: { t: Date }) {
  const claimed = new Set<string>();
  const marks = {
    claim: jest.fn((k: string) => {
      if (claimed.has(k)) return Promise.resolve(false);
      claimed.add(k);
      return Promise.resolve(true);
    }),
    has: jest.fn(() => Promise.resolve(false)),
  };
  const send = { sendMany: jest.fn(() => Promise.resolve([])) };
  const profiles = {
    zonesOf: jest.fn(() => Promise.resolve([])),
    findByUsers: jest.fn(() => Promise.resolve([])),
  };
  const sources = {
    vipWindowsOpen: jest.fn(() => Promise.resolve([] as unknown[])),
    plateInterest: jest.fn(() => Promise.resolve(new Set<string>())),
  };
  const clock = {
    now: () => now.t,
    dayKey: (at: Date) => riyadhDayKey(at),
    startOfNextDay: (at: Date) => riyadhStartOfNextDay(at),
  };
  const svc = new NotifSchedulerService(
    {} as never,
    send as never,
    {} as never,
    {} as never,
    marks as never,
    sources as never,
    profiles as never,
    {} as never,
    {} as never,
    clock as never,
    {} as never,
  );
  const audience: jest.Mocked<SubscriptionAudience> = {
    vaultHolders: jest.fn((after: string | null) =>
      Promise.resolve(after ? [] : U),
    ),
    vaultReminders: jest.fn(() =>
      Promise.resolve([
        { userId: U[0], rgDaily: 50, skuName: 'Royal Vault', bankDays: null },
      ]),
    ),
    vipMembers: jest.fn((after: string | null) =>
      Promise.resolve(after ? [] : U),
    ),
  };
  svc.setSubscriptionAudience(audience);
  return { svc, send, marks, sources, audience };
}

describe('BF15 · NT-004 vault reminder (19:00 local)', () => {
  it('19:00 local: Copy A to the Captains due, deep link house/vault, expires at the Riyadh reset; once a day', async () => {
    const now = { t: riyadh('2026-12-01', 19, 5) };
    const { svc, send, audience } = setup(now);
    await svc.vaultReminder();
    expect(audience.vaultReminders).toHaveBeenCalledWith(U, now.t);
    expect(send.sendMany).toHaveBeenCalledWith([
      {
        userId: U[0],
        nt: 'NT-004',
        variant: 'A',
        triggerRef: 'vault:2026-12-01',
        vars: { rg_daily: 50, sku_name: 'Royal Vault' },
        deeplink: 'sultanx://house/vault',
        expiresAt: riyadh('2026-12-02', 0).toISOString(),
      },
    ]);
    // the next tick the same evening: nothing again
    now.t = riyadh('2026-12-01', 19, 20);
    await svc.vaultReminder();
    expect(send.sendMany).toHaveBeenCalledTimes(1);
  });

  it('BF15b: copy B "Banked note" when earlier days are banked: {rg_daily} + {bank_days}', async () => {
    const now = { t: riyadh('2026-12-03', 19, 5) };
    const { svc, send, audience } = setup(now);
    audience.vaultReminders.mockResolvedValueOnce([
      { userId: U[0], rgDaily: 75, skuName: 'Falcon Vault', bankDays: 5 },
      { userId: U[1], rgDaily: 50, skuName: 'Royal Vault', bankDays: null },
    ]);
    await svc.vaultReminder();
    expect(send.sendMany).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: U[0],
        nt: 'NT-004',
        variant: 'B',
        vars: { rg_daily: 75, bank_days: 5 },
      }),
      expect.objectContaining({
        userId: U[1],
        variant: 'A',
        vars: { rg_daily: 50, sku_name: 'Royal Vault' },
      }),
    ]);
    const b = findNt('NT-004')!.variants.find((v) => v.variant === 'B')!;
    expect(b.body).toBe(
      '{rg_daily} RG today. Unclaimed days bank for {bank_days} days.',
    );
  });

  it('nothing before 19:00, after the window (quiet hours) or when nobody is due', async () => {
    const now = { t: riyadh('2026-12-01', 18, 50) };
    const { svc, send, audience } = setup(now);
    await svc.vaultReminder();
    now.t = riyadh('2026-12-01', 23, 10);
    await svc.vaultReminder();
    expect(send.sendMany).not.toHaveBeenCalled();
    now.t = riyadh('2026-12-02', 19, 0);
    audience.vaultReminders.mockResolvedValueOnce([]);
    await svc.vaultReminder();
    expect(send.sendMany).not.toHaveBeenCalled();
  });

  it('no audience registered: no push', async () => {
    const now = { t: riyadh('2026-12-01', 19, 5) };
    const { svc, send } = setup(now);
    svc.setSubscriptionAudience(null);
    await svc.vaultReminder();
    await svc.vipPlateWindow();
    expect(send.sendMany).not.toHaveBeenCalled();
  });

  it('catalog: Push, Monetization, P0, house/vault, Copy A / B; B not sent (no rule for who gets it)', () => {
    const nt = findNt('NT-004')!;
    expect(nt).toMatchObject({
      channel: 'Push',
      category: 'monetization',
      priority: 'P0',
      deeplink: 'house/vault',
      daily: true,
    });
    expect(nt.variants.map((v) => [v.variant, v.title, v.body])).toEqual([
      ['A', 'Your vault is open', '{rg_daily} RG ready to claim today.'],
      [
        'B',
        'Banked note',
        '{rg_daily} RG today. Unclaimed days bank for {bank_days} days.',
      ],
    ]);
  });
});

describe('BF15b · NT-020 plate interest (bids, Remind me, bought / won plates; never 4235)', () => {
  it('queries bids, escrows, reminders and registry plates from the shop / Drop Day / auction only', async () => {
    const calls: {
      name: string;
      field: string;
      filter: Record<string, unknown>;
    }[] = [];
    const db = {
      collection: (name: string) => ({
        distinct: (field: string, filter: Record<string, unknown>) => {
          calls.push({ name, field, filter });
          return Promise.resolve(
            name === 'plates'
              ? [U[1]]
              : name === 'plate_reminders'
                ? [U[0]]
                : [],
          );
        },
      }),
    };
    const repo = new NotifSourcesRepository(db as never);
    const keen = await repo.plateInterest([...U, 'not-an-id']);
    expect([...keen].sort()).toEqual([...U].sort());
    expect(calls.map((c) => c.name).sort()).toEqual([
      'plate_bids',
      'plate_escrows',
      'plate_reminders',
      'plates',
    ]);
    const plates = calls.find((c) => c.name === 'plates')!;
    expect(plates.field).toBe('ownerId');
    expect(plates.filter).toMatchObject({
      source: { $in: ['plate_shop', 'edition_drop', 'crown_auction'] },
      plateNo: { $ne: 4235 },
    });
    expect(await repo.plateInterest([])).toEqual(new Set());
  });
});

describe('BF15 · NT-020 VIP plate window', () => {
  const start = riyadh('2026-12-03', 20);
  const until = riyadh('2026-12-03', 22);
  const auctions = [
    {
      id: 'a2',
      plate: 'A 77',
      kind: 'two_digit',
      number: '77',
      startsAt: start,
      vipUntil: until,
    },
    {
      id: 'a1',
      plate: 'A 7',
      kind: 'crown',
      number: '7',
      startsAt: start,
      vipUntil: until,
    },
  ];

  it('at the window start: VIP Captains with a plate interest or a bid get one push naming the headline plate; expires at the window end', async () => {
    const now = { t: riyadh('2026-12-03', 20, 5) };
    const { svc, send, sources } = setup(now);
    sources.vipWindowsOpen.mockResolvedValue(auctions);
    sources.plateInterest.mockResolvedValue(new Set([U[1]]));
    await svc.vipPlateWindow();
    expect(sources.plateInterest).toHaveBeenCalledWith(U);
    expect(send.sendMany).toHaveBeenCalledWith([
      {
        userId: U[1],
        nt: 'NT-020',
        variant: 'A',
        triggerRef: `vipwin:${start.getTime()}`,
        vars: { plate_number: 'A 7' },
        expiresAt: until.toISOString(),
      },
    ]);
    // the next tick inside the same window: nothing again
    await svc.vipPlateWindow();
    expect(send.sendMany).toHaveBeenCalledTimes(1);
  });

  it('no interest signal and never bid: skipped (precision)', async () => {
    const now = { t: riyadh('2026-12-03', 20, 5) };
    const { svc, send, sources } = setup(now);
    sources.vipWindowsOpen.mockResolvedValue(auctions);
    await svc.vipPlateWindow();
    expect(send.sendMany).not.toHaveBeenCalled();
  });

  it('headline plate: a Crown auction before a 2-digit one, then the fewest digits', () => {
    expect(headlineAuction(auctions).plate).toBe('A 7');
    expect(
      headlineAuction([
        { plate: 'B 1234', kind: 'crown', number: '1234' },
        { plate: 'KING', kind: 'crown', number: 'KING' },
        { plate: 'A 12', kind: 'crown', number: '12' },
      ]).plate,
    ).toBe('A 12');
  });

  it('catalog copy (Notifications Copy / Ashish §48 item 7) passes the linter', () => {
    const nt = findNt('NT-020')!;
    expect(nt).toMatchObject({
      category: 'monetization',
      priority: 'P1',
      deeplink: 'store/plates',
      variables: ['plate_number'],
    });
    const a = nt.variants[0];
    expect([a.title, a.body, a.cta]).toEqual([
      'Your VIP plate window is open',
      '{plate_number} opens to VIP members 2 h before everyone. Bid now.',
      'View auction',
    ]);
    expect(
      hasLintErrors(
        lintCopy({
          nt: 'NT-020',
          title_en: a.title,
          body_en: a.body,
          cta_en: a.cta,
        }),
      ),
    ).toBe(false);
  });
});
