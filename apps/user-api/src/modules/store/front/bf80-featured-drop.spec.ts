import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import {
  featuredDropIssues,
  STORE_DEFAULTS,
  storeSchema,
  type StoreConfig,
} from '@/modules/config/keys/store.schema';
import {
  type FeaturedWeek,
  NotifSchedulerService,
} from '@/modules/notif/notif-scheduler.service';
import {
  currentDrop,
  releaseMap,
  type DropDef,
  type FeaturedKind,
} from './store-calendar';
import { StoreClock } from './store-clock';
import { StoreContextService } from './store-context.service';
import { armDrops } from './store-drop-arms';
import { releaseIndex } from './store-items';

/**
 * BF80 · Store Design #9 / #13 (Maulik §148, Ashish §98 #7 / §100): "a week is
 * never skipped". A drop row with `featured` runs ONE earlier car instead of a
 * new one: 'car_of_week' (the launch month, a Drop 01 car) or 'redrop' (after
 * it, a car from any earlier drop).
 */
const at = (day: string) => `${day}T16:00:00.000Z`; // Thursday 20:00 GST

const featuredRow = (
  id: string,
  day: string,
  car: string,
  featured: FeaturedKind | null,
  over: Partial<DropDef> = {},
): DropDef => ({
  id,
  name: 'Sandstorm',
  cars: [car],
  accessories: [],
  at: at(day),
  featured,
  ...over,
});

/** Drop 01 (launch line-up) + Drop 02, then the given extra rows. */
const config = (...extra: DropDef[]): StoreConfig => {
  const c = structuredClone(STORE_DEFAULTS);
  c.drops = [c.drops[0], c.drops[1], ...extra];
  return c;
};
const issues = (c: StoreConfig) => {
  const r = storeSchema.safeParse(c);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('BF80 · featured drop rules (store.schema)', () => {
  it('Car of the week: a Drop 01 car on a launch-month Thursday passes, for CAR-002 / 003 / 004', () => {
    for (const car of ['CAR-002', 'CAR-003', 'CAR-004']) {
      expect(
        issues(
          config(featuredRow('DROP-03', '2027-01-21', car, 'car_of_week')),
        ),
      ).toEqual([]);
    }
  });

  it('Legendary case (Ashish 2026-12-18): a late 7 Jan CAR-005 (Legendary) runs CAR-003 Night Matte as Car of the week', () => {
    // Drop 01 has no Legendary: the highest Drop 01 car (Epic CAR-003) takes the week.
    const c = structuredClone(STORE_DEFAULTS);
    c.drops = [
      c.drops[0],
      featuredRow('DROP-02', '2027-01-07', 'CAR-003', 'car_of_week', {
        name: 'Night Matte',
      }),
    ];
    expect(issues(c)).toEqual([]);
  });

  it('a normal drop is unchanged: a car in two normal drops is still refused', () => {
    const msgs = issues(
      config(featuredRow('DROP-03', '2027-01-21', 'CAR-002', null)),
    );
    expect(msgs.some((m) => /CAR-002 is in two drops/.test(m))).toBe(true);
  });

  it('both kinds: exactly one car, no accessories', () => {
    for (const kind of ['car_of_week', 'redrop'] as const) {
      const day = kind === 'car_of_week' ? '2027-01-21' : '2027-02-04';
      const two = issues(
        config(
          featuredRow('DROP-03', day, 'CAR-002', kind, {
            cars: ['CAR-002', 'CAR-004'],
          }),
        ),
      );
      expect(two.some((m) => /exactly one car/.test(m))).toBe(true);
      const acc = issues(
        config(
          featuredRow('DROP-03', day, 'CAR-002', kind, {
            accessories: ['SPD-001'],
          }),
        ),
      );
      expect(acc.some((m) => /no accessories/.test(m))).toBe(true);
    }
  });

  it('the car must be in an earlier drop (not a new car, not the same day)', () => {
    const fresh = issues(
      config(featuredRow('DROP-03', '2027-02-04', 'CAR-014', 'redrop')),
    );
    expect(
      fresh.some((m) => /CAR-014 must be in an earlier drop/.test(m)),
    ).toBe(true);
    // CAR-005 opens in DROP-02 on 7 Jan: a featured week the same instant is not earlier.
    const same = issues(
      config(featuredRow('DROP-03', '2027-01-07', 'CAR-005', 'car_of_week')),
    );
    expect(same.some((m) => /CAR-005 must be in an earlier drop/.test(m))).toBe(
      true,
    );
  });

  it('Car of the week: only in the launch month and only with a Drop 01 car', () => {
    const feb = issues(
      config(featuredRow('DROP-03', '2027-02-04', 'CAR-002', 'car_of_week')),
    );
    expect(feb.some((m) => /launch month/.test(m))).toBe(true);
    const drop02 = issues(
      config(featuredRow('DROP-03', '2027-01-21', 'CAR-005', 'car_of_week')),
    );
    expect(drop02.some((m) => /not a Drop 01 car/.test(m))).toBe(true);
  });

  it('Re-Drop kind: only after the launch month, any earlier car, no votes or rest needed', () => {
    for (const car of ['CAR-005', 'CAR-002']) {
      expect(
        issues(config(featuredRow('DROP-03', '2027-02-04', car, 'redrop'))),
      ).toEqual([]);
    }
    const jan = issues(
      config(featuredRow('DROP-03', '2027-01-21', 'CAR-005', 'redrop')),
    );
    expect(jan.some((m) => /only after the launch month/.test(m))).toBe(true);
  });

  it('the launch month comes from the drop calendar, not a fixed month', () => {
    const first = Date.parse('2027-03-04T16:00:00.000Z');
    const firstOpen = new Map([['CAR-001', first]]);
    const row = (kind: 'car_of_week' | 'redrop', day: string) => ({
      cars: ['CAR-001'],
      accessories: [],
      at: at(day),
      featured: kind,
    });
    // a calendar that opens in March: March is the launch month, January never was
    expect(
      featuredDropIssues(row('car_of_week', '2027-03-25'), firstOpen, first),
    ).toEqual([]);
    expect(
      featuredDropIssues(row('redrop', '2027-04-08'), firstOpen, first),
    ).toEqual([]);
    expect(
      featuredDropIssues(row('redrop', '2027-03-25'), firstOpen, first),
    ).toHaveLength(1);
  });

  it('a saved row without the field (every drop before BF80) still reads', () => {
    expect(storeSchema.safeParse(structuredClone(STORE_DEFAULTS)).success).toBe(
      true,
    );
  });
});

describe('BF80 · the featured week in the Store calendar', () => {
  const drops = config(
    featuredRow('DROP-03', '2027-01-21', 'CAR-002', 'car_of_week'),
  ).drops;

  it('the first release date is kept: a featured week never moves it', () => {
    const { cars } = releaseMap(drops);
    expect(cars.get('CAR-002')!.toISOString()).toBe('2026-12-31T21:00:00.000Z');
    // also when the featured row is listed first
    const rev = releaseMap([...drops].reverse());
    expect(rev.cars.get('CAR-002')!.toISOString()).toBe(
      '2026-12-31T21:00:00.000Z',
    );
    const rel = releaseIndex(drops);
    // 21 Jan is long after its 7-day window: no NEW (inDropWindow) for the car.
    expect(rel.releasedAt('CAR-002')!.toISOString()).toBe(
      '2026-12-31T21:00:00.000Z',
    );
  });

  it('that Thursday is a live drop week (never skipped), the old drop ended', () => {
    const now = new Date('2027-01-22T10:00:00.000Z');
    const cur = currentDrop(drops, now);
    expect(cur?.drop.id).toBe('DROP-03');
    expect(cur?.drop.featured).toBe('car_of_week');
    expect(cur?.endsAt.toISOString()).toBe('2027-01-28T16:00:00.000Z');
  });

  it('EX-011 never moves a featured week (not a new drop)', () => {
    const out = armDrops(drops, new Map([['DROP-03', 21]]));
    expect(out.find((d) => d.id === 'DROP-03')!.at).toBe(at('2027-01-21'));
  });
});

describe('BF80 · NT-010 in a featured week (variant C / D)', () => {
  const NOW = new Date('2027-01-21T17:05:00.000Z'); // 20:05 Riyadh, drop night
  const gddCopy = (variant: string, title: string) => ({
    variant,
    template_en: null,
    template_ar: null,
    title_en: title,
    body_en: 'x',
    cta_en: 'See the Drop',
    title_ar: null,
    body_ar: null,
    cta_ar: null,
    image_url: null,
  });

  const run = async (
    week: FeaturedWeek | null | 'none',
    over: Record<string, unknown> = {},
    templates?: unknown,
  ) => {
    const sent: {
      variant: string;
      vars: Record<string, unknown>;
      copy: any;
    }[] = [];
    const campaign = {
      _id: 'c1',
      name: 'Thursday drop',
      nt: 'NT-010',
      channel: 'push',
      status: 'running',
      copies: [gddCopy('A', '{drop_name} is live'), gddCopy('B', 'Souk')],
      vars: { drop_name: 'Dune' },
      expId: null,
      splitPercent: 0,
      holdoutPercent: 0,
      segmentId: 'SG-01',
      deeplink: 'store/drop/DROP-03',
      nextRunAt: new Date('2027-01-21T17:00:00.000Z'),
      schedule: {
        mode: 'recurring',
        local_time: false,
        at: null,
        day: null,
        slot: '20:00',
        repeat: 'weekly',
        weekday: 4,
        until: null,
      },
      ...over,
    };
    const campaigns = {
      findById: jest.fn().mockResolvedValue({ status: 'running' }),
      update: jest.fn().mockResolvedValue(null),
      incCounters: jest.fn().mockResolvedValue(undefined),
    };
    const send = {
      sendMany: jest.fn(async (reqs: any[]) => {
        sent.push(...reqs);
        return reqs.map(() => ({ outcome: 'sent', reason: null }));
      }),
    };
    const marks = { claim: jest.fn().mockResolvedValue(true) };
    const tokens = {
      findByUsers: jest.fn().mockResolvedValue([{ userId: 'u1' }]),
    };
    const exposures = { exposeOnce: jest.fn() };
    const none = undefined as never;
    const service = new NotifSchedulerService(
      none,
      send as never,
      none,
      campaigns as never,
      marks as never,
      none,
      none,
      tokens as never,
      none,
      { now: () => NOW } as never,
      none,
      none,
      exposures as never,
      none,
      templates as never,
    );
    const arms = jest.fn();
    (service as any).experimentArms = arms;
    jest
      .spyOn(service, 'segmentPage')
      .mockResolvedValueOnce(['u1'])
      .mockResolvedValue([]);
    if (week !== 'none') {
      service.setDropPushTiming({
        plan: async () => null,
        countriesOf: async () => new Map(),
        featuredAround: async () => week,
      });
    }
    await (service as any).runCampaign(campaign, NOW);
    return { sent, arms, exposures };
  };

  it('car_of_week: variant C with the car name, in place of A', async () => {
    const { sent } = await run({ kind: 'car_of_week', carName: 'Sandstorm' });
    expect(sent).toHaveLength(1);
    expect(sent[0].variant).toBe('C');
    expect(sent[0].vars).toEqual({ drop_name: 'Dune', car_name: 'Sandstorm' });
    expect(sent[0].copy.en).toEqual({
      title: '{car_name} is Car of the week',
      body: 'See it in the Showroom tonight.',
      cta: 'See the Car',
    });
  });

  it('redrop: variant D', async () => {
    const { sent } = await run({ kind: 'redrop', carName: 'Dune Runner' });
    expect(sent[0].variant).toBe('D');
    expect(sent[0].vars.car_name).toBe('Dune Runner');
    expect(sent[0].copy.en).toEqual({
      title: '{car_name} is back',
      body: "Tonight's Re-Drop is in the Showroom.",
      cta: 'See the Car',
    });
  });

  it('EX-034 gives no variant that week: no arm lookup, no exposure', async () => {
    const { sent, arms, exposures } = await run(
      { kind: 'car_of_week', carName: 'Sandstorm' },
      { expId: 'EX-034' },
    );
    expect(sent[0].variant).toBe('C');
    expect(arms).not.toHaveBeenCalled();
    expect(exposures.exposeOnce).not.toHaveBeenCalled();
  });

  it('a normal week keeps the campaign copy (A) and its own vars', async () => {
    for (const week of [null, 'none'] as const) {
      const { sent } = await run(week);
      expect(sent[0].variant).toBe('A');
      expect(sent[0].vars).toEqual({ drop_name: 'Dune' });
    }
  });

  it('other notification types are not touched in a featured week', async () => {
    const { sent } = await run(
      { kind: 'car_of_week', carName: 'Sandstorm' },
      { nt: 'NT-023' },
    );
    expect(sent[0].variant).toBe('A');
  });

  it('an approved template of C wins over the GDD text', async () => {
    const approved = jest.fn(
      async (_nt: string, variant: string, loc: string) =>
        variant === 'C' && loc === 'en'
          ? {
              _id: 't1',
              title: '{car_name} is the Car of the week',
              body: 'b',
              cta: 'c',
              imageUrl: null,
            }
          : null,
    );
    const { sent } = await run(
      { kind: 'car_of_week', carName: 'Sandstorm' },
      {},
      { approved },
    );
    expect(sent[0].copy.en.title).toBe('{car_name} is the Car of the week');
    expect(sent[0].templateId).toBe('t1');
  });
});

describe('BF80 · the Store context in a featured week', () => {
  // The repo is a stub that returns nothing: only the calendar part is read.
  const setup = async (cfg: StoreConfig, now: Date) => {
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockImplementation(() => now);
    const redis = fakeRedis();
    const config = new RemoteConfigService(
      new InMemoryConfigEntries() as never,
      new InMemoryConfigSnapshots() as never,
      redis.service as never,
      redis.client as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
      clock,
    );
    await config.onModuleInit();
    const draft = await config.createDraft('store', cfg);
    await config.activate('store', draft.version);
    const repo = new Proxy(
      {},
      {
        get: (_t, name) => async (arg: unknown) =>
          name === 'findSlot'
            ? null
            : name === 'insertSlot'
              ? { row: arg, created: false }
              : [],
      },
    ) as never;
    const svc = new StoreContextService(repo, config, new StoreClock(clock));
    svc.onModuleInit();
    return svc;
  };

  it('car_of_week: the car is in featuredCodes (no deal), the drop carries the mark, no new drop', async () => {
    const cfg = config(
      featuredRow('DROP-03', '2027-01-21', 'CAR-002', 'car_of_week'),
    );
    const ctx = await (
      await setup(cfg, new Date('2027-01-22T10:00:00.000Z'))
    ).context();
    expect(ctx.drop?.drop.id).toBe('DROP-03');
    expect(ctx.drop?.drop.featured).toBe('car_of_week');
    expect([...ctx.featuredCodes]).toEqual(['CAR-002']);
    // the earlier week's normal drop has no featured codes
    const normal = await (
      await setup(cfg, new Date('2027-01-08T10:00:00.000Z'))
    ).context();
    expect(normal.drop?.drop.id).toBe('DROP-02');
    expect(normal.featuredCodes.size).toBe(0);
  });
});
