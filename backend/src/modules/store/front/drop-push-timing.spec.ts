import { Types } from 'mongoose';
import { switchbackArm } from '@/modules/config/ab.service';
import {
  AB_DROP_HOUR_PARAM,
  type AbExperiment,
} from '@/modules/config/keys/ab.schema';
import { NotifSchedulerService } from '@/modules/notif/notif-scheduler.service';
import type {
  SendRequest,
  SendResult,
} from '@/modules/notif/notif-send.service';
import { CampaignStatus } from '@/modules/notif/schemas/notif-campaign.schema';
import { SendOutcome } from '@/modules/notif/types/notif.types';
import type { DropDef } from './store-calendar';
import { DropPushTimingService } from './drop-push-timing.service';
import { armDrops, armHoursOf, dropNear } from './store-drop-arms';

/**
 * BF26 EX-011 · NT-010 (Maulik §89 #1): the Thursday drop push follows each
 * country's switchback arm: arm B → store golive and NT-010 both 21:00 GST,
 * arm A → both 20:00 GST. Ashish 2026-11-28: week 1 EG on A, MA on B,
 * swapping weekly (`first: 'A'`, countries [EG, MA]).
 */
const drop = (id: string, day: string): DropDef => ({
  id,
  name: id,
  cars: [],
  accessories: [],
  at: `${day}T16:00:00.000Z`, // 20:00 GST
});
// Ashish 2026-11-28 (Bilkesh OK): the 4 EX-011 drops are Thu 7, 14, 21 and
// 28 Jan (Drop 01 goes live 1 Jan with the soft launch, not in the test).
const DROPS = [
  drop('DROP-02', '2027-01-07'),
  drop('DROP-03', '2027-01-14'),
  drop('DROP-04', '2027-01-21'),
  drop('DROP-05', '2027-01-28'),
];
const GST_20 = (day: string) => new Date(`${day}T16:00:00.000Z`);
const GST_21 = (day: string) => new Date(`${day}T17:00:00.000Z`);

const ex011 = {
  exp_id: 'EX-011',
  name: 'Drop go-live hour',
  layer: 'LY-03',
  unit: 'country_drop',
  state: 'running',
  risk_tier: 'low',
  traffic_bp: 10_000,
  geos: null,
  switchback: {
    countries: ['EG', 'MA'],
    drops: DROPS.map((d) => d.id),
    first: 'A',
  },
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    {
      id: 'B',
      control: false,
      weight_bp: 5_000,
      params: { [AB_DROP_HOUR_PARAM]: 21 },
    },
  ],
} as unknown as AbExperiment;

/** AbService's countryDropArms with the real switchback rule. */
function armsOf(country: string) {
  const out = new Map<string, { expId: string; arm: object }>();
  for (const d of DROPS) {
    const a = switchbackArm(ex011, country, d.id, { softLaunch: false });
    if (a) out.set(d.id, { expId: 'EX-011', arm: a });
  }
  return out;
}

function timing(countries: string[] = ['EG', 'MA']) {
  const ab = {
    countryDropCountries: jest.fn(async () => countries),
    countryDropArms: jest.fn(async (c: string) => armsOf(c)),
  };
  const store = {
    context: jest.fn(async () => ({ cfg: { drops: DROPS } })),
  };
  const scheduler = { setDropPushTiming: jest.fn() };
  const svc = new DropPushTimingService(
    {} as never,
    store as never,
    ab as never,
    scheduler as never,
  );
  return { svc, ab, scheduler };
}

/** What the Store opens for a country (StoreFrontService.dropArmContext). */
const storeGolive = (country: string, dropId: string) =>
  new Date(
    armDrops(DROPS, armHoursOf(armsOf(country) as never)).find(
      (d) => d.id === dropId,
    )!.at,
  );

describe('NT-010 push time = the store golive of each country (EX-011 switchback)', () => {
  it('EG on B / MA on A for one drop, swapped the next week', async () => {
    const { svc } = timing();
    // DROP-03 (14 Jan): EG on B, MA on A.
    const w2 = await svc.plan(GST_20('2027-01-14'));
    expect(w2?.dropId).toBe('DROP-03');
    expect(w2?.countries.get('EG')).toEqual(GST_21('2027-01-14'));
    expect(w2?.countries.get('MA')).toEqual(GST_20('2027-01-14'));
    // DROP-04 (21 Jan): swapped.
    const w3 = await svc.plan(GST_20('2027-01-21'));
    expect(w3?.dropId).toBe('DROP-04');
    expect(w3?.countries.get('EG')).toEqual(GST_20('2027-01-21'));
    expect(w3?.countries.get('MA')).toEqual(GST_21('2027-01-21'));
    // Push time = store golive for each country, every test drop.
    for (const d of DROPS) {
      const p = await svc.plan(new Date(d.at));
      for (const c of ['EG', 'MA']) {
        expect(p?.countries.get(c)).toEqual(storeGolive(c, d.id));
      }
    }
  });

  it('week 1 (7 Jan): EG on A at 20:00, MA on B at 21:00 (Ashish 2026-11-28)', async () => {
    const p = await timing().svc.plan(GST_20('2027-01-07'));
    expect(p?.countries.get('EG')).toEqual(GST_20('2027-01-07'));
    expect(p?.countries.get('MA')).toEqual(GST_21('2027-01-07'));
    expect(p?.liveAt).toEqual(GST_20('2027-01-07'));
  });

  it('no live switchback or no drop that night → null (the campaign keeps its own slot)', async () => {
    expect(await timing([]).svc.plan(GST_20('2027-01-14'))).toBeNull();
    expect(await timing().svc.plan(GST_20('2027-01-10'))).toBeNull();
    expect(dropNear(DROPS, new Date('2027-01-14T03:59:00.000Z'))).toBeNull();
    expect(dropNear(DROPS, new Date('2027-01-14T04:00:00.000Z'))?.id).toBe(
      'DROP-03',
    );
  });

  it('7, 14, 21, 28 Jan: each country runs each arm twice (A 20:00, B 21:00 GST), push = store golive', async () => {
    const { svc } = timing();
    const want: Record<string, string> = {
      // day: EG arm / MA arm
      '2027-01-07': 'AB',
      '2027-01-14': 'BA',
      '2027-01-21': 'AB',
      '2027-01-28': 'BA',
    };
    const hour = (arm: string, day: string) =>
      arm === 'A' ? GST_20(day) : GST_21(day);
    for (const [day, [eg, ma]] of Object.entries(want)) {
      const p = await svc.plan(GST_20(day));
      expect(p?.countries.get('EG')).toEqual(hour(eg, day));
      expect(p?.countries.get('MA')).toEqual(hour(ma, day));
      for (const c of ['EG', 'MA']) {
        expect(p?.countries.get(c)).toEqual(storeGolive(c, p!.dropId));
      }
    }
  });

  it('registers itself with the scheduler', () => {
    const { svc, scheduler } = timing();
    svc.onModuleInit();
    expect(scheduler.setDropPushTiming).toHaveBeenCalledWith(svc);
  });
});

const U = {
  eg: '64b0000000000000000000c1',
  ma: '64b0000000000000000000c2',
  sa: '64b0000000000000000000c3',
  none: '64b0000000000000000000c4',
};
const COUNTRY: Record<string, string> = {
  [U.eg]: 'EG',
  [U.ma]: 'MA',
  [U.sa]: 'SA',
};

describe('NotifSchedulerService · NT-010 campaign at each country golive', () => {
  // Drop night DROP-03 (14 Jan 2027): EG on B (21:00 GST), MA on A (20:00 GST).
  function setup(opts: { nt?: string; timing?: boolean } = {}) {
    const row = {
      _id: new Types.ObjectId('64b0000000000000000000ab'),
      name: 'Drop',
      nt: opts.nt ?? 'NT-010',
      channel: 'push',
      copies: [
        {
          variant: 'A',
          template_en: null,
          template_ar: null,
          title_en: '{drop_name} is live',
          body_en: 'b',
          cta_en: 'See',
          title_ar: null,
          body_ar: null,
          cta_ar: null,
          image_url: null,
        },
      ],
      splitPercent: null,
      expId: null,
      holdoutPercent: 0,
      vars: { drop_name: 'Drop 03' },
      notice: null,
      deeplink: null,
      segmentId: 'SG-01',
      schedule: {
        mode: 'once',
        local_time: false,
        at: '2027-01-14T16:00:00.000Z', // golive 20:00 GST
        day: null,
        slot: null,
        repeat: null,
        weekday: null,
        until: null,
      },
      status: CampaignStatus.RUNNING,
      nextRunAt: new Date('2027-01-14T16:00:00.000Z'),
      approvals: [],
      approvalsNeeded: 1,
      counters: {},
    };
    const campaigns = {
      due: jest.fn().mockResolvedValue([row]),
      update: jest.fn().mockResolvedValue(row),
      findById: jest.fn().mockResolvedValue(row),
      incCounters: jest.fn(),
    };
    const claimed = new Set<string>();
    const marks = {
      claim: jest.fn(async (k: string) =>
        claimed.has(k) ? false : (claimed.add(k), true),
      ),
      release: jest.fn(async (k: string) => claimed.delete(k)),
    };
    const sources = {
      newPlayers: jest.fn(async (_s: unknown, after: string | null) =>
        after ? [] : Object.values(U),
      ),
    };
    const tokens = {
      findByUsers: jest.fn(async (ids: string[]) =>
        ids.map((u) => ({ userId: u, token: `t-${u}` })),
      ),
    };
    const sends: { at: Date; userId: string }[] = [];
    let now = new Date('2027-01-14T16:00:00.000Z');
    const send = {
      sendMany: jest.fn(async (reqs: SendRequest[]) =>
        reqs.map((r): SendResult => {
          sends.push({ at: now, userId: r.userId });
          return {
            userId: r.userId,
            sendId: `s-${r.userId}`,
            outcome: SendOutcome.SENT,
            reason: null,
          };
        }),
      ),
    };
    const config = { get: jest.fn(async () => ({})), onChange: jest.fn() };
    const service = new NotifSchedulerService(
      {} as never,
      send as never,
      {} as never,
      campaigns as never,
      marks as never,
      sources as never,
      {} as never,
      tokens as never,
      config as never,
      { now: () => now } as never,
      {} as never,
      undefined,
      undefined,
    );
    (service as unknown as { segmentPage: unknown }).segmentPage = (
      _seg: string,
      after: string | null,
    ) => Promise.resolve(after ? [] : Object.values(U));
    if (opts.timing !== false) {
      const { svc } = timing();
      service.setDropPushTiming({
        plan: (around) => svc.plan(around),
        countriesOf: async (ids) =>
          new Map(ids.filter((u) => COUNTRY[u]).map((u) => [u, COUNTRY[u]])),
      });
    }
    const at = (iso: string) => {
      now = new Date(iso);
    };
    const sentAt = (u: string) => sends.find((s) => s.userId === u)?.at;
    return { service, sends, at, sentAt, campaigns };
  }

  it('MA (arm A) and Captains outside the test at 20:00; EG (arm B) waits for 21:00', async () => {
    const { service, at, sentAt, campaigns } = setup();
    at('2027-01-14T16:00:00.000Z'); // 20:00 GST
    await service.runCampaigns();
    expect(sentAt(U.ma)).toEqual(GST_20('2027-01-14'));
    expect(sentAt(U.sa)).toEqual(GST_20('2027-01-14'));
    expect(sentAt(U.none)).toEqual(GST_20('2027-01-14'));
    expect(sentAt(U.eg)).toBeUndefined();
    expect(campaigns.update).not.toHaveBeenCalled(); // not completed yet

    at('2027-01-14T16:45:00.000Z');
    await service.runCampaigns();
    expect(sentAt(U.eg)).toBeUndefined();

    at('2027-01-14T17:00:00.000Z'); // 21:00 GST = EG's store golive
    await service.runCampaigns();
    expect(sentAt(U.eg)).toEqual(GST_21('2027-01-14'));
    expect(campaigns.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ status: CampaignStatus.COMPLETED }),
    );
  });

  it('each Captain gets one push across the ticks', async () => {
    const { service, at, sends } = setup();
    for (const t of [
      '2027-01-14T16:00:00.000Z',
      '2027-01-14T16:15:00.000Z',
      '2027-01-14T17:00:00.000Z',
      '2027-01-14T17:15:00.000Z',
    ]) {
      at(t);
      await service.runCampaigns();
    }
    const ids = sends.map((s) => s.userId).sort();
    expect(ids).toEqual(Object.values(U).sort());
  });

  it('other NTs, or no Store timing, keep the campaign slot for everyone', async () => {
    for (const opts of [{ nt: 'NT-023' }, { timing: false }]) {
      const { service, at, sentAt } = setup(opts);
      at('2027-01-14T16:00:00.000Z');
      await service.runCampaigns();
      expect(sentAt(U.eg)).toEqual(GST_20('2027-01-14'));
      expect(sentAt(U.ma)).toEqual(GST_20('2027-01-14'));
    }
  });
});
