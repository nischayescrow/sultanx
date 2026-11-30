import { Logger } from '@nestjs/common';
import {
  BATTLE_PASSES_DEFAULTS,
  type BattlePassesConfig,
} from '../config/keys/battle-passes.schema';
import { MISSION_BOARDS_DEFAULTS } from '../config/keys/mission-boards.schema';
import {
  SEASON_CALENDAR_DEFAULTS,
  type SeasonCalendarConfig,
} from '../config/keys/season-calendar.schema';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { RewardGrantKind } from '../reward-grant/schemas/reward-grant.schema';
import { withS1Placeholders } from './testing/s1-placeholders';
import {
  BF30_GRANT_REWRITE,
  BattlePassService,
  TEST_REWARD_NAME,
  TEST_TITLE_NAME,
  bpClaimKey,
  matchBoardRow,
  type ClaimedMission,
} from './battle-pass.service';

const USER = '64b000000000000000000001';
const IN_BP1 = new Date('2027-02-12T09:00:00Z');
const BP1_GRACE = new Date('2027-03-03T09:00:00Z');
const IN_S1 = new Date('2027-01-10T09:00:00Z');

type State = {
  passId: string;
  bpxp: number;
  bpxpKeys: string[];
  premium: boolean;
  tiersBought: number;
  claimedFree: number[];
  claimedPremium: number[];
  purchases: {
    key: string;
    kind: string;
    tiers: number;
    payFrom?: number | null;
    payTo?: number | null;
  }[];
  payoutPending?: boolean;
  graceSettledAt?: Date | null;
};

function setup(
  opts: {
    at?: Date;
    rg?: number;
    guest?: boolean;
    seasons?: SeasonCalendarConfig;
    passes?: BattlePassesConfig;
  } = {},
) {
  const states = new Map<string, State>();
  const row = (passId: string): State => {
    if (!states.has(passId)) {
      states.set(passId, {
        passId,
        bpxp: 0,
        bpxpKeys: [],
        premium: false,
        tiersBought: 0,
        claimedFree: [],
        claimedPremium: [],
        purchases: [],
      });
    }
    return states.get(passId)!;
  };
  const repo = {
    find: jest.fn(async (_u: string, p: string) => states.get(p) ?? null),
    ensure: jest.fn(async (_u: string, p: string) => ({ ...row(p) })),
    addBpxp: jest.fn(async (_u: string, p: string, key: string, n: number) => {
      const s = row(p);
      if (s.bpxpKeys.includes(key)) return false;
      s.bpxpKeys.push(key);
      s.bpxp += n;
      return true;
    }),
    markClaimed: jest.fn(
      async (_u: string, p: string, track: string, tier: number) => {
        const list =
          track === 'premium' ? row(p).claimedPremium : row(p).claimedFree;
        if (list.includes(tier)) return false;
        list.push(tier);
        return true;
      },
    ),
    applyPurchase: jest.fn(
      async (
        _u: string,
        p: string,
        purchase: State['purchases'][0],
        maxTiersBought: number,
        _session: unknown = null,
        expectPurchases: number | null = null,
      ) => {
        const s = row(p);
        if (s.purchases.some((x) => x.key === purchase.key)) return false;
        if (expectPurchases != null && s.purchases.length !== expectPurchases)
          return false;
        if (purchase.kind !== 'catch_up' && s.premium) return false;
        if (
          purchase.kind !== 'premium' &&
          s.tiersBought > maxTiersBought - purchase.tiers
        )
          return false;
        s.purchases.push(purchase);
        if (purchase.payTo != null) s.payoutPending = true;
        if (purchase.kind !== 'catch_up') s.premium = true;
        if (purchase.kind !== 'premium') s.tiersBought += purchase.tiers;
        return true;
      },
    ),
    findPurchase: jest.fn(async (_u: string, p: string, key: string) =>
      row(p).purchases.some((x) => x.key === key) ? row(p) : null,
    ),
    findPayoutPending: jest.fn(async () =>
      [...states.values()]
        .filter((s) => s.payoutPending)
        .map((s) => ({ ...s, userId: USER })),
    ),
    clearPayoutPending: jest.fn(
      async (_u: string, p: string, count: number) => {
        const s = row(p);
        if (!s.payoutPending || s.purchases.length !== count) return false;
        s.payoutPending = false;
        return true;
      },
    ),
    findGraceUnsettled: jest.fn(async (ids: readonly string[]) =>
      [...states.values()]
        .filter((s) => ids.includes(s.passId) && !s.graceSettledAt)
        .map((s) => ({ ...s, userId: USER })),
    ),
    markGraceSettled: jest.fn(async (_u: string, p: string, at: Date) => {
      const s = row(p);
      if (s.graceSettledAt) return false;
      s.graceSettledAt = at;
      return true;
    }),
    findForExport: jest.fn(),
    deleteByUserId: jest.fn(),
  };
  const config = {
    get: jest.fn(async (key: string) =>
      key === 'battle_passes'
        ? (opts.passes ?? BATTLE_PASSES_DEFAULTS)
        : key === 'season_calendar'
          ? (opts.seasons ?? SEASON_CALENDAR_DEFAULTS)
          : MISSION_BOARDS_DEFAULTS,
    ),
  };
  const clock = { now: jest.fn(() => opts.at ?? IN_BP1) };
  const wallet = {
    grant: jest.fn(async (p: { amount: number }) => ({ granted: p.amount })),
    getBalances: jest.fn(async () => ({ data: { totalRg: opts.rg ?? 0 } })),
  };
  const grants = {
    grant: jest.fn(async () => ({
      created: true,
      item: { status: 'granted' },
    })),
  };
  const analytics = { emit: jest.fn() };
  const providers = {
    findActiveByUserId: jest.fn(async () => [
      { authType: opts.guest ? AuthType.GUEST : AuthType.GOOGLE },
    ]),
  };
  const purchase = {
    spend: jest.fn(async (_req: unknown, apply: (s: null) => Promise<void>) => {
      await apply(null);
      return { orderId: 'o1', created: true };
    }),
  };
  const service = new BattlePassService(
    config as never,
    clock as never,
    repo as never,
    wallet as never,
    grants as never,
    analytics as never,
    providers as never,
    purchase as never,
  );
  return {
    service,
    states,
    row,
    repo,
    wallet,
    grants,
    analytics,
    purchase,
    clock,
  };
}

/** EV-009 `bp_event` calls only (a car reward also sends EV-017 `car_acquired`). */
function bpCalls(a: {
  emit: jest.Mock;
}): [{ name: string; params: { action: string; tier: number } }][] {
  return a.emit.mock.calls.filter(
    ([e]: [{ name: string }]) => e.name === 'bp_event',
  ) as [{ name: string; params: { action: string; tier: number } }][];
}

describe('BattlePassService', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('view: the active pass with tiers, prices, YOU pill and claimables', async () => {
    const { service, row } = setup({ rg: 1500 });
    Object.assign(row('BP1'), { bpxp: 2100 }); // tier 12 + 60 (170 BPXP a tier)
    const v = await service.getView(USER);
    expect(v.active?.id).toBe('BP1');
    expect(v.grace).toBeNull();
    expect(v.next?.id).toBe('BP2');
    // Next pass rewards for its preview (Onboarding Rule 11, Battle Pass Rule 25).
    expect(v.next?.tiers).toHaveLength(30);
    expect(v.next?.tiers[0]).toMatchObject({
      tier: 1,
      free: null,
      premium: { code: 'CAR-032' },
    });
    expect(v.next?.tiers[2].free).toMatchObject({
      code: 'CAR-033',
      placeholder: false,
    });
    expect(v.rg).toBe(1500);
    expect(v.account_linked).toBe(true);
    const me = v.active!.me;
    expect([me.tier, me.into]).toEqual([12, 60]);
    expect(me.chapters_done).toBe(2);
    expect(v.active!.chapters.map((c) => c.done)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(
      v.active!.tiers.filter((t) => t.chapter_end).map((t) => t.tier),
    ).toEqual([6, 12, 18, 24, 30]);
    expect(me.claimable_premium).toEqual([]);
    expect(me.premium_reached_locked).toBe(12);
    expect(v.active!.prices.catch_up.at(-1)).toEqual({
      id: 'rest',
      tiers: 18,
      rg: 900,
    });
    expect(v.active!.prices.catch_up.map((o) => o.id)).toEqual([
      '1',
      '5',
      'rest',
    ]); // no 10-tier pack (BF30)
    expect(v.active!.bpxp_frozen).toBe(false);
  });

  it('BP #26 Lobby red dot: `unclaimed` counts reached, unclaimed rewards (live + grace), 0 after Claim all', async () => {
    const { service, row } = setup();
    Object.assign(row('BP1'), { bpxp: 2100 });
    const v = await service.getView(USER);
    const free = v.active!.me.claimable_free.length;
    expect(free).toBeGreaterThan(0);
    expect(v.unclaimed).toBe(free); // no Premium: the premium track is not counted
    await service.claimAll(USER, 'BP1');
    expect((await service.getView(USER)).unclaimed).toBe(0);

    // Premium bought (dev row): the reached premium rewards count too
    Object.assign(row('BP1'), { premium: true, bpxp: 2550 }); // tier 15
    const p = await service.getView(USER);
    expect(p.unclaimed).toBe(
      p.active!.me.claimable_free.length +
        p.active!.me.claimable_premium.length,
    );
    expect(p.active!.me.claimable_premium.length).toBe(15);

    // Grace week: the ended pass's unclaimed rewards still light the dot
    const g = setup({ at: BP1_GRACE });
    Object.assign(g.row('BP1'), { bpxp: 510 }); // tier 3: free CAR-031
    const gv = await g.service.getView(USER);
    expect(gv.grace?.id).toBe('BP1');
    expect(gv.unclaimed).toBe(gv.grace!.me.claimable_free.length);
    expect(gv.unclaimed).toBeGreaterThan(0);
  });

  it('BP #26 grace end: unclaimed rewards granted automatically, once, nothing lost', async () => {
    const AFTER_GRACE = new Date('2027-03-08T09:00:00Z');
    const { service, row, grants, repo } = setup({ at: AFTER_GRACE });
    Object.assign(row('BP1'), {
      bpxp: 4420, // tier 26
      premium: true,
      claimedFree: [26],
      claimedPremium: [1, 2],
    });
    const bp1 = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'BP1')!;
    const freeDue = bp1.tiers.filter((t) => t.tier <= 26 && t.free).length - 1;
    const premiumDue = 26 - 2;

    // Still in grace: nothing settles
    expect(await service.autoGrantEnded(200, BP1_GRACE)).toBe(0);
    expect(grants.grant).not.toHaveBeenCalled();

    expect(await service.autoGrantEnded()).toBe(freeDue + premiumDue);
    expect(grants.grant).toHaveBeenCalledTimes(freeDue + premiumDue);
    expect(grants.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: RewardGrantKind.BATTLE_PASS,
        grantKey: bpClaimKey(USER, 'BP1', 'premium', 26),
        rc: null,
      }),
    );
    expect(grants.grant).not.toHaveBeenCalledWith(
      expect.objectContaining({
        grantKey: bpClaimKey(USER, 'BP1', 'free', 26),
      }),
    );
    expect(row('BP1').claimedPremium).toHaveLength(26);
    expect(row('BP1').graceSettledAt).toEqual(AFTER_GRACE);

    // Settled rows are not read again
    grants.grant.mockClear();
    expect(await service.autoGrantEnded()).toBe(0);
    expect(grants.grant).not.toHaveBeenCalled();
    expect(repo.markGraceSettled).toHaveBeenCalledTimes(1);
  });

  it('Maulik §71.4: a car reward sends EV-017 car_acquired (bp) once, from a claim or the grace-end auto-grant; no Inbox', async () => {
    const AFTER_GRACE = new Date('2027-03-08T09:00:00Z');
    const { service, row, grants, analytics } = setup({ at: AFTER_GRACE });
    Object.assign(row('BP1'), { bpxp: 510, premium: true });
    const cars = () =>
      analytics.emit.mock.calls
        .map(([e]: [{ name: string; params: Record<string, unknown> }]) => e)
        .filter((e) => e.name === 'car_acquired');

    // tiers 1–3 reached: premium T1 CAR-030 and free T3 CAR-031 are cars
    expect(await service.autoGrantEnded()).toBe(4);
    expect(cars()).toHaveLength(2);
    for (const e of cars()) {
      expect(e.params).toEqual(
        expect.objectContaining({ source: 'bp', rc_price: 0, rg_price: 0 }),
      );
      expect(e.params.car_model).toEqual(expect.any(String));
    }
    expect(analytics.emit.mock.calls.map(([e]) => e.name)).toEqual([
      'car_acquired',
      'car_acquired',
      'bp_event', // BF29: EV-009 auto_claim
    ]); // no other event (and the service has no Inbox path)

    // a grant that already existed (retry): no second EV-017
    analytics.emit.mockClear();
    const live = setup({ rg: 0 });
    Object.assign(live.row('BP1'), { bpxp: 170, premium: true });
    live.grants.grant.mockResolvedValueOnce({
      created: false,
      item: { status: 'granted' },
    });
    await live.service.claimAll(USER, 'BP1');
    expect(live.grants.grant).toHaveBeenCalled();
    expect(
      live.analytics.emit.mock.calls.filter(
        ([e]: [{ name: string }]) => e.name === 'car_acquired',
      ),
    ).toHaveLength(0);
    expect(grants.grant).toHaveBeenCalledTimes(4);
  });

  it('BF29 EV-009: the grace-end auto-grant sends bp_event action auto_claim once per Captain and pass, only when it granted something', async () => {
    const AFTER_GRACE = new Date('2027-03-08T09:00:00Z');
    const { service, row, analytics } = setup({ at: AFTER_GRACE });
    Object.assign(row('BP1'), { bpxp: 850 }); // tier 5
    expect(await service.autoGrantEnded()).toBeGreaterThan(0);
    expect(bpCalls(analytics)).toEqual([
      [
        expect.objectContaining({
          name: 'bp_event',
          userId: USER,
          params: {
            action: 'auto_claim',
            pass_id: 'BP1',
            tier: 5,
            rg_spent: 0,
            pack: '',
          },
        }),
      ],
    ]);
    // settled: the next tick sends nothing
    analytics.emit.mockClear();
    expect(await service.autoGrantEnded()).toBe(0);
    expect(bpCalls(analytics)).toEqual([]);

    // everything already claimed: settled with no event
    const all = setup({ at: AFTER_GRACE });
    Object.assign(all.row('BP1'), { bpxp: 510, claimedFree: [3] });
    expect(await all.service.autoGrantEnded()).toBe(0);
    expect(bpCalls(all.analytics)).toEqual([]);
    expect(all.row('BP1').graceSettledAt).toEqual(AFTER_GRACE);
  });

  it('BP #26 grace end: no Premium → free track only; a failed grant leaves the row for the next tick', async () => {
    const AFTER_GRACE = new Date('2027-03-08T09:00:00Z');
    const { service, row, grants } = setup({ at: AFTER_GRACE });
    Object.assign(row('BP1'), { bpxp: 850 }); // tier 5
    const bp1 = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'BP1')!;
    const freeDue = bp1.tiers.filter((t) => t.tier <= 5 && t.free).length;
    grants.grant.mockRejectedValueOnce(new Error('inventory down'));
    expect(await service.autoGrantEnded()).toBe(0);
    expect(row('BP1').graceSettledAt).toBeUndefined();
    expect(await service.autoGrantEnded()).toBe(freeDue);
    expect(row('BP1').claimedPremium).toEqual([]);
    expect(row('BP1').graceSettledAt).toEqual(AFTER_GRACE);
  });

  it('BP #26 grace end runs on the server clock, never BATTLE_PASS_DEV_NOW', async () => {
    process.env.BATTLE_PASS_DEV_NOW = '2027-03-08T09:00:00Z';
    const { service, row, grants } = setup({ at: IN_BP1 });
    Object.assign(row('BP1'), { bpxp: 500 });
    expect(service.now().toISOString()).toBe('2027-03-08T09:00:00.000Z');
    expect(await service.autoGrantEnded()).toBe(0);
    expect(grants.grant).not.toHaveBeenCalled();
  });

  it('claim free: into the M15 inventory with source battle_pass, once per tier', async () => {
    const { service, row, grants } = setup();
    Object.assign(row('BP1'), { bpxp: 2720 }); // tier 16: RNC-001 (BF30)
    const res = await service.claim(USER, 'BP1', 'free', 16);
    expect(res.item.code).toBe('RNC-001');
    expect(grants.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: RewardGrantKind.BATTLE_PASS,
        grantKey: bpClaimKey(USER, 'BP1', 'free', 16),
        rc: null,
        item: { itemCode: 'RNC-001', consumable: true },
      }),
    );
    expect(row('BP1').claimedFree).toEqual([16]);
  });

  it('claim refuses a tier not reached, a blank free tier and Premium without Premium', async () => {
    const { service, row } = setup();
    Object.assign(row('BP1'), { bpxp: 500 });
    await expect(service.claim(USER, 'BP1', 'free', 6)).rejects.toMatchObject({
      response: { code: 'tier_not_reached' },
    });
    const blank = BATTLE_PASSES_DEFAULTS.passes[1].tiers.find(
      (t) => !t.free,
    )!.tier;
    Object.assign(row('BP1'), { bpxp: 5000 });
    await expect(
      service.claim(USER, 'BP1', 'free', blank),
    ).rejects.toMatchObject({
      response: { code: 'no_reward' },
    });
    await expect(
      service.claim(USER, 'BP1', 'premium', 1),
    ).rejects.toMatchObject({
      response: { code: 'premium_locked' },
    });
  });

  it('pass season comes from season_calendar by pass month; name null when unset (Ashish 12, Kanak 2026-11-18)', async () => {
    const plain = setup({ at: IN_S1 });
    const s1 = await plain.service.getView('u1');
    expect(s1.active?.season).toEqual({ id: 1, name: null });

    const named: SeasonCalendarConfig = {
      seasons: [
        {
          id: 1,
          start: '2027-01',
          months: 1,
          passes: 1,
          name: { en: 'Season 1', ar: null },
        },
        {
          id: 2,
          start: '2027-02',
          months: 2,
          passes: 2,
          name: { en: 'Ramadan season', ar: null },
        },
      ],
    };
    const bp1 = await setup({ at: IN_BP1, seasons: named }).service.getView(
      'u1',
    );
    expect(bp1.active?.season).toEqual({ id: 2, name: 'Ramadan season' });
    const s1n = await setup({ at: IN_S1, seasons: named }).service.getView(
      'u1',
    );
    expect(s1n.active?.season).toEqual({ id: 1, name: 'Season 1' });
  });

  it('BF30 S1 Sandstorm Trial on final ids (S1 Test Pass Tiers): own names, BP1 art until its own lands (Maulik §91.3); a claim grants the final id', async () => {
    delete process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS; // mapped: live without the dev opt-in
    const { service, row, grants } = setup({ at: IN_S1 });
    Object.assign(row('S1'), { bpxp: 2720, premium: true }); // tier 16
    const v = await service.getView(USER);
    expect(v.active).toMatchObject({
      id: 'S1',
      name: 'Sandstorm Trial',
      theme: 'sandstorm_trial',
    });
    const items = v.active!.tiers.flatMap((t) =>
      t.free ? [t.free, t.premium] : [t.premium],
    );
    expect(items).toHaveLength(50);
    // 49 recolours on interim art (catalog artTemp); RNC-001 on its own
    expect(items.filter((i) => i.art_pending)).toHaveLength(49);
    expect(items.find((i) => i.code === 'RNC-001')).toMatchObject({
      art_pending: false,
      stand_in: null,
    });
    expect(v.active!.tiers[0].premium).toMatchObject({
      code: 'CAR-034',
      name: 'Royal Circuit Hawk · Sandstorm',
      type: 'car_skin',
      rarity: 'legendary',
      placeholder: false,
      art_pending: true,
      stand_in: 'CAR-030',
    });
    expect(v.active!.tiers[5].premium).toMatchObject({
      code: 'TTL-051',
      name: '"Sandstorm Challenger" Title',
      type: 'player_title',
      rarity: 'epic',
      stand_in: 'TTL-012',
    });
    for (const it of items) expect(it.placeholder).toBe(false);
    grants.grant.mockResolvedValueOnce({
      created: true,
      item: { status: 'granted' },
    });
    const res = await service.claim(USER, 'S1', 'free', 3);
    expect(res).toMatchObject({
      pass_id: 'S1',
      tier: 3,
      created: true,
      item: { code: 'CAR-035', art_pending: true, stand_in: 'CAR-031' },
    });
    expect(grants.grant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        grantKey: bpClaimKey(USER, 'S1', 'free', 3),
        item: { itemCode: 'CAR-035', consumable: false },
        meta: { passId: 'S1', track: 'free', tier: 3 },
      }),
    );
  });

  it('BF30 S1 on placeholder ids (dev playtests before bf30S1FinalIds): own item names on stand-in art; a claim grants the S1 code (pending catalog never blocks it)', async () => {
    process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS = 'true'; // S1 unmapped: dev opt-in (BF30 guard)
    const { service, row, grants } = setup({
      at: IN_S1,
      passes: withS1Placeholders(BATTLE_PASSES_DEFAULTS),
    });
    Object.assign(row('S1'), { bpxp: 2720, premium: true }); // tier 16
    const v = await service.getView(USER);
    expect(v.active?.id).toBe('S1');
    // Maulik §82.2: the client themes the pass from this key
    expect(v.active).toMatchObject({
      name: 'Sandstorm Trial',
      theme: 'sandstorm_trial',
    });
    expect(v.active!.tiers).toHaveLength(30);
    const items = v.active!.tiers.flatMap((t) =>
      t.free ? [t.free, t.premium] : [t.premium],
    );
    // 20 free + 30 premium; every slot but RNC-001 is an S1 placeholder
    expect(items).toHaveLength(50);
    expect(items.filter((i) => i.art_pending)).toHaveLength(49);
    expect(v.active!.tiers[0].premium).toMatchObject({
      code: 'S1-01P',
      name: 'Royal Circuit Hawk · Sandstorm',
      type: 'car_skin',
      rarity: 'legendary',
      placeholder: false,
      art_pending: true,
      stand_in: 'CAR-030',
    });
    expect(v.active!.tiers[5].premium).toMatchObject({
      code: 'S1-06P',
      name: '"Sandstorm Challenger" Title',
      type: 'player_title',
      rarity: 'epic',
    });
    for (const it of items) {
      expect(it.placeholder).toBe(false);
      expect([TEST_REWARD_NAME, TEST_TITLE_NAME]).not.toContain(it.name);
    }
    expect(v.active!.chapters.map((c) => c.name)).toEqual([
      'The Challenger',
      'The Royal Circuit',
      "The Sultan's Test",
      'Blood Of The Dunes',
      'The Crown',
    ]);

    // RNC-001 on free T16 is a real catalog item
    const rnc = await service.claim(USER, 'S1', 'free', 16);
    expect(rnc.item).toMatchObject({ code: 'RNC-001', art_pending: false });
    expect(grants.grant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        item: { itemCode: 'RNC-001', consumable: true },
        rc: null,
      }),
    );
    // a placeholder slot grants under its S1 code; the meta keeps the slot for the swap to the real id
    grants.grant.mockResolvedValueOnce({
      created: true,
      item: { status: 'pending_catalog' },
    });
    const res = await service.claim(USER, 'S1', 'free', 3);
    expect(res).toMatchObject({
      pass_id: 'S1',
      tier: 3,
      status: 'pending_catalog',
      created: true,
      item: { code: 'S1-03F', art_pending: true, stand_in: 'CAR-031' },
    });
    expect(grants.grant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: RewardGrantKind.BATTLE_PASS,
        grantKey: bpClaimKey(USER, 'S1', 'free', 3),
        rc: null,
        item: { itemCode: 'S1-03F', consumable: false },
        meta: { passId: 'S1', track: 'free', tier: 3 },
      }),
    );
    expect(row('S1').claimedFree).toEqual([16, 3]);
  });

  it('a test_rewards pass: [TEST REWARD] placeholders; a claim marks the tier but grants no item (Maulik 2026-11-18)', async () => {
    const passes = structuredClone(BATTLE_PASSES_DEFAULTS);
    const s1 = passes.passes.find((p) => p.id === 'S1')!;
    s1.test_rewards = true;
    const { service, row, grants } = setup({ at: IN_S1, passes });
    Object.assign(row('S1'), { bpxp: 2720, premium: true });
    const v = await service.getView(USER);
    const items = v.active!.tiers.flatMap((t) =>
      t.free ? [t.free, t.premium] : [t.premium],
    );
    expect(items).toHaveLength(50);
    for (const it of items) {
      expect(it.placeholder).toBe(true);
      expect(it.name).toBe(
        it.type === 'player_title' ? TEST_TITLE_NAME : TEST_REWARD_NAME,
      );
    }
    const res = await service.claim(USER, 'S1', 'free', 16);
    expect(res).toMatchObject({
      pass_id: 'S1',
      tier: 16,
      status: 'test_reward',
      created: true,
      item: { code: 'RNC-001', placeholder: true },
    });
    expect(row('S1').claimedFree).toEqual([16]);
    const again = await service.claim(USER, 'S1', 'free', 16);
    expect(again.created).toBe(false);
    const all = await service.claimAll(USER, 'S1');
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((c) => c.status === 'test_reward')).toBe(true);
    expect(grants.grant).not.toHaveBeenCalled();
  });

  it('BF30 guard (Maulik §81.2): S1 with unmapped placeholders is not live and not sold; mapped, it opens', async () => {
    delete process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS;
    const errors = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const ph = withS1Placeholders(BATTLE_PASSES_DEFAULTS);
    const { service, row, purchase, wallet, grants } = setup({
      at: IN_S1,
      rg: 5000,
      passes: ph,
    });
    Object.assign(row('S1'), { bpxp: 2720 }); // tier 16
    const v = await service.getView(USER);
    expect(v.active).toBeNull();
    expect(v.next?.id).toBe('BP1');
    await service.getView(USER);
    expect(errors).toHaveBeenCalledTimes(1); // logged once per pass
    expect(String(errors.mock.calls[0][0])).toContain(
      'BP_PASS_UNMAPPED pass=S1',
    );
    const unmapped = { response: { code: 'pass_unmapped' } };
    await expect(
      service.buyPremium(USER, 'S1', 'key-s1-0001'),
    ).rejects.toMatchObject(unmapped);
    await expect(
      service.buyPremiumPlus(USER, 'S1', 'key-s1-0002'),
    ).rejects.toMatchObject(unmapped);
    await expect(
      service.buyCatchUp(USER, 'S1', '1', 'key-s1-0003'),
    ).rejects.toMatchObject(unmapped);
    await expect(service.claim(USER, 'S1', 'free', 16)).rejects.toMatchObject(
      unmapped,
    );
    expect(purchase.spend).not.toHaveBeenCalled();
    expect(grants.grant).not.toHaveBeenCalled();
    // no BPXP into a pass that is not live
    await expect(
      service.grantForMissionClaim(USER, BP1_MISSION()),
    ).resolves.toBeNull();
    expect(wallet.grant).not.toHaveBeenCalled();

    // December: S1 still previews as next, art pending
    const dec = await setup({
      at: new Date('2026-12-10T09:00:00Z'),
      passes: ph,
    }).service.getView(USER);
    expect(dec.next?.id).toBe('S1');
    expect(dec.next?.tiers[0].premium).toMatchObject({
      code: 'S1-01P',
      art_pending: true,
    });

    // production ignores the dev opt-in
    process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS = 'true';
    process.env.NODE_ENV = 'production';
    expect(
      (await setup({ at: IN_S1, passes: ph }).service.getView(USER)).active,
    ).toBeNull();
    process.env.NODE_ENV = 'test';
    delete process.env.BATTLE_PASS_ALLOW_PLACEHOLDERS;

    // every S1-<tier>F/P mapped to its final id (the seed, bf30S1FinalIds) → live and on sale
    const passes = structuredClone(BATTLE_PASSES_DEFAULTS);
    const s1 = passes.passes.find((p) => p.id === 'S1')!;
    const mapped = setup({ at: IN_S1, rg: 5000, passes });
    expect((await mapped.service.getView(USER)).active?.id).toBe('S1');
    await mapped.service.buyPremium(USER, 'S1', 'key-s1-0004');
    expect(mapped.purchase.spend).toHaveBeenCalledTimes(1);

    // one slot left unmapped is enough to hold the pass
    s1.tiers[2].free = 'S1-03F';
    const one = setup({ at: IN_S1, rg: 5000, passes });
    expect((await one.service.getView(USER)).active).toBeNull();
    errors.mockRestore();
  });

  it('a real pass keeps item names and grants (no placeholders)', async () => {
    const { service } = setup();
    const v = await service.getView(USER);
    expect(v.active!.tiers[0].premium).toMatchObject({
      code: 'CAR-030',
      placeholder: false,
    });
    expect(v.active!.tiers[0].premium.name).not.toBe(TEST_REWARD_NAME);
  });

  it('claim on a closed or unknown pass', async () => {
    const { service } = setup();
    await expect(service.claim(USER, 'S1', 'free', 1)).rejects.toMatchObject({
      response: { code: 'pass_closed' },
    });
    await expect(service.claim(USER, 'NOPE', 'free', 1)).rejects.toMatchObject({
      response: { code: 'pass_not_found' },
    });
  });

  it('claim all: every reached tier on both tracks', async () => {
    const { service, row } = setup();
    Object.assign(row('BP1'), { bpxp: 510, premium: true });
    const out = await service.claimAll(USER, 'BP1');
    expect(out.filter((c) => c.track === 'premium').map((c) => c.tier)).toEqual(
      [1, 2, 3],
    );
    expect(row('BP1').claimedPremium).toEqual([1, 2, 3]);
  });

  it('Premium: 1,200 RG through the purchase port; guests and short RG are refused', async () => {
    const guest = setup({ rg: 5000, guest: true });
    await expect(
      guest.service.buyPremium(USER, 'BP1', 'key-00000001'),
    ).rejects.toMatchObject({
      response: { code: 'guest_must_link' },
    });
    const poor = setup({ rg: 1199 });
    await expect(
      poor.service.buyPremium(USER, 'BP1', 'key-00000001'),
    ).rejects.toMatchObject({
      response: { code: 'insufficient_rg' },
    });

    const { service, purchase, row, analytics } = setup({ rg: 1200 });
    await service.buyPremium(USER, 'BP1', 'key-00000001');
    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'premium',
        rg: 1200,
        sku: 'bp:BP1:premium',
      }),
      expect.any(Function),
    );
    expect(row('BP1').premium).toBe(true);
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({
          action: 'premium_buy',
          rg_spent: 1200,
        }),
      }),
    );
    // A retry with the same key is the same purchase.
    await service.buyPremium(USER, 'BP1', 'key-00000001');
    expect(purchase.spend).toHaveBeenCalledTimes(1);
  });

  it('Premium Plus: 1,250 RG = Premium + 5 tiers in one spend (Rules #5a; BF30)', async () => {
    const { service, purchase, row, analytics, grants } = setup({ rg: 1250 });
    Object.assign(row('BP1'), { bpxp: 2100 }); // tier 12
    const before = await service.getView(USER);
    expect(before.active?.prices.premium_plus).toEqual({
      rg: 1250,
      tiers: 5,
      separate_rg: 1475,
      save_rg: 225,
    });
    const view = await service.buyPremiumPlus(USER, 'BP1', 'key-00000101');
    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'premium_plus',
        tiers: 5,
        rg: 1250,
        sku: 'bp:BP1:premium_plus',
      }),
      expect.any(Function),
    );
    expect(row('BP1')).toMatchObject({ premium: true, tiersBought: 5 });
    expect(view.active?.me).toMatchObject({ premium: true, tier: 17 });
    // paid with the purchase (Maulik hand-off §31): premium 1–17 and the free rewards of the added tiers 13–17
    const def = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'BP1')!;
    const freeTiers = def.tiers
      .filter((t) => t.tier > 12 && t.tier <= 17 && t.free)
      .map((t) => t.tier);
    expect(row('BP1').payoutPending).toBe(false);
    expect(row('BP1').claimedPremium).toEqual(
      Array.from({ length: 17 }, (_, i) => i + 1),
    );
    expect(row('BP1').claimedFree).toEqual(freeTiers);
    expect(grants.grant).toHaveBeenCalledTimes(17 + freeTiers.length);
    expect(grants.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        grantKey: bpClaimKey(USER, 'BP1', 'premium', 17),
        rc: null,
      }),
    );
    expect(view.active?.me.claimable_premium).toEqual([]);
    // free tiers 1–12 were reached in play: still the normal claim
    expect(view.active?.me.claimable_free).toEqual(
      def.tiers.filter((t) => t.tier <= 12 && t.free).map((t) => t.tier),
    );
    // Premium owned: the card is gone (catch-up tiers instead, #5b)
    expect(view.active?.prices.premium_plus).toBeNull();
    expect(bpCalls(analytics).at(-1)?.[0]).toEqual(
      expect.objectContaining({
        name: 'bp_event',
        params: expect.objectContaining({
          action: 'premium_buy',
          tier: 17,
          rg_spent: 1250,
          pack: 'plus5_1250',
        }),
      }),
    );
    // a retry with the same key is the same purchase: no second charge, no second payout
    await service.buyPremiumPlus(USER, 'BP1', 'key-00000101');
    expect(purchase.spend).toHaveBeenCalledTimes(1);
    expect(grants.grant).toHaveBeenCalledTimes(17 + freeTiers.length);
    // never RC: no wallet credit from the purchase or its rewards
    expect(
      (grants.grant.mock.calls as unknown as [{ rc: unknown }][]).every(
        ([g]) => g.rc === null,
      ),
    ).toBe(true);
    // a new key with Premium owned is refused
    await expect(
      service.buyPremiumPlus(USER, 'BP1', 'key-00000102'),
    ).rejects.toMatchObject({ response: { code: 'premium_owned' } });
  });

  it('Premium pays every premium reward already reached at once (BP #5; Maulik §31); later tiers keep the claim', async () => {
    const { service, row, grants } = setup({ rg: 1200 });
    Object.assign(row('BP1'), { bpxp: 2890 }); // tier 17
    const view = await service.buyPremium(USER, 'BP1', 'key-00000201');
    expect(row('BP1').claimedPremium).toEqual(
      Array.from({ length: 17 }, (_, i) => i + 1),
    );
    expect(row('BP1').claimedFree).toEqual([]);
    expect(grants.grant).toHaveBeenCalledTimes(17);
    expect(row('BP1').payoutPending).toBe(false);
    expect(view.active?.me.claimable_premium).toEqual([]);
    // tier 18 reached later in play: claimable, not paid by the purchase
    row('BP1').bpxp = 3060;
    const later = await service.getView(USER);
    expect(later.active?.me.claimable_premium).toEqual([18]);
    expect(grants.grant).toHaveBeenCalledTimes(17);
  });

  it('payout failure after the purchase: owed, then the retry / next read / sweep pays each reward once (Maulik §31)', async () => {
    const def = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'BP1')!;
    const owed =
      22 +
      def.tiers.filter((t) => t.tier > 17 && t.tier <= 22 && t.free).length;

    // the grant service is down between the commit and the grants
    const a = setup({ rg: 1250 });
    Object.assign(a.row('BP1'), { bpxp: 2890 }); // tier 17
    a.grants.grant.mockRejectedValue(new Error('reward-grant down'));
    const v = await a.service.buyPremiumPlus(USER, 'BP1', 'key-00000202');
    expect(v.active?.me).toMatchObject({ premium: true, tier: 22 });
    expect(a.row('BP1')).toMatchObject({
      payoutPending: true,
      claimedPremium: [],
    });
    // back up: the next state read pays each owed reward once
    a.grants.grant.mockReset();
    a.grants.grant.mockResolvedValue({
      created: true,
      item: { status: 'granted' },
    } as never);
    await a.service.getView(USER);
    expect(a.grants.grant).toHaveBeenCalledTimes(owed);
    expect(a.row('BP1').payoutPending).toBe(false);
    expect(a.row('BP1').claimedPremium).toHaveLength(22);
    await a.service.getView(USER);
    // a retry with the same key charges nothing and pays nothing twice
    await a.service.buyPremiumPlus(USER, 'BP1', 'key-00000202');
    expect(a.purchase.spend).toHaveBeenCalledTimes(1);
    expect(a.grants.grant).toHaveBeenCalledTimes(owed);
    expect(
      (a.grants.grant.mock.calls as unknown as [{ rc: unknown }][]).every(
        ([g]) => g.rc === null,
      ),
    ).toBe(true);

    // the sweep finishes it without a read
    const b = setup({ rg: 1250 });
    Object.assign(b.row('BP1'), { bpxp: 2890 });
    b.grants.grant.mockRejectedValue(new Error('reward-grant down'));
    await b.service.buyPremiumPlus(USER, 'BP1', 'key-00000203');
    b.grants.grant.mockReset();
    b.grants.grant.mockResolvedValue({
      created: true,
      item: { status: 'granted' },
    } as never);
    expect(await b.service.sweepPayouts()).toBe(owed);
    expect(b.row('BP1').payoutPending).toBe(false);
    expect(await b.service.sweepPayouts()).toBe(0);
    expect(b.grants.grant).toHaveBeenCalledTimes(owed);

    // and the retry alone finishes it too
    const c = setup({ rg: 1250 });
    Object.assign(c.row('BP1'), { bpxp: 2890 });
    c.grants.grant.mockRejectedValue(new Error('reward-grant down'));
    await c.service.buyPremiumPlus(USER, 'BP1', 'key-00000204');
    c.grants.grant.mockReset();
    c.grants.grant.mockResolvedValue({
      created: true,
      item: { status: 'granted' },
    } as never);
    await c.service.buyPremiumPlus(USER, 'BP1', 'key-00000204');
    expect(c.purchase.spend).toHaveBeenCalledTimes(1);
    expect(c.grants.grant).toHaveBeenCalledTimes(owed);
    expect(c.row('BP1').payoutPending).toBe(false);
  });

  it('Premium Plus refused: past tier 25, a guest, under 1,250 RG; tier 25 lands on 30 (complete)', async () => {
    const late = setup({ rg: 5000 });
    Object.assign(late.row('BP1'), { bpxp: 4420 }); // tier 26
    const at25 = setup({ rg: 5000 });
    Object.assign(at25.row('BP1'), { bpxp: 4250 }); // tier 25: still offered
    expect(
      (await at25.service.getView(USER)).active?.prices.premium_plus?.rg,
    ).toBe(1250);
    expect(
      (await late.service.getView(USER)).active?.prices.premium_plus,
    ).toBeNull();
    await expect(
      late.service.buyPremiumPlus(USER, 'BP1', 'key-00000103'),
    ).rejects.toMatchObject({ response: { code: 'premium_plus_unavailable' } });
    expect(late.purchase.spend).not.toHaveBeenCalled();
    const t27 = setup({ rg: 5000 });
    Object.assign(t27.row('BP1'), { bpxp: 4624 }); // tier 27 (PRG-08f), 34 into it
    expect(
      (await t27.service.getView(USER)).active?.prices.premium_plus,
    ).toBeNull();
    await expect(
      t27.service.buyPremiumPlus(USER, 'BP1', 'key-00000104'),
    ).rejects.toMatchObject({ response: { code: 'premium_plus_unavailable' } });
    expect(t27.purchase.spend).not.toHaveBeenCalled();

    const guest = setup({ rg: 5000, guest: true });
    await expect(
      guest.service.buyPremiumPlus(USER, 'BP1', 'key-00000104'),
    ).rejects.toMatchObject({ response: { code: 'guest_must_link' } });
    const poor = setup({ rg: 1249 });
    await expect(
      poor.service.buyPremiumPlus(USER, 'BP1', 'key-00000105'),
    ).rejects.toMatchObject({ response: { code: 'insufficient_rg' } });

    const t25 = setup({ rg: 1250 });
    Object.assign(t25.row('BP1'), { bpxp: 3400, tiersBought: 5 }); // 20 + 5
    await t25.service.buyPremiumPlus(USER, 'BP1', 'key-00000106');
    expect(t25.row('BP1').tiersBought).toBe(10);
    const actions = bpCalls(t25.analytics).map(
      ([e]: [{ params: { action: string; tier: number } }]) => [
        e.params.action,
        e.params.tier,
      ],
    );
    expect(actions).toEqual([
      ['premium_buy', 30],
      ['complete', 30],
    ]);
  });

  it('Premium Plus in grace week at the same price (Rules #12)', async () => {
    const { service, purchase, analytics } = setup({ at: BP1_GRACE, rg: 1250 });
    const view = await service.getView(USER);
    expect(view.grace?.prices.premium_plus?.rg).toBe(1250);
    await service.buyPremiumPlus(USER, 'BP1', 'key-00000107');
    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'premium_plus', rg: 1250 }),
      expect.any(Function),
    );
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({
          action: 'grace_buy',
          pack: 'plus5_1250',
        }),
      }),
    );
  });

  it('catch-up: price from config at the current tier; never from the client', async () => {
    const { service, purchase, row, analytics } = setup({ rg: 5000 });
    Object.assign(row('BP1'), { bpxp: 2040 }); // tier 12
    await service.buyCatchUp(USER, 'BP1', 'rest', 'key-00000002');
    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'catch_up', tiers: 18, rg: 900 }),
      expect.any(Function),
    );
    expect(row('BP1').tiersBought).toBe(18);
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({
          action: 'catchup_buy',
          pack: 'rest_900',
        }),
      }),
    );
  });

  it('Rules #8 catch-up cap (Ashish §60, Maulik §90.3): priced down to what is left of 1,500; at the cap catch-up is closed (409 catch_up_capped, nothing charged)', async () => {
    const { service, purchase, row, analytics, wallet } = setup({ rg: 5000 });
    // 24 one-tier packs bought (1,440 RG): 60 left of the 1,500 cap
    const s = row('BP1');
    s.purchases.push(
      ...Array.from({ length: 24 }, (_, i) => ({
        kind: 'catch_up' as const,
        tiers: 1,
        rg: 60,
        via: 'm17' as const,
        key: `old-${i}`,
        orderId: null,
        at: IN_BP1,
      })),
    );
    s.tiersBought = 24; // 1,440 spent, tier 24
    const v = await service.getView(USER);
    expect(v.active!.prices.catch_up).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 60 },
      { id: 'rest', tiers: 6, rg: 60 },
    ]);
    expect(v.active!.prices.catch_up_closed).toBe(false);
    await service.buyCatchUp(USER, 'BP1', '1', 'key-cap-0001');
    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'catch_up', tiers: 1, rg: 60 }),
      expect.any(Function),
    );
    expect(row('BP1').tiersBought).toBe(25); // 1,500 spent
    // at the cap: closed in the view (list prices, display only) and refused
    const closed = await service.getView(USER);
    expect(closed.active!.prices.catch_up_closed).toBe(true);
    expect(closed.active!.prices.catch_up).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 275 },
      { id: 'rest', tiers: 5, rg: 250 },
    ]);
    purchase.spend.mockClear();
    analytics.emit.mockClear();
    for (const option of ['1', '5', 'rest'] as const) {
      await expect(
        service.buyCatchUp(USER, 'BP1', option, `key-cap-${option}-02`),
      ).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({ code: 'catch_up_capped' }),
      });
    }
    expect(purchase.spend).not.toHaveBeenCalled();
    expect(wallet.grant).not.toHaveBeenCalled();
    expect(analytics.emit).not.toHaveBeenCalled();
    expect(row('BP1').tiersBought).toBe(25);
    expect(row('BP1').purchases).toHaveLength(25);
    expect(
      row('BP1').purchases.some(
        (p) => (p as unknown as { via?: string }).via === 'cap_free',
      ),
    ).toBe(false);
    // the buy that reached the cap replays as a view, not a refusal
    await expect(
      service.buyCatchUp(USER, 'BP1', '1', 'key-cap-0001'),
    ).resolves.toBeDefined();
  });

  it('Maulik §90.3: 1,450 spent → the 1-tier pack costs 50; then 1,500 → refused', async () => {
    const { service, purchase, row } = setup({ rg: 5000 });
    const s = row('BP1');
    // 5 × 275 + 60 + 15 = 1,450 spent
    s.purchases.push(
      ...[275, 275, 275, 275, 275, 60, 15].map((rg, i) => ({
        kind: 'catch_up' as const,
        tiers: rg === 275 ? 5 : 1,
        rg,
        via: 'm17' as const,
        key: `old-${i}`,
        orderId: null,
        at: IN_BP1,
      })),
    );
    s.tiersBought = 27; // 1,375 + 60 + 15 = 1,450 spent
    await service.buyCatchUp(USER, 'BP1', '1', 'key-1450-0001');
    expect(purchase.spend).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'catch_up', tiers: 1, rg: 50 }),
      expect.any(Function),
    );
    await expect(
      service.buyCatchUp(USER, 'BP1', '1', 'key-1450-0002'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'catch_up_capped' }),
    });
  });

  it('Ashish BF30 Q5: Plus 50 RG counts toward the cap; after Plus + 1,440 the last tier is priced down to 10 (total 2,700)', async () => {
    const { service, purchase, row } = setup({ rg: 5000 });
    await service.buyPremiumPlus(USER, 'BP1', 'key-plus-0001'); // tier 5, 50 toward the cap
    expect(purchase.spend).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'premium_plus', rg: 1250 }),
      expect.any(Function),
    );
    const s = row('BP1');
    s.purchases.push(
      ...Array.from({ length: 24 }, (_, i) => ({
        kind: 'catch_up' as const,
        tiers: 1,
        rg: 60,
        via: 'm17' as const,
        key: `plus-old-${i}`,
        orderId: null,
        at: IN_BP1,
      })),
    );
    s.tiersBought += 24; // tier 29, 1,490 counted
    const v = await service.getView(USER);
    expect(v.active!.prices.catch_up).toEqual([
      { id: '1', tiers: 1, rg: 10 },
      { id: 'rest', tiers: 1, rg: 10 },
    ]);
    await service.buyCatchUp(USER, 'BP1', '1', 'key-plus-0002');
    expect(purchase.spend).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'catch_up', tiers: 1, rg: 10 }),
      expect.any(Function),
    );
    const paid = row('BP1').purchases.reduce(
      (n, p) => n + (p as unknown as { rg: number }).rg,
      0,
    );
    expect(paid).toBe(2_700);
    expect(row('BP1').tiersBought).toBe(30);
  });

  it('Ashish BF30 Q1: Plus is hidden once less than 50 RG of the cap is left (view null, buy refused, nothing charged)', async () => {
    const { service, purchase, row } = setup({ rg: 5000 });
    const s = row('BP1');
    const old = (n: number, rg: number) =>
      Array.from({ length: n }, (_, i) => ({
        kind: 'catch_up' as const,
        tiers: 0,
        rg,
        via: 'm17' as const,
        key: `cap-old-${rg}-${i}`,
        orderId: null,
        at: IN_BP1,
      }));
    s.purchases.push(...old(24, 60), ...old(1, 10)); // 1,450 spent, tier 0: 50 left
    let v = await service.getView(USER);
    expect(v.active!.prices.premium_plus).toMatchObject({ rg: 1250, tiers: 5 });
    s.purchases.push(...old(1, 1)); // 1,451: 49 left
    v = await service.getView(USER);
    expect(v.active!.prices.premium_plus).toBeNull();
    await expect(
      service.buyPremiumPlus(USER, 'BP1', 'key-plus-0003'),
    ).rejects.toMatchObject({ response: { code: 'premium_plus_unavailable' } });
    s.purchases.push(...old(1, 49)); // 1,500: the cap
    v = await service.getView(USER);
    expect(v.active!.prices.premium_plus).toBeNull();
    expect(v.active!.prices.catch_up_closed).toBe(true);
    await expect(
      service.buyPremiumPlus(USER, 'BP1', 'key-plus-0004'),
    ).rejects.toMatchObject({ response: { code: 'premium_plus_unavailable' } });
    expect(purchase.spend).not.toHaveBeenCalled();
  });

  it('Rules #8 catch-up cap: a purchase recorded in between makes the write miss (conflict, nothing charged)', async () => {
    const { service, repo, row } = setup({ rg: 5000 });
    Object.assign(row('BP1'), { bpxp: 2040 }); // tier 12
    repo.ensure.mockImplementationOnce(async (_u: string, p: string) => {
      const snap = { ...row(p), purchases: [...row(p).purchases] };
      // another buy lands after the price was worked out
      const other = {
        kind: 'catch_up' as const,
        tiers: 1,
        rg: 60,
        via: 'm17' as const,
        key: 'other',
        orderId: null,
        at: IN_BP1,
      };
      row(p).purchases.push(other);
      return snap;
    });
    await expect(
      service.buyCatchUp(USER, 'BP1', '1', 'key-race-0001'),
    ).rejects.toMatchObject({ response: { code: 'purchase_conflict' } });
  });

  it('purchase: nothing recorded inside the transaction rolls the spend back; a same-key replay does not', async () => {
    const { service, repo, row, analytics } = setup({ rg: 1200 });
    repo.applyPurchase.mockResolvedValueOnce(false);
    await expect(
      service.buyPremium(USER, 'BP1', 'key-00000004'),
    ).rejects.toMatchObject({ response: { code: 'purchase_conflict' } });
    expect(row('BP1').premium).toBe(false);
    expect(analytics.emit).not.toHaveBeenCalled();

    // The same key recorded by a parallel request: no error, one purchase.
    repo.applyPurchase.mockImplementationOnce(
      async (_u: string, p: string, purchase: State['purchases'][0]) => {
        row(p).purchases.push(purchase);
        row(p).premium = true;
        return false;
      },
    );
    await expect(
      service.buyPremium(USER, 'BP1', 'key-00000005'),
    ).resolves.toBeDefined();
    expect(row('BP1').purchases).toHaveLength(1);
  });

  it('purchase: the session reaches the pass write; catch-up never passes tier 30 with BPXP tiers; no 10-tier pack', async () => {
    const { service, repo, purchase, row } = setup({ rg: 5000 });
    const session = { id: 's1' };
    purchase.spend.mockImplementation(
      async (_req: unknown, apply: (s: unknown) => Promise<void>) => {
        await apply(session);
        return { orderId: 'o1', created: true };
      },
    );
    Object.assign(row('BP1'), { bpxp: 2040 }); // tier 12
    await expect(
      service.buyCatchUp(USER, 'BP1', '10' as never, 'key-00000009'),
    ).rejects.toBeDefined();
    await service.buyCatchUp(USER, 'BP1', '5', 'key-00000006');
    expect(repo.applyPurchase).toHaveBeenLastCalledWith(
      USER,
      'BP1',
      expect.objectContaining({ kind: 'catch_up', tiers: 5, rg: 275 }),
      18,
      session,
      0, // purchases the price was worked out from (Rules #8 cap)
    );
    expect(row('BP1').tiersBought).toBe(5);
  });

  it('EV-009: premium_buy carries the tier reached; a catch-up to tier 30 also sends complete', async () => {
    const { service, row, analytics } = setup({ rg: 5000 });
    Object.assign(row('BP1'), { bpxp: 2100 }); // tier 12
    await service.buyPremium(USER, 'BP1', 'key-00000007');
    expect(bpCalls(analytics).at(-1)?.[0]).toEqual(
      expect.objectContaining({
        params: expect.objectContaining({ action: 'premium_buy', tier: 12 }),
      }),
    );
    await service.buyCatchUp(USER, 'BP1', 'rest', 'key-00000008');
    const actions = bpCalls(analytics).map(
      ([e]: [{ params: { action: string; tier: number } }]) => [
        e.params.action,
        e.params.tier,
      ],
    );
    expect(actions).toEqual([
      ['premium_buy', 12],
      ['catchup_buy', 30],
      ['complete', 30],
    ]);
  });

  it('grace week: BPXP frozen, purchases at the same prices (grace_buy), claims still open', async () => {
    const { service, row, analytics, wallet } = setup({
      at: BP1_GRACE,
      rg: 5000,
    });
    Object.assign(row('BP1'), { bpxp: 4000 });
    const v = await service.getView(USER);
    expect(v.active?.id).toBe('BP2');
    expect(v.grace?.id).toBe('BP1');
    expect(v.grace?.bpxp_frozen).toBe(true);
    expect(v.grace?.prices.catch_up.at(-1)).toEqual({
      id: 'rest',
      tiers: 7,
      rg: 350,
    });

    await service.buyCatchUp(USER, 'BP1', '5', 'key-00000003');
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ action: 'grace_buy', rg_spent: 275 }),
      }),
    );
    const firstFree = BATTLE_PASSES_DEFAULTS.passes[1].tiers.find(
      (t) => t.free,
    )!.tier;
    await expect(
      service.claim(USER, 'BP1', 'free', firstFree),
    ).resolves.toBeDefined();

    // A mission claimed in the grace week pays the new pass, never the ended one.
    const m = BP2_MISSION();
    await service.grantForMissionClaim(USER, m);
    expect(wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({ passId: 'BP2' }),
    );
    expect(row('BP1').bpxp).toBe(4000);
  });

  it('BPXP from a mission claim: board row BPXP, ledger asset BPXP with passId, exactly once', async () => {
    const { service, wallet, row, analytics } = setup();
    const m = BP1_MISSION();
    const board = MISSION_BOARDS_DEFAULTS.passes.find(
      (p) => p.pass_id === 'BP1',
    )!;
    const expected = matchBoardRow(board.missions, m)!.bpxp;
    const res = await service.grantForMissionClaim(USER, m);
    expect(res).toEqual({ passId: 'BP1', bpxp: expected });
    expect(wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        asset: LedgerAsset.BPXP,
        source: WalletSource.MISSION,
        passId: 'BP1',
        amount: expected,
      }),
    );
    expect(row('BP1').bpxp).toBe(expected);
    await service.grantForMissionClaim(USER, m);
    expect(row('BP1').bpxp).toBe(expected);
    if (expected >= 100) {
      expect(analytics.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          params: expect.objectContaining({ action: 'tier_up' }),
        }),
      );
    }
  });

  it('Lobby state from the server (Battle Pass Rule 25): active, next, none (+ grace week)', async () => {
    const at = async (iso: string) =>
      (await setup({ at: new Date(iso) }).service.getView(USER)).lobby;
    await expect(at('2027-02-12T09:00:00Z')).resolves.toBe('active'); // BP1 live
    await expect(at('2026-11-17T09:00:00Z')).resolves.toBe('next'); // before S1 (Jan): next pass scheduled
    await expect(at('2027-04-03T09:00:00Z')).resolves.toBe('grace'); // BP2 ended, its grace week, no pass live
    await expect(at('2027-05-15T09:00:00Z')).resolves.toBe('none'); // nothing live or scheduled
    const none = await setup({
      at: new Date('2027-05-15T09:00:00Z'),
    }).service.getView(USER);
    expect([none.active, none.grace, none.next]).toEqual([null, null, null]);
  });

  it('no pass this month: no BPXP', async () => {
    const { service, wallet } = setup({ at: new Date('2026-11-17T09:00:00Z') });
    await expect(
      service.grantForMissionClaim(USER, BP1_MISSION()),
    ).resolves.toBeNull();
    expect(wallet.grant).not.toHaveBeenCalled();
  });

  it('dev grant is off unless BATTLE_PASS_DEV_GRANT=true outside production', async () => {
    const { service, row } = setup();
    delete process.env.BATTLE_PASS_DEV_GRANT;
    await expect(
      service.devGrant(USER, 'BP1', { premium: true }),
    ).rejects.toMatchObject({
      status: 404,
    });
    process.env.BATTLE_PASS_DEV_GRANT = 'true';
    process.env.NODE_ENV = 'production';
    await expect(
      service.devGrant(USER, 'BP1', { premium: true }),
    ).rejects.toMatchObject({
      status: 404,
    });
    process.env.NODE_ENV = 'test';
    await service.devGrant(USER, 'BP1', { premium: true, tiers: 5, bpxp: 250 });
    expect(row('BP1')).toMatchObject({
      premium: true,
      tiersBought: 5,
      bpxp: 250,
    });
  });

  it('BATTLE_PASS_DEV_NOW moves only the pass clock, never in production', () => {
    const { service } = setup({ at: new Date('2026-11-17T09:00:00Z') });
    process.env.BATTLE_PASS_DEV_NOW = '2026-12-05T09:00:00Z';
    process.env.NODE_ENV = 'development';
    expect(service.now().toISOString()).toBe('2026-12-05T09:00:00.000Z');
    process.env.NODE_ENV = 'production';
    expect(service.now().toISOString()).toBe('2026-11-17T09:00:00.000Z');
  });
});

/** A legacy mission that maps to the first BP1 daily board row. */
function BP1_MISSION(): ClaimedMission {
  return legacyFrom('BP1', 'daily', 1);
}
function BP2_MISSION(): ClaimedMission {
  return legacyFrom('BP2', 'daily', 1);
}
/** `index` is the day (1–28) or week (1–4) of the pass's board. */
function legacyFrom(
  passId: string,
  type: 'daily' | 'weekly',
  index: number,
): ClaimedMission {
  const board = MISSION_BOARDS_DEFAULTS.passes.find(
    (p) => p.pass_id === passId,
  )!;
  const rows = board.missions.filter((x) => x.type === type);
  const first = Math.min(...rows.map((x) => x.index));
  const r = rows.find((x) => x.index === first + index - 1)!;
  return {
    seasonId: 1,
    missionId: 1,
    type: type === 'weekly' ? 'WEEKLY' : 'DAILY',
    day: type === 'daily' ? index : null,
    week: type === 'weekly' ? index : null,
    taskType: r.task_type,
    mode: r.mode.toUpperCase(),
    target: r.target,
    difficulty: r.difficulty.toUpperCase(),
  };
}

describe('matchBoardRow', () => {
  const board = MISSION_BOARDS_DEFAULTS.passes.find(
    (p) => p.pass_id === 'BP1',
  )!;

  it('finds the board row of a legacy mission by cadence, task, mode, target and difficulty', () => {
    const m = legacyFrom('BP1', 'weekly', 2);
    const row = matchBoardRow(board.missions, m);
    expect(row).not.toBeNull();
    expect(row!.type).toBe('weekly');
    expect(row!.target).toBe(m.target);
  });

  it('days 29–31 use the week-4 rows (Rules #17)', () => {
    const d22 = legacyFrom('BP1', 'daily', 22);
    const r22 = matchBoardRow(board.missions, d22);
    expect(matchBoardRow(board.missions, { ...d22, day: 29 })).toEqual(r22);
  });

  it('no row for a mission the board does not have', () => {
    const m = { ...legacyFrom('BP1', 'daily', 1), target: 999_999 };
    expect(matchBoardRow(board.missions, m)).toBeNull();
  });
});

describe('BF30 dev grant rewrite: the sweep finishes rewritten grants (Maulik §91.4)', () => {
  it('re-runs the normal grant on each row key, items only, consumable by id; a failure stays owed', async () => {
    const { service, grants } = setup();
    const rows = [
      {
        userId: USER,
        grantKey: bpClaimKey(USER, 'S1', 'premium', 1),
        item: { itemCode: 'CAR-034', status: 'pending' },
        meta: {
          passId: 'S1',
          track: 'premium',
          tier: 1,
          rewrittenFrom: 'S1-01P',
        },
      },
      {
        userId: USER,
        grantKey: bpClaimKey(USER, 'S1', 'free', 5),
        item: { itemCode: 'NFR-024', status: 'pending' },
        meta: { passId: 'S1', track: 'free', tier: 5, rewrittenFrom: 'S1-05F' },
      },
    ];
    const findRewrittenPending = jest.fn(async () => rows);
    Object.assign(grants, { findRewrittenPending });
    grants.grant
      .mockResolvedValueOnce({ created: false, item: { status: 'granted' } })
      .mockRejectedValueOnce(new Error('inventory down'));
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    expect(await service.finishRewrittenGrants()).toBe(1);
    expect(findRewrittenPending).toHaveBeenCalledWith(
      RewardGrantKind.BATTLE_PASS,
      BF30_GRANT_REWRITE,
      100,
    );
    expect(grants.grant).toHaveBeenNthCalledWith(1, {
      userId: USER,
      kind: RewardGrantKind.BATTLE_PASS,
      grantKey: bpClaimKey(USER, 'S1', 'premium', 1),
      rc: null,
      item: { itemCode: 'CAR-034', consumable: false },
      meta: rows[0].meta,
    });
    expect(grants.grant).toHaveBeenCalledTimes(2);
  });
});
