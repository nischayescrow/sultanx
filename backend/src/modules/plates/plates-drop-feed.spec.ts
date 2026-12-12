import { Types } from 'mongoose';
import { PlatesService, isSlotDropId, slotDropId } from './plates.service';
import { PlateReminderTarget } from './schemas/plate-reminder.schema';
import { PLATES_DEFAULTS } from '../config/keys/plates.schema';
import { PLATE_TIERS_DEFAULTS } from '../config/keys/plate-tiers.schema';

/**
 * M20 round 2: the Drop Day feed (copies left, ticker, players here, next
 * drop) and the Drop Day Remind me (set / clear / one push at open) over
 * in-memory fakes.
 */

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/require-await */

const HOUR = 3600_000;
const A = new Types.ObjectId().toHexString();
const B = new Types.ObjectId().toHexString();

type Row = Record<string, any>;

function dropPlate(key: string, display: string, copies: number, sold = 0) {
  const [country, code, number] = key.split(':');
  return {
    key,
    country,
    code,
    number,
    display,
    copies,
    ladder: [{ copies, price: 5000 }],
    featured: 0,
    sold,
  };
}

/** Reminders with the repository's rules: one row per Captain, claim once. */
function fakeReminders() {
  const rows: Row[] = [];
  const mine = (u: string, t: string, id: string) => (r: Row) =>
    String(r.userId) === u && r.target === t && String(r.targetId) === id;
  return {
    rows,
    set: jest.fn(async (u: string, t: string, id: string, opensAt: Date) => {
      const r = rows.find(mine(u, t, id));
      if (r) {
        Object.assign(r, { opensAt, sentAt: null });
        return false;
      }
      rows.push({
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(u),
        target: t,
        targetId: new Types.ObjectId(id),
        opensAt,
        sentAt: null,
      });
      return true;
    }),
    clear: jest.fn(async (u: string, t: string, id: string) => {
      const i = rows.findIndex((r) => mine(u, t, id)(r) && r.sentAt === null);
      if (i >= 0) rows.splice(i, 1);
      return i >= 0;
    }),
    remindedIds: jest.fn(
      async (u: string, t: string, ids: string[]) =>
        new Set(
          rows
            .filter(
              (r) =>
                String(r.userId) === u &&
                r.target === t &&
                r.sentAt === null &&
                ids.includes(String(r.targetId)),
            )
            .map((r) => String(r.targetId)),
        ),
    ),
    due: jest.fn(async (t: string, at: Date, limit: number) =>
      rows
        .filter((r) => r.target === t && r.sentAt === null && r.opensAt <= at)
        .slice(0, limit)
        .map((r) => ({ ...r })),
    ),
    reschedule: jest.fn(async (id: Types.ObjectId, opensAt: Date) => {
      const r = rows.find((x) => x._id.equals(id) && x.sentAt === null);
      if (r) r.opensAt = opensAt;
    }),
    claim: jest.fn(async (id: Types.ObjectId, at: Date) => {
      const r = rows.find((x) => x._id.equals(id) && x.sentAt === null);
      if (!r) return false;
      r.sentAt = at;
      return true;
    }),
    purge: jest.fn(async (u: string) => {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--)
        if (String(rows[i].userId) === u) rows.splice(i, 1);
      return before - rows.length;
    }),
  };
}

/** A Redis sorted-set fake for the "players here now" count. */
function fakeRedis() {
  const sets = new Map<string, Map<string, number>>();
  let down = false;
  const redis = {
    sets,
    fail: () => (down = true),
    multi: () => {
      const ops: (() => [Error | null, unknown])[] = [];
      const chain = {
        zadd: (k: string, score: number, m: string) => {
          ops.push(() => {
            const s = sets.get(k) ?? new Map<string, number>();
            sets.set(k, s.set(m, score));
            return [null, 1];
          });
          return chain;
        },
        zremrangebyscore: (k: string, _min: string, max: number) => {
          ops.push(() => {
            const s = sets.get(k) ?? new Map<string, number>();
            for (const [m, v] of s) if (v <= max) s.delete(m);
            return [null, 0];
          });
          return chain;
        },
        zcard: (k: string) => {
          ops.push(() => [null, sets.get(k)?.size ?? 0]);
          return chain;
        },
        pexpire: () => {
          ops.push(() => [null, 1]);
          return chain;
        },
        exec: async () => {
          if (down) throw new Error('redis down');
          return ops.map((op) => op());
        },
      };
      return chain;
    },
  };
  return redis;
}

describe('PlatesService · Drop Day feed + Remind me (M20 round 2)', () => {
  let now: Date;
  let drops: Row[];
  let plates: Row[];
  let reminders: ReturnType<typeof fakeReminders>;
  let redis: ReturnType<typeof fakeRedis>;
  let notif: { plateDropReminder: jest.Mock };
  let analytics: { emit: jest.Mock };
  let service: PlatesService;

  const names = new Map([
    [A, 'Faisal'],
    [B, 'Noura'],
  ]);

  function addDrop(over: Row = {}): string {
    const _id = new Types.ObjectId();
    drops.push({
      _id,
      startsAt: new Date(now.getTime() + HOUR),
      endsAt: new Date(now.getTime() + 73 * HOUR),
      cancelled: false,
      plates: [
        dropPlate('UAE:A:007', 'A 007', 50, 0),
        dropPlate('KSA:B:0001', 'B 0001', 80, 0),
      ],
      ...over,
    });
    return String(_id);
  }

  /** A live drop where A bought copy #34 of A 007 12 s ago. */
  function liveDrop(): string {
    const id = addDrop({
      startsAt: new Date(now.getTime() - HOUR),
      endsAt: new Date(now.getTime() + 71 * HOUR),
      plates: [
        dropPlate('UAE:A:007', 'A 007', 50, 34),
        dropPlate('KSA:B:0001', 'B 0001', 80, 3),
      ],
    });
    plates.push(
      {
        key: 'UAE:A:007',
        dropId: id,
        ownerId: new Types.ObjectId(A),
        display: 'A 007 · #34/50',
        edition: 34,
        copies: 50,
        acquiredAt: new Date(now.getTime() - 12_000),
      },
      {
        key: 'KSA:B:0001',
        dropId: id,
        ownerId: new Types.ObjectId(B),
        display: 'B 0001 · #3/80',
        edition: 3,
        copies: 80,
        acquiredAt: new Date(now.getTime() - 60_000),
      },
      {
        // A deleted account's copy: no owner, never in the ticker.
        key: 'KSA:B:0001',
        dropId: id,
        ownerId: null,
        display: 'B 0001 · #2/80',
        edition: 2,
        copies: 80,
        acquiredAt: new Date(now.getTime() - 5_000),
      },
    );
    return id;
  }

  beforeEach(() => {
    now = new Date('2026-11-22T12:00:00Z');
    drops = [];
    plates = [];
    reminders = fakeReminders();
    redis = fakeRedis();
    notif = { plateDropReminder: jest.fn().mockResolvedValue(undefined) };
    analytics = { emit: jest.fn() };
    const repo = {
      findCurrentDrops: jest.fn(async (at: Date) =>
        drops
          .filter((d) => !d.cancelled && d.endsAt > at)
          .sort((a, b) => a.startsAt - b.startsAt)
          .slice(0, 5)
          .map((d) => ({ ...d })),
      ),
      findDrop: jest.fn(async (id: string) => {
        const d = drops.find((x) => String(x._id) === id);
        return d ? { ...d } : null;
      }),
      recentDropBuys: jest.fn(async (dropId: string, limit: number) =>
        plates
          .filter((p) => p.dropId === dropId && p.ownerId)
          .sort((a, b) => b.acquiredAt - a.acquiredAt)
          .slice(0, limit),
      ),
      names: jest.fn(
        async (ids: Types.ObjectId[]) =>
          new Map(ids.map((i) => [String(i), names.get(String(i)) ?? ''])),
      ),
      findByOwner: jest.fn(async () => []),
      retireOwner: jest.fn(async () => 2),
    };
    const config = {
      get: jest.fn(async (k: string) =>
        k === 'plates' ? PLATES_DEFAULTS : PLATE_TIERS_DEFAULTS,
      ),
    };
    service = new PlatesService(
      repo as any,
      config as any,
      { now: () => now } as any,
      {} as any,
      {} as any,
      reminders as any,
      redis as any,
      notif as any,
      analytics as any,
    );
  });

  describe('feed', () => {
    it('no drop: nothing live, no next drop, no ticker', async () => {
      const f = await service.feed(A);
      expect(f).toMatchObject({
        live: null,
        next: null,
        recent: [],
        here: null,
      });
    });

    it('live drop: copies left per plate and the ticker, newest first', async () => {
      const id = liveDrop();
      const f = await service.feed(A);
      expect(f.live?.id).toBe(id);
      expect(f.live?.plates).toEqual([
        { key: 'UAE:A:007', display: 'A 007', copies: 50, sold: 34, left: 16 },
        { key: 'KSA:B:0001', display: 'B 0001', copies: 80, sold: 3, left: 77 },
      ]);
      expect(f.recent).toEqual([
        {
          name: 'Faisal',
          key: 'UAE:A:007',
          display: 'A 007',
          edition: 34,
          copies: 50,
          at: new Date(now.getTime() - 12_000),
        },
        expect.objectContaining({
          name: 'Noura',
          display: 'B 0001',
          edition: 3,
        }),
      ]);
    });

    it("the ticker never carries another Captain's id", async () => {
      liveDrop();
      const f = await service.feed(B);
      const text = JSON.stringify(f.recent);
      expect(text).not.toContain(A);
      expect(text).not.toContain(B);
      for (const line of f.recent) {
        expect(Object.keys(line).sort()).toEqual(
          ['at', 'copies', 'display', 'edition', 'key', 'name'].sort(),
        );
      }
    });

    it('players here: distinct Captains in the last minute, hidden under 10 (#32)', async () => {
      liveDrop();
      const others = Array.from({ length: 9 }, () =>
        new Types.ObjectId().toHexString(),
      );
      expect((await service.feed(A)).here).toBeNull(); // 1
      expect((await service.feed(A)).here).toBeNull(); // still 1 (distinct)
      let last: number | null = 0;
      for (const id of others.slice(0, 8)) last = (await service.feed(id)).here;
      expect(last).toBeNull(); // 9
      expect((await service.feed(B)).here).toBe(10);
      expect((await service.feed(others[8])).here).toBe(11);
      now = new Date(now.getTime() + 61_000);
      expect((await service.feed(B)).here).toBeNull(); // only B in the last minute
    });

    it('a Redis failure hides the count (null), the rest still loads', async () => {
      liveDrop();
      redis.fail();
      const f = await service.feed(A);
      expect(f.here).toBeNull();
      expect(f.recent).toHaveLength(2);
    });

    it("next drop: open time and the Captain's Remind me", async () => {
      const id = addDrop();
      expect((await service.feed(A)).next).toEqual({
        id,
        startsAt: new Date(now.getTime() + HOUR),
        endsAt: new Date(now.getTime() + 73 * HOUR),
        reminded: false,
      });
      await service.setDropReminder(A, id);
      expect((await service.feed(A)).next?.reminded).toBe(true);
      expect((await service.feed(B)).next?.reminded).toBe(false);
    });
  });

  describe('Remind me', () => {
    it('set on an upcoming drop: Reminder on in the drops list too', async () => {
      const id = addDrop();
      expect(await service.setDropReminder(A, id)).toEqual({
        reminded: true,
        opensAt: new Date(now.getTime() + HOUR),
      });
      const d = (await service.drops(A)).drops.find((x) => x.id === id);
      expect(d?.reminded).toBe(true);
      expect(reminders.rows[0].target).toBe(PlateReminderTarget.DROP);
    });

    it('set twice keeps one reminder (idempotent)', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      await service.setDropReminder(A, id);
      expect(reminders.rows).toHaveLength(1);
    });

    it('an open drop takes no reminder: NOT_UPCOMING', async () => {
      const id = liveDrop();
      await expect(service.setDropReminder(A, id)).rejects.toMatchObject({
        response: { code: 'NOT_UPCOMING' },
      });
    });

    it('a cancelled or unknown drop: 404', async () => {
      const id = addDrop({ cancelled: true });
      await expect(service.setDropReminder(A, id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        service.setDropReminder(A, new Types.ObjectId().toHexString()),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('clear: Reminder off; clearing again is fine', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      expect(await service.clearDropReminder(A, id)).toEqual({
        reminded: false,
      });
      expect(await service.clearDropReminder(A, id)).toEqual({
        reminded: false,
      });
      const d = (await service.drops(A)).drops.find((x) => x.id === id);
      expect(d?.reminded).toBe(false);
    });

    it('the push goes once, when the drop opens', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      await service.setDropReminder(B, id);
      expect(await service.sendDueDropReminders()).toBe(0);
      now = new Date(now.getTime() + HOUR);
      expect(await service.sendDueDropReminders()).toBe(2);
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(notif.plateDropReminder).toHaveBeenCalledTimes(2);
      expect(notif.plateDropReminder).toHaveBeenCalledWith({
        userId: A,
        dropId: id,
        plateCount: 2,
        endsAt: expect.any(Date), // a quiet-hours shift dies when the drop closes
      });
    });

    it('EV-031 reminder_set fires once per change (set, clear), not on repeats', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      await service.setDropReminder(A, id);
      await service.clearDropReminder(A, id);
      await service.clearDropReminder(A, id);
      expect(analytics.emit.mock.calls.map((c) => c[0])).toEqual([
        {
          name: 'reminder_set',
          userId: A,
          params: { target: 'dropday', target_id: id, action: 'set' },
        },
        {
          name: 'reminder_set',
          userId: A,
          params: { target: 'dropday', target_id: id, action: 'clear' },
        },
      ]);
    });

    it('no push for a cleared reminder', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      await service.clearDropReminder(A, id);
      now = new Date(now.getTime() + HOUR);
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(notif.plateDropReminder).not.toHaveBeenCalled();
    });

    it('a cancelled drop is claimed without a push', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      drops[0].cancelled = true;
      now = new Date(now.getTime() + HOUR);
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(reminders.rows[0].sentAt).not.toBeNull();
      expect(notif.plateDropReminder).not.toHaveBeenCalled();
    });

    it('a drop that already closed is claimed without a push', async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      now = new Date(now.getTime() + 80 * HOUR);
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(reminders.rows[0].sentAt).not.toBeNull();
      expect(notif.plateDropReminder).not.toHaveBeenCalled();
    });

    it("account deletion removes the Captain's reminders", async () => {
      const id = addDrop();
      await service.setDropReminder(A, id);
      await service.setDropReminder(B, id);
      await service.purge(A);
      expect(reminders.rows.map((r) => String(r.userId))).toEqual([B]);
    });
  });

  describe('Drop Day schedule (Maulik §42.2)', () => {
    it('drops carry the weekly slot from config: Sunday 8 PM GST by default', async () => {
      expect((await service.drops(A)).schedule).toEqual({
        weekday: 0,
        hourGst: 20,
      });
    });

    it('live ops moves Drop Day: the schedule follows config', async () => {
      jest.spyOn(service, 'platesConfig').mockResolvedValueOnce({
        ...PLATES_DEFAULTS,
        drop_day: { weekday: 5, hour_gst: 21, window_hours: 48 },
      });
      expect((await service.drops(A)).schedule).toEqual({
        weekday: 5,
        hourGst: 21,
      });
    });
  });

  describe('BF53 · TC-417 the weekly slot before its drop is set up (#34)', () => {
    // now = Sun 22 Nov 12:00 UTC (16:00 GST): the slot is today 8 PM GST = 16:00 UTC, 72 h
    const SLOT = new Date('2026-11-22T16:00:00Z');
    const upcoming = async (u: string) =>
      (await service.drops(u)).drops.filter((d) => d.state === 'upcoming');

    it('no drop set up: the next drop is the weekly slot, Sunday 8 PM GST, no plates', async () => {
      const next = await upcoming(A);
      expect(next).toEqual([
        {
          id: slotDropId(SLOT),
          startsAt: SLOT,
          endsAt: new Date('2026-11-25T16:00:00Z'),
          state: 'upcoming',
          reminded: false,
          plates: [],
        },
      ]);
      expect(isSlotDropId(next[0].id)).toBe(true);
      expect(isSlotDropId(new Types.ObjectId().toHexString())).toBe(false);
    });

    it('a drop set up: only that drop, no slot entry', async () => {
      const id = addDrop();
      expect((await upcoming(A)).map((d) => d.id)).toEqual([id]);
    });

    it('Remind me on the slot: Reminder on (this Captain only), then off', async () => {
      const id = slotDropId(SLOT);
      expect(await service.setDropReminder(A, id)).toEqual({
        reminded: true,
        opensAt: SLOT,
      });
      expect((await upcoming(A))[0].reminded).toBe(true);
      expect((await upcoming(B))[0].reminded).toBe(false);
      await service.clearDropReminder(A, id);
      expect((await upcoming(A))[0].reminded).toBe(false);
      expect(reminders.rows).toHaveLength(0);
    });

    it('only the next slot takes a Remind me: a later one 404, a passed one NOT_UPCOMING', async () => {
      await expect(
        service.setDropReminder(
          A,
          slotDropId(new Date(SLOT.getTime() + 7 * 24 * HOUR)),
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        service.setDropReminder(
          A,
          slotDropId(new Date(SLOT.getTime() - 7 * 24 * HOUR)),
        ),
      ).rejects.toMatchObject({ response: { code: 'NOT_UPCOMING' } });
      expect(reminders.rows).toHaveLength(0);
    });

    it('live ops sets the drop up on the slot: Reminder on shows on it, one push when it opens', async () => {
      await service.setDropReminder(A, slotDropId(SLOT));
      const id = addDrop({
        startsAt: SLOT,
        endsAt: new Date(SLOT.getTime() + 72 * HOUR),
      });
      const next = await upcoming(A);
      expect(next.map((d) => [d.id, d.reminded])).toEqual([[id, true]]);
      expect(await service.sendDueDropReminders()).toBe(0);
      now = SLOT;
      expect(await service.sendDueDropReminders()).toBe(1);
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(notif.plateDropReminder).toHaveBeenCalledWith({
        userId: A,
        dropId: id,
        plateCount: 2,
        endsAt: new Date(SLOT.getTime() + 72 * HOUR),
      });
    });

    it('clearing the set-up drop clears a Remind me made on its slot', async () => {
      await service.setDropReminder(A, slotDropId(SLOT));
      const id = addDrop({
        startsAt: SLOT,
        endsAt: new Date(SLOT.getTime() + 72 * HOUR),
      });
      await service.clearDropReminder(A, id);
      expect((await upcoming(A))[0].reminded).toBe(false);
      now = SLOT;
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(notif.plateDropReminder).not.toHaveBeenCalled();
    });

    it('no drop opens on the slot: the reminder is claimed without a push', async () => {
      await service.setDropReminder(A, slotDropId(SLOT));
      now = SLOT;
      expect(await service.sendDueDropReminders()).toBe(0);
      expect(reminders.rows[0].sentAt).not.toBeNull();
      expect(notif.plateDropReminder).not.toHaveBeenCalled();
    });
  });
});
