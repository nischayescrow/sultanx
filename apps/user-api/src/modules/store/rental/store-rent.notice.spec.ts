import { Types } from 'mongoose';
import { StoreRentService } from './store-rent.service';

/**
 * EX-037 (Notifications EX-08, LY-05): NT-015 timing for 7-day rentals.
 * Exposure = the rental reaching T-24h, every arm (Ashish M25 QC); the plan
 * is set once per rental, so a sweep reads only due rows and makes no A/B
 * lookup per row (Nischay review #1); a late "both" first notice closes the
 * second one (Nischay review #2).
 */
describe('NT-015 sweep with EX-037 (A T-24h / B T-6h / C both)', () => {
  const T0 = new Date('2026-11-24T12:00:00Z').getTime();
  const H = 3_600_000;

  type Row = {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    carCode: string;
    kind: 'paid';
    days: number;
    endsAt: Date;
    noticePlannedAt: Date | null;
    noticeMode: string | null;
    noticeDueAt: Date | null;
    lateDueAt: Date | null;
    notifiedAt: Date | null;
    notifiedLateAt: Date | null;
  };

  function setup(
    arm: { variant: string; params: Record<string, unknown> } | null,
  ) {
    let now = T0;
    const rows: Row[] = [];
    const add = (days: number, hoursLeft: number, told = false) => {
      const r: Row = {
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(),
        carCode: 'CAR-001',
        kind: 'paid',
        days,
        endsAt: new Date(now + hoursLeft * H),
        noticePlannedAt: null,
        noticeMode: null,
        noticeDueAt: null,
        lateDueAt: null,
        notifiedAt: told ? new Date(now) : null,
        notifiedLateAt: null,
      };
      rows.push(r);
      return r;
    };
    const live = (r: Row, at: Date) => r.endsAt.getTime() > at.getTime();
    const byEnd = (a: Row, b: Row) => a.endsAt.getTime() - b.endsAt.getTime();
    const find = (id: Types.ObjectId) => rows.find((r) => r._id.equals(id))!;
    const repo = {
      rentalsToPlan: jest.fn(async (at: Date, within: number) =>
        rows
          .filter(
            (r) =>
              r.noticePlannedAt === null &&
              live(r, at) &&
              r.endsAt.getTime() <= at.getTime() + within,
          )
          .sort(byEnd),
      ),
      planRentalNotice: jest.fn(
        async (
          id: Types.ObjectId,
          p: {
            at: Date;
            mode: string | null;
            noticeDueAt: Date;
            lateDueAt: Date | null;
          },
        ) => {
          const r = find(id);
          if (r.noticePlannedAt) return false;
          Object.assign(r, {
            noticePlannedAt: p.at,
            noticeMode: p.mode,
            noticeDueAt: p.noticeDueAt,
            lateDueAt: p.lateDueAt,
          });
          return true;
        },
      ),
      rentalsNoticeDue: jest.fn(async (at: Date) =>
        rows
          .filter(
            (r) =>
              r.notifiedAt === null &&
              r.noticeDueAt !== null &&
              r.noticeDueAt.getTime() <= at.getTime() &&
              live(r, at),
          )
          .sort(byEnd),
      ),
      markRentalNotified: jest.fn(
        async (id: Types.ObjectId, at: Date, skipLate = false) => {
          const r = find(id);
          if (r.notifiedAt) return false;
          r.notifiedAt = at;
          if (skipLate) r.notifiedLateAt = at;
          return true;
        },
      ),
      rentalsLateNoticeDue: jest.fn(async (at: Date) =>
        rows
          .filter(
            (r) =>
              r.notifiedAt !== null &&
              r.notifiedLateAt === null &&
              r.lateDueAt !== null &&
              r.lateDueAt.getTime() <= at.getTime() &&
              live(r, at),
          )
          .sort(byEnd),
      ),
      markRentalNotifiedLate: jest.fn(async (id: Types.ObjectId, at: Date) => {
        const r = find(id);
        if (r.notifiedLateAt) return false;
        r.notifiedLateAt = at;
        return true;
      }),
    };
    const store = {
      rentals: async () => ({ expiring_hours: { long: 24, short: 6 } }),
    };
    const notif = { rentalExpiring: jest.fn().mockResolvedValue(undefined) };
    const ab = {
      experimentFor: jest.fn(async () =>
        arm ? { ...arm, paused: false } : null,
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
      { now: () => new Date(now) } as never,
      none,
      notif as never,
      ab as never,
      exposures as never,
    );
    const to = (hoursFromT0: number) => (now = T0 + hoursFromT0 * H);
    return { svc, notif, exposures, ab, add, to, rows };
  }

  const A = { variant: 'A', params: {} };
  const B = { variant: 'B', params: { 'store.rental_notice_7d': 't6h' } };
  const C = { variant: 'C', params: { 'store.rental_notice_7d': 'both' } };

  it('A (control): told at T-24h with the exposure; outside the test: told, no exposure', async () => {
    const a = setup(A);
    const r = a.add(7, 20);
    expect(await a.svc.noticeDue()).toBe(1);
    expect(a.exposures.exposeOnce).toHaveBeenCalledWith(
      String(r.userId),
      'EX-037',
      'A',
    );
    expect(await a.svc.noticeDue()).toBe(0);

    const out = setup(null);
    out.add(7, 20);
    expect(await out.svc.noticeDue()).toBe(1);
    expect(out.exposures.exposeOnce).not.toHaveBeenCalled();
  });

  it('B: exposure at T-24h though nothing is sent; told at T-6h', async () => {
    const b = setup(B);
    const r = b.add(7, 20);
    expect(await b.svc.noticeDue()).toBe(0);
    expect(b.exposures.exposeOnce).toHaveBeenCalledWith(
      String(r.userId),
      'EX-037',
      'B',
    );
    b.to(13); // 7 h left
    expect(await b.svc.noticeDue()).toBe(0);
    b.to(15); // 5 h left
    expect(await b.svc.noticeDue()).toBe(1);
    expect(b.notif.rentalExpiring).toHaveBeenCalledWith(
      expect.not.objectContaining({ late: true }),
    );
    expect(b.ab.experimentFor).toHaveBeenCalledTimes(1);
    expect(b.exposures.exposeOnce).toHaveBeenCalledTimes(1);
  });

  it('C: T-24h, then a second notice at T-6h (late), once', async () => {
    const c = setup(C);
    c.add(7, 20);
    expect(await c.svc.noticeDue()).toBe(1);
    c.to(15); // 5 h left
    expect(await c.svc.noticeDue()).toBe(1);
    expect(c.notif.rentalExpiring).toHaveBeenLastCalledWith(
      expect.objectContaining({ late: true, hoursLeft: 5 }),
    );
    expect(await c.svc.noticeDue()).toBe(0);
    expect(c.ab.experimentFor).toHaveBeenCalledTimes(1);
  });

  it('C first seen inside T-6h: one notice, the second never fires (review #2)', async () => {
    const c = setup(C);
    c.add(7, 5);
    expect(await c.svc.noticeDue()).toBe(1);
    expect(await c.svc.noticeDue()).toBe(0);
    c.to(2);
    expect(await c.svc.noticeDue()).toBe(0);
    expect(c.notif.rentalExpiring).toHaveBeenCalledTimes(1);
  });

  it('a C rental told before the plan existed still gets its T-6h notice', async () => {
    const c = setup(C);
    c.add(7, 20, true);
    expect(await c.svc.noticeDue()).toBe(0);
    c.to(15);
    expect(await c.svc.noticeDue()).toBe(1);
    expect(c.notif.rentalExpiring).toHaveBeenCalledWith(
      expect.objectContaining({ late: true }),
    );
  });

  it('waiting rows cost no A/B lookup on later sweeps (review #1)', async () => {
    const b = setup(B);
    for (let i = 0; i < 50; i++) b.add(7, 20);
    await b.svc.noticeDue();
    await b.svc.noticeDue();
    b.to(5);
    await b.svc.noticeDue();
    expect(b.ab.experimentFor).toHaveBeenCalledTimes(50);
    b.to(15);
    expect(await b.svc.noticeDue()).toBe(50);
    expect(b.ab.experimentFor).toHaveBeenCalledTimes(50);
    expect(b.exposures.exposeOnce).toHaveBeenCalledTimes(50);
  });

  it('1- and 3-day rentals are outside the test (T-6h live rule)', async () => {
    const s = setup(C);
    s.add(3, 20);
    expect(await s.svc.noticeDue()).toBe(0);
    s.to(15);
    expect(await s.svc.noticeDue()).toBe(1);
    expect(await s.svc.noticeDue()).toBe(0);
    expect(s.ab.experimentFor).not.toHaveBeenCalled();
    expect(s.exposures.exposeOnce).not.toHaveBeenCalled();
  });
});
