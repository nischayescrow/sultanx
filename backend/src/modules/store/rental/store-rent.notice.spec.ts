import { Types } from 'mongoose';
import { StoreRentService } from './store-rent.service';

/** EX-037 (Notifications EX-08, LY-05): NT-015 timing for 7-day rentals. */
describe('NT-015 sweep with EX-037 (A T-24h / B T-6h / C both)', () => {
  const NOW = new Date('2026-11-24T12:00:00Z');
  const H = 3_600_000;
  const USER = new Types.ObjectId();

  function setup(opts: {
    days: number;
    hoursLeft: number;
    arm: { variant: string; params: Record<string, unknown> } | null;
    told?: boolean;
  }) {
    const row = {
      _id: new Types.ObjectId(),
      userId: USER,
      carCode: 'CAR-001',
      days: opts.days,
      endsAt: new Date(NOW.getTime() + opts.hoursLeft * H),
    };
    let notified = opts.told ?? false;
    let late = false;
    const repo = {
      rentalsEndingSoon: jest.fn(async () => (notified ? [] : [row])),
      markRentalNotified: jest.fn(async () => {
        if (notified) return false;
        notified = true;
        return true;
      }),
      rentalsLateNoticeDue: jest.fn(async (_n: Date, within: number) =>
        notified && !late && opts.days >= 7 && opts.hoursLeft * H <= within
          ? [row]
          : [],
      ),
      markRentalNotifiedLate: jest.fn(async () => {
        if (late) return false;
        late = true;
        return true;
      }),
    };
    const store = {
      rentals: async () => ({ expiring_hours: { long: 24, short: 6 } }),
    };
    const notif = { rentalExpiring: jest.fn().mockResolvedValue(undefined) };
    const ab = {
      experimentFor: jest.fn(async () =>
        opts.arm ? { ...opts.arm, paused: false } : null,
      ),
    };
    const exposures = { exposeOnce: jest.fn().mockResolvedValue(true) };
    const none = {} as never;
    const svc = new StoreRentService(
      repo as never,
      none,
      none,
      none,
      store as never,
      none,
      none,
      { now: () => NOW } as never,
      none,
      notif as never,
      ab as never,
      exposures as never,
    );
    return { svc, notif, exposures, ab };
  }

  const B = { variant: 'B', params: { 'store.rental_notice_7d': 't6h' } };
  const C = { variant: 'C', params: { 'store.rental_notice_7d': 'both' } };
  const A = { variant: 'A', params: {} };

  it('A (control) and outside the test: told at T-24h, exposure only in the test', async () => {
    const a = setup({ days: 7, hoursLeft: 20, arm: A });
    expect(await a.svc.noticeDue()).toBe(1);
    expect(a.exposures.exposeOnce).toHaveBeenCalledWith(
      String(USER),
      'EX-037',
      'A',
    );
    const out = setup({ days: 7, hoursLeft: 20, arm: null });
    expect(await out.svc.noticeDue()).toBe(1);
    expect(out.exposures.exposeOnce).not.toHaveBeenCalled();
  });

  it('B: not at T-20h, told at T-5h', async () => {
    const early = setup({ days: 7, hoursLeft: 20, arm: B });
    expect(await early.svc.noticeDue()).toBe(0);
    expect(early.exposures.exposeOnce).not.toHaveBeenCalled();
    const due = setup({ days: 7, hoursLeft: 5, arm: B });
    expect(await due.svc.noticeDue()).toBe(1);
    expect(due.exposures.exposeOnce).toHaveBeenCalledWith(
      String(USER),
      'EX-037',
      'B',
    );
  });

  it('C: a second notice at T-6h (its own trigger ref), once', async () => {
    const c = setup({ days: 7, hoursLeft: 5, arm: C, told: true });
    expect(await c.svc.noticeDue()).toBe(1);
    expect(c.notif.rentalExpiring).toHaveBeenCalledWith(
      expect.objectContaining({ late: true, hoursLeft: 5 }),
    );
    expect(await c.svc.noticeDue()).toBe(0);
    // A and B never get the second notice.
    const b = setup({ days: 7, hoursLeft: 5, arm: B, told: true });
    expect(await b.svc.noticeDue()).toBe(0);
  });

  it('1- and 3-day rentals are outside the test (T-6h live rule)', async () => {
    const s = setup({ days: 3, hoursLeft: 5, arm: C });
    expect(await s.svc.noticeDue()).toBe(1);
    expect(s.ab.experimentFor).not.toHaveBeenCalled();
    expect(s.exposures.exposeOnce).not.toHaveBeenCalled();
  });
});
