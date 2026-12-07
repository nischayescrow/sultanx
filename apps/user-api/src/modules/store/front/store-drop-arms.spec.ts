import { AB_DROP_HOUR_PARAM } from '@/modules/config/keys/ab.schema';
import type { DropDef } from './store-calendar';
import { armDrops, armWeekHour } from './store-drop-arms';
import { StoreFrontService } from './store-front.service';

/**
 * BF26 EX-011 "Drop go-live hour" (A/B Specs: A Thu 20:00 GST, B 21:00 GST;
 * drops 7 / 14 / 21 / 28 Jan 2027; unit = country × drop).
 */
const drop = (id: string, day: string): DropDef => ({
  id,
  name: id,
  cars: [],
  accessories: [],
  at: `${day}T16:00:00.000Z`, // 20:00 GST
});
const DROPS = [
  drop('DROP-01', '2026-12-31'),
  drop('DROP-02', '2027-01-07'),
  drop('DROP-03', '2027-01-14'),
];
const at = (iso: string) => new Date(iso);

describe('armDrops / armWeekHour', () => {
  it('moves only the test drops, to the arm hour on the same GST day', () => {
    const out = armDrops(DROPS, new Map([['DROP-02', 21]]));
    expect(out.map((d) => d.at)).toEqual([
      '2026-12-31T16:00:00.000Z',
      '2027-01-07T17:00:00.000Z', // 21:00 GST
      '2027-01-14T16:00:00.000Z',
    ]);
    expect(armDrops(DROPS, new Map())).toEqual(DROPS);
  });

  it('the week turns over at the arm hour on the drop day, else the live hour', () => {
    const hours = new Map([['DROP-02', 21]]);
    const drops = armDrops(DROPS, hours);
    // 20:30 GST on the B drop day: the old week still runs, at 21:00.
    expect(armWeekHour(drops, hours, at('2027-01-07T16:30:00.000Z'), 20)).toBe(
      21,
    );
    // Inside the B drop week.
    expect(armWeekHour(drops, hours, at('2027-01-10T10:00:00.000Z'), 20)).toBe(
      21,
    );
    // Two days before: not yet the test drop's day window.
    expect(armWeekHour(drops, hours, at('2027-01-05T10:00:00.000Z'), 20)).toBe(
      20,
    );
  });
});

describe('StoreFrontService · EX-011 per-country drop time + EV-039 at go-live', () => {
  function setup(
    now: Date,
    arms: Map<string, { expId: string; arm: object }>,
    opts: { live?: boolean; storeCountry?: unknown } = {},
  ) {
    const contexts: unknown[] = [];
    const store = {
      context: jest.fn(
        async (arm?: { drops: DropDef[]; dropHourGst: number }) => {
          contexts.push(arm ?? null);
          return {
            now,
            cfg: {
              drops: arm?.drops ?? DROPS,
              drop_hour_gst: arm?.dropHourGst ?? 20,
            },
          };
        },
      ),
    };
    const ab = {
      countryDropArms: jest.fn(async () => arms),
      countryDropLive: jest.fn(async () => opts.live ?? true),
    };
    const users = {
      findLeanById: jest.fn(async () => ({
        storeCountry: opts.storeCountry ?? null,
      })),
    };
    const exposed: unknown[][] = [];
    const exposures = {
      exposeOnce: jest.fn(async (...a: unknown[]) => {
        exposed.push(a);
        return true;
      }),
    };
    const deps: unknown[] = Array(12).fill(undefined);
    deps[0] = store;
    deps[9] = ab;
    deps[10] = exposures;
    deps[11] = users;
    const svc = new (
      StoreFrontService as unknown as new (...a: unknown[]) => StoreFrontService
    )(...deps);
    const armed = (u: string, c: string) =>
      (
        svc as unknown as {
          dropArmContext(
            u: string,
            c: string,
          ): Promise<{
            cfg: { drops: DropDef[]; drop_hour_gst: number };
          } | null>;
        }
      ).dropArmContext(u, c);
    return { svc, armed, exposed, contexts, users };
  }
  const B = (expId = 'EX-011') => ({
    expId,
    arm: { variant: 'B', params: { [AB_DROP_HOUR_PARAM]: 21 }, paused: false },
  });
  const A = {
    expId: 'EX-011',
    arm: { variant: 'A', params: {}, paused: false },
  };

  it('B country: the drop opens at 21:00 GST; EV-039 once after go-live', async () => {
    const live = at('2027-01-07T17:30:00.000Z'); // 21:30 GST
    const { armed, exposed } = setup(live, new Map([['DROP-02', B()]]));
    const ctx = await armed('u1', 'EG');
    expect(ctx!.cfg.drops[1].at).toBe('2027-01-07T17:00:00.000Z');
    expect(ctx!.cfg.drop_hour_gst).toBe(21);
    await armed('u1', 'EG');
    expect(exposed).toEqual([['u1', 'EX-011', 'B']]);
  });

  it('B country before 21:00: last week still runs, no exposure yet', async () => {
    const early = at('2027-01-07T16:30:00.000Z'); // 20:30 GST
    const { armed, exposed } = setup(early, new Map([['DROP-02', B()]]));
    await armed('u1', 'MA');
    expect(exposed).toEqual([]);
  });

  it('A (control) country: live time, exposed as A after go-live', async () => {
    const live = at('2027-01-07T16:30:00.000Z');
    const { armed, exposed } = setup(live, new Map([['DROP-02', A]]));
    const ctx = await armed('u2', 'MA');
    expect(ctx!.cfg.drops[1].at).toBe(DROPS[1].at);
    expect(exposed).toEqual([['u2', 'EX-011', 'A']]);
  });

  it('the market is the saved storeCountry, read only while a switchback is live', async () => {
    const t = at('2027-01-08T00:00:00.000Z');
    const off = setup(t, new Map(), { live: false, storeCountry: 'EG' });
    expect(await off.svc.marketCountryOf('u1')).toBeNull();
    expect(off.users.findLeanById).not.toHaveBeenCalled();
    const on = setup(t, new Map(), { storeCountry: 'MA' });
    expect(await on.svc.marketCountryOf('u1')).toBe('MA');
    expect(on.users.findLeanById).toHaveBeenCalledWith('u1', {
      storeCountry: 1,
    });
    const bad = setup(t, new Map(), { storeCountry: 'Egypt' });
    expect(await bad.svc.marketCountryOf('u1')).toBeNull();
    const none = setup(t, new Map());
    expect(await none.svc.marketCountryOf('u1')).toBeNull();
  });

  it('no switchback for the country: null (the caller uses the live store)', async () => {
    const { armed, exposed } = setup(at('2027-01-08T00:00:00.000Z'), new Map());
    expect(await armed('u3', 'AE')).toBeNull();
    expect(exposed).toEqual([]);
  });
});
