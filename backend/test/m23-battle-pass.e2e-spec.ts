/**
 * M23 · Battle Pass (Battle Pass S1; Module_Plan § M23) against the
 * development Mongo. The pass clock (`BattlePassService.now`) is moved into
 * the BP1 month (Feb 2027, BF19 launch calendar) and then into BP1's grace
 * week; nothing else changes time. The `battle_passes` key is the registry default (= the
 * migration seed) when the dev DB has no entry yet.
 * - claim free / premium tiers, each into the M15 inventory with source
 *   `battle_pass`, once;
 * - BPXP from a mission claim (the active pass's board row), once per mission;
 * - Premium via the dev-only grant; the purchase route refuses a guest
 *   (link first) and stays closed until M17 (`purchase_unavailable`);
 * - Premium Plus (1,250 RG = Premium + 5 tiers; BF30): offered while Premium is
 *   not owned; refuses a guest, and refuses once Premium is owned;
 * - Premium / Premium Plus bought (Maulik hand-off §30/§31), through a
 *   stand-in for the M17 seam (same `spend(req, apply)` contract, `apply`
 *   runs, no RG ledger): Premium at tier 17 → premium 1–17 granted without a
 *   claim; Plus at tier 17 → tier 22, premium 1–22 + free 18–22 granted, one
 *   spend per idempotency key; a grant failure after the commit is paid by
 *   the next read or the sweep, exactly once; refused at tier > 25; buyable
 *   in grace week; always 1,250 RG (never discounted); no RC;
 * - fake month end → grace tab: BPXP frozen, same catch-up prices, claims
 *   still open; after the grace week the pass is closed;
 * - no RC anywhere in the pass.
 * Throwaway guests (`pc2_m23-*`) and their rows are removed afterwards.
 *
 * BF30: the dev DB's `battle_passes` must be the 30-tier layout (migration
 * bf30BattlePass30Tiers) before this runs.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m23-battle-pass
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import {
  BF30_GRANT_REWRITE,
  BattlePassService,
  bpClaimKey,
  type ClaimedMission,
} from '../src/modules/battle-pass/battle-pass.service';
import { MISSION_BOARDS_DEFAULTS } from '../src/modules/config/keys/mission-boards.schema';
import { BATTLE_PASSES_DEFAULTS } from '../src/modules/config/keys/battle-passes.schema';
import { LedgerAsset } from '../src/modules/wallet/types/wallet.type';
import { RewardGrantService } from '../src/modules/reward-grant/reward-grant.service';
import type { BattlePassView } from '../src/modules/battle-pass/types/battle-pass.types';

const IN_BP1 = new Date('2027-02-12T09:00:00Z');
const BP1_GRACE = new Date('2027-03-03T09:00:00Z');
const AFTER_GRACE = new Date('2027-03-08T09:00:00Z');

const BP1 = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'BP1')!;
const FIRST_FREE = BP1.tiers.find((t) => t.free)!;

/** A legacy mission that maps to the first BP1 daily row. */
function bp1Mission(missionId: number): ClaimedMission {
  const board = MISSION_BOARDS_DEFAULTS.passes.find(
    (p) => p.pass_id === 'BP1',
  )!;
  const daily = board.missions.filter((m) => m.type === 'daily');
  const r = daily.find(
    (m) => m.index === Math.min(...daily.map((x) => x.index)),
  )!;
  return {
    seasonId: 9_023,
    missionId,
    type: 'DAILY',
    day: 1,
    week: null,
    taskType: r.task_type,
    mode: r.mode.toUpperCase(),
    target: r.target,
    difficulty: r.difficulty.toUpperCase(),
  };
}

describe('M23 Battle Pass (e2e)', () => {
  let h: E2eHarness;
  let captain: GuestSession;
  let service: BattlePassService;
  let now: jest.SpyInstance;
  const extra: GuestSession[] = [];
  const prevDevGrant = process.env.BATTLE_PASS_DEV_GRANT;

  const view = async (s: GuestSession) => {
    const res = await request(h.server)
      .get('/battle-pass/state')
      .set(h.authHeader(s.accessToken));
    expect(res.status).toBe(200);
    return res.body as BattlePassView;
  };
  const post = (s: GuestSession, path: string, body: object) =>
    request(h.server)
      .post(`/battle-pass/${path}`)
      .set(h.authHeader(s.accessToken))
      .send(body);

  beforeAll(async () => {
    process.env.BATTLE_PASS_DEV_GRANT = 'true';
    h = await createE2eHarness();
    service = h.app.get(BattlePassService);
    now = jest.spyOn(service, 'now').mockReturnValue(IN_BP1);
    captain = await h.auth('pc2_m23-captain');
  }, 180000);

  afterAll(async () => {
    now?.mockRestore();
    if (prevDevGrant === undefined) delete process.env.BATTLE_PASS_DEV_GRANT;
    else process.env.BATTLE_PASS_DEV_GRANT = prevDevGrant;
    // BPXP ledger rows of the throwaway guests (the ledger cleanup keeps RC/RG rows).
    if (h && captain) {
      await h.connection
        .collection('wallet_transactions')
        .deleteMany({
          userId: {
            $in: [captain, ...extra].map((s) => new Types.ObjectId(s.mongoId)),
          },
          currency: LedgerAsset.BPXP,
        })
        .catch(() => undefined);
    }
    await closeHarness(h);
  }, 180000);

  it('state: BP1 active with 30 tiers × 170 BPXP, Premium 1,200 RG, tier 0, next BP2', async () => {
    const v = await view(captain);
    expect(v.active?.id).toBe('BP1');
    expect(v.active?.phase).toBe('active');
    expect(v.active?.tiers).toHaveLength(30);
    expect([v.tiers, v.tier_bpxp]).toEqual([30, 170]);
    expect(v.active?.prices.premium_rg).toBe(1200);
    // Premium Plus (Rules #5a/#5b): beside Premium while not owned and tier ≤ 25
    expect(v.active?.prices.premium_plus).toEqual({
      rg: 1250,
      tiers: 5,
      separate_rg: 1475,
      save_rg: 225,
    });
    // no 10-tier pack (BF30)
    expect(v.active?.prices.catch_up.map((o) => o.id)).toEqual([
      '1',
      '5',
      'rest',
    ]);
    expect(v.active?.prices.catch_up_closed).toBe(false);
    expect(v.active?.me).toMatchObject({ bpxp: 0, tier: 0, premium: false });
    expect(v.next?.id).toBe('BP2');
    expect(v.account_linked).toBe(false);
  });

  it('BPXP from a mission claim: board-row BPXP on the BP1 pass, once per mission', async () => {
    const m = bp1Mission(1);
    const first = await service.grantForMissionClaim(captain.mongoId, m);
    expect(first?.passId).toBe('BP1');
    expect(first!.bpxp).toBeGreaterThan(0);
    await service.grantForMissionClaim(captain.mongoId, m);
    const v = await view(captain);
    expect(v.active?.me.bpxp).toBe(first!.bpxp);

    const ledger = await h.connection
      .collection('wallet_transactions')
      .find({
        userId: new Types.ObjectId(captain.mongoId),
        currency: LedgerAsset.BPXP,
      })
      .toArray();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ passId: 'BP1', amount: first!.bpxp });
  });

  it('claim a free tier: into the inventory with source battle_pass, once', async () => {
    const tiersNeeded = FIRST_FREE.tier;
    const grant = await post(captain, 'dev/grant', {
      passId: 'BP1',
      tiers: tiersNeeded,
    });
    expect(grant.status).toBe(200);

    const res = await post(captain, 'claim', {
      passId: 'BP1',
      track: 'free',
      tier: FIRST_FREE.tier,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tier: FIRST_FREE.tier, created: true });
    expect(res.body.item.code).toBe(FIRST_FREE.free);

    const again = await post(captain, 'claim', {
      passId: 'BP1',
      track: 'free',
      tier: FIRST_FREE.tier,
    });
    expect(again.status).toBe(200);
    expect(again.body.created).toBe(false);

    const grants = await h.connection
      .collection('reward_grants')
      .find({
        userId: new Types.ObjectId(captain.mongoId),
        kind: 'battle_pass',
      })
      .toArray();
    expect(grants).toHaveLength(1);
    expect(grants[0].item?.itemCode).toBe(FIRST_FREE.free);

    const inv = await request(h.server)
      .get('/inventory/user/items')
      .set(h.authHeader(captain.accessToken));
    expect(inv.status).toBe(200);
    const owned = (
      inv.body.data.items as { itemCode: string | null; source: string }[]
    ).filter((i) => i.itemCode === FIRST_FREE.free);
    if (grants[0].item?.status === 'granted') {
      expect(owned.some((i) => i.source === 'battle_pass')).toBe(true);
    }
  });

  it('premium: locked without Premium; the purchase route refuses a guest; dev grant unlocks', async () => {
    const locked = await post(captain, 'claim', {
      passId: 'BP1',
      track: 'premium',
      tier: 1,
    });
    expect(locked.status).toBe(403);
    expect(locked.body.code ?? locked.body.message?.code).toBeDefined();

    const buy = await post(captain, 'premium', {
      passId: 'BP1',
      idempotencyKey: 'pc2-m23-premium-0001',
    });
    expect(buy.status).toBe(403);
    expect(JSON.stringify(buy.body)).toContain('guest_must_link');
    const plus = await post(captain, 'premium-plus', {
      passId: 'BP1',
      idempotencyKey: 'pc2-m23-plus-0001',
    });
    expect(plus.status).toBe(403);
    expect(JSON.stringify(plus.body)).toContain('guest_must_link');

    const dev = await post(captain, 'dev/grant', {
      passId: 'BP1',
      premium: true,
    });
    expect(dev.status).toBe(200);
    expect((dev.body as BattlePassView).active?.me.premium).toBe(true);
    // Premium owned: no Plus card, and the route refuses (catch-up tiers instead)
    expect((dev.body as BattlePassView).active?.prices.premium_plus).toBeNull();
    const owned = await post(captain, 'premium-plus', {
      passId: 'BP1',
      idempotencyKey: 'pc2-m23-plus-0002',
    });
    expect(owned.status).toBe(400);
    expect(JSON.stringify(owned.body)).toContain('premium_owned');

    const claim = await post(captain, 'claim', {
      passId: 'BP1',
      track: 'premium',
      tier: 1,
    });
    expect(claim.status).toBe(200);
    expect(claim.body.item.code).toBe(BP1.tiers[0].premium);
  });

  it('claim all: every reached, unclaimed reward on both tracks', async () => {
    const res = await post(captain, 'claim-all', { passId: 'BP1' });
    expect(res.status).toBe(200);
    const v = await view(captain);
    expect(v.active?.me.claimable_free).toEqual([]);
    expect(v.active?.me.claimable_premium).toEqual([]);
    expect(v.active?.me.claimed_premium.length).toBe(v.active?.me.tier);
  });

  describe('Premium / Premium Plus bought (M17 seam stand-in; Maulik §30/§31)', () => {
    type Spend = { kind: string; rg: number; tiers: number; sku: string };
    let spends: Spend[];
    const restore: jest.SpyInstance[] = [];
    const guest = async (label: string) => {
      const s = await h.auth(label);
      extra.push(s);
      return s;
    };
    const grantsOf = (s: GuestSession, track?: 'free' | 'premium') =>
      h.connection
        .collection('reward_grants')
        .find({
          userId: new Types.ObjectId(s.mongoId),
          kind: 'battle_pass',
          ...(track ? { 'meta.track': track } : {}),
        })
        .toArray();
    const stateOf = (s: GuestSession) =>
      h.connection
        .collection('battle_pass_states')
        .findOne({ userId: new Types.ObjectId(s.mongoId), passId: 'BP1' });
    const premiumTo = (tier: number) =>
      BP1.tiers.filter((t) => t.tier <= tier && t.premium).length;
    const freeIn = (from: number, to: number) =>
      BP1.tiers.filter((t) => t.tier > from && t.tier <= to && t.free).length;
    const atTier = async (s: GuestSession, tier: number) => {
      const dev = await post(s, 'dev/grant', { passId: 'BP1', tiers: tier });
      expect(dev.status).toBe(200);
      expect((dev.body as BattlePassView).active?.me.tier).toBe(tier);
    };
    const rcRows = (s: GuestSession) =>
      h.connection.collection('wallet_transactions').countDocuments({
        userId: new Types.ObjectId(s.mongoId),
        currency: LedgerAsset.RC,
      });

    beforeAll(() => {
      // M17 is not merged: the stand-in keeps the port contract (apply runs
      // in the spend) and the link / balance checks pass for these captains.
      const svc = service as unknown as {
        purchase: { spend: (...a: unknown[]) => Promise<unknown> };
        accountLinked: () => Promise<boolean>;
        rgBalance: () => Promise<number>;
      };
      restore.push(
        jest
          .spyOn(svc.purchase, 'spend')
          .mockImplementation(async (req: unknown, apply: unknown) => {
            spends.push(req as Spend);
            await (apply as (s: null) => Promise<void>)(null);
            return { orderId: 'e2e-m17-stand-in', created: true };
          }),
        jest.spyOn(svc, 'accountLinked').mockResolvedValue(true),
        jest.spyOn(svc, 'rgBalance').mockResolvedValue(1250),
      );
    });
    beforeEach(() => {
      spends = [];
      now.mockReturnValue(IN_BP1);
    });
    afterAll(() => {
      restore.forEach((s) => s.mockRestore());
      now.mockReturnValue(IN_BP1);
    });

    it('Rules #8 / Ashish §60: at the 1,500 RG catch-up cap the view says catch_up_closed and a buy is refused 409 catch_up_capped', async () => {
      const s = await guest('pc2_m23-capclosed');
      const bal = jest
        .spyOn(
          service as unknown as { rgBalance: () => Promise<number> },
          'rgBalance',
        )
        .mockResolvedValue(5000);
      try {
        expect((await view(s)).active?.prices.catch_up_closed).toBe(false);
        const all = await post(s, 'catch-up', {
          passId: 'BP1',
          option: 'rest',
          idempotencyKey: 'pc2-m23-capclosed-0001',
        });
        expect(all.status).toBe(200);
        expect(spends).toEqual([
          expect.objectContaining({ kind: 'catch_up', tiers: 30, rg: 1500 }),
        ]);
        const v = all.body as BattlePassView;
        expect(v.active?.prices.catch_up_closed).toBe(true);
        const refused = await post(s, 'catch-up', {
          passId: 'BP1',
          option: '1',
          idempotencyKey: 'pc2-m23-capclosed-0002',
        });
        expect(refused.status).toBe(409);
        expect(JSON.stringify(refused.body)).toContain('catch_up_capped');
        expect(spends).toHaveLength(1);
        expect((await stateOf(s))?.purchases).toHaveLength(1);
      } finally {
        bal.mockResolvedValue(1250);
      }
    });

    it('Premium at tier 17: 17 premium rewards granted at once, no claim call; later tiers keep the claim', async () => {
      const s = await guest('pc2_m23-prem17');
      await atTier(s, 17);
      const res = await post(s, 'premium', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-prem17-0001',
      });
      expect(res.status).toBe(200);
      const me = (res.body as BattlePassView).active!.me;
      expect(me).toMatchObject({ premium: true, tier: 17 });
      expect(me.claimable_premium).toEqual([]);
      expect(spends).toEqual([
        expect.objectContaining({ kind: 'premium', rg: 1200 }),
      ]);
      expect(await grantsOf(s, 'premium')).toHaveLength(premiumTo(17));
      expect(await grantsOf(s, 'free')).toHaveLength(0);
      expect((await stateOf(s))?.payoutPending).toBe(false);

      const inv = await request(h.server)
        .get('/inventory/user/items')
        .set(h.authHeader(s.accessToken));
      expect(inv.status).toBe(200);
      const fromPass = (
        inv.body.data.items as { itemCode: string | null; source: string }[]
      ).filter((i) => i.source === 'battle_pass');
      const granted = (await grantsOf(s)).filter(
        (g) => g.item?.status === 'granted',
      );
      expect(fromPass.length).toBeGreaterThanOrEqual(granted.length);
      expect(await rcRows(s)).toBe(0);
    });

    it('Plus at tier 17: tier 22, premium 1–22 + free 18–22 granted, one spend per key, never RC', async () => {
      const s = await guest('pc2_m23-plus');
      await atTier(s, 17);
      const offer = (await view(s)).active?.prices.premium_plus;
      expect(offer).toMatchObject({ rg: 1250, tiers: 5 });

      const res = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-plus-buy-0001',
      });
      expect(res.status).toBe(200);
      const me = (res.body as BattlePassView).active!.me;
      expect(me).toMatchObject({ premium: true, tier: 22 });
      expect(me.claimable_premium).toEqual([]);
      // free 1–17 were reached in play: still the normal claim
      expect(me.claimable_free).toHaveLength(freeIn(0, 17));
      expect(spends).toEqual([
        expect.objectContaining({
          kind: 'premium_plus',
          rg: 1250,
          tiers: 5,
          sku: 'bp:BP1:premium_plus',
        }),
      ]);
      expect(await grantsOf(s, 'premium')).toHaveLength(premiumTo(22));
      expect(await grantsOf(s, 'free')).toHaveLength(freeIn(17, 22));

      // same key = same purchase: no second spend, no second payout
      const again = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-plus-buy-0001',
      });
      expect(again.status).toBe(200);
      expect(spends).toHaveLength(1);
      expect(await grantsOf(s)).toHaveLength(premiumTo(22) + freeIn(17, 22));

      // Premium owned: no Plus card, a new key is refused
      expect(
        (again.body as BattlePassView).active?.prices.premium_plus,
      ).toBeNull();
      const owned = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-plus-buy-0002',
      });
      expect(owned.status).toBe(400);
      expect(JSON.stringify(owned.body)).toContain('premium_owned');
      expect(spends).toHaveLength(1);

      expect(await rcRows(s)).toBe(0);
      expect((await grantsOf(s)).every((g) => !g.rc)).toBe(true);
    });

    it('grant failure after the commit: owed; the next read pays each reward once, the sweep too; a retry charges nothing', async () => {
      const rewards = h.app.get(RewardGrantService);
      const owed = premiumTo(22) + freeIn(17, 22);
      const down = () =>
        jest
          .spyOn(rewards, 'grant')
          .mockRejectedValue(new Error('e2e: reward-grant down'));

      // read path
      const s = await guest('pc2_m23-payfail');
      await atTier(s, 17);
      let fail = down();
      const res = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-payfail-0001',
      });
      fail.mockRestore();
      expect(res.status).toBe(200);
      expect((res.body as BattlePassView).active?.me).toMatchObject({
        premium: true,
        tier: 22,
      });
      expect(await grantsOf(s)).toHaveLength(0);
      expect((await stateOf(s))?.payoutPending).toBe(true);
      await view(s);
      expect(await grantsOf(s)).toHaveLength(owed);
      expect((await stateOf(s))?.payoutPending).toBe(false);
      await view(s);
      expect(await grantsOf(s)).toHaveLength(owed);
      const retry = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-payfail-0001',
      });
      expect(retry.status).toBe(200);
      expect(spends).toHaveLength(1);
      expect(await grantsOf(s)).toHaveLength(owed);

      // sweep path (no read in between)
      const w = await guest('pc2_m23-paysweep');
      await atTier(w, 17);
      fail = down();
      const buy = await post(w, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-paysweep-0001',
      });
      fail.mockRestore();
      expect(buy.status).toBe(200);
      expect(await grantsOf(w)).toHaveLength(0);
      await service.sweepPayouts();
      expect(await grantsOf(w)).toHaveLength(owed);
      expect((await stateOf(w))?.payoutPending).toBe(false);
      await service.sweepPayouts();
      expect(await grantsOf(w)).toHaveLength(owed);
      expect(spends).toHaveLength(2);
      expect(await rcRows(s)).toBe(0);
      expect(await rcRows(w)).toBe(0);
    });

    it('tier > 25: no Plus offer and the route refuses', async () => {
      const s = await guest('pc2_m23-plus26');
      await atTier(s, 26);
      expect((await view(s)).active?.prices.premium_plus).toBeNull();
      const res = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-plus26-0001',
      });
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('premium_plus_unavailable');
      expect(spends).toEqual([]);
    });

    it('grace week: Plus still on sale at 1,250 RG (never discounted), rewards paid', async () => {
      const s = await guest('pc2_m23-plusgrace');
      await view(s);
      now.mockReturnValue(BP1_GRACE);
      const v = await view(s);
      expect(v.grace?.id).toBe('BP1');
      expect(v.grace?.prices.premium_plus).toEqual({
        rg: 1250,
        tiers: 5,
        separate_rg: 1475,
        save_rg: 225,
      });
      const res = await post(s, 'premium-plus', {
        passId: 'BP1',
        idempotencyKey: 'pc2-m23-plusgrace-0001',
      });
      expect(res.status).toBe(200);
      expect((res.body as BattlePassView).grace?.me).toMatchObject({
        premium: true,
        tier: 5,
      });
      expect(spends).toEqual([
        expect.objectContaining({ kind: 'premium_plus', rg: 1250 }),
      ]);
      expect(await grantsOf(s)).toHaveLength(premiumTo(5) + freeIn(0, 5));
    });
  });

  it('fake month end → grace tab: BPXP frozen, same catch-up prices, claims open', async () => {
    now.mockReturnValue(BP1_GRACE);
    const v = await view(captain);
    expect(v.active?.id).toBe('BP2');
    expect(v.grace?.id).toBe('BP1');
    expect(v.grace?.phase).toBe('grace');
    expect(v.grace?.bpxp_frozen).toBe(true);
    const tier = v.grace!.me.tier;
    const rest = v.grace!.prices.catch_up.find((o) => o.id === 'rest')!;
    expect(rest).toEqual({
      id: 'rest',
      tiers: 30 - tier,
      rg: Math.min(1500, (30 - tier) * 50),
    });
    expect(v.grace!.prices.catch_up.find((o) => o.id === '1')?.rg).toBe(60);

    // A mission claimed in grace pays BP2, never the ended BP1.
    const before = v.grace!.me.bpxp;
    const paid = await service.grantForMissionClaim(
      captain.mongoId,
      bp1Mission(2),
    );
    expect(paid?.passId).toBe('BP2');
    const after = await view(captain);
    expect(after.grace?.me.bpxp).toBe(before);
  });

  it('after the grace week the pass is closed', async () => {
    now.mockReturnValue(AFTER_GRACE);
    const v = await view(captain);
    expect(v.grace).toBeNull();
    const res = await post(captain, 'claim', {
      passId: 'BP1',
      track: 'premium',
      tier: 2,
    });
    expect(res.status).toBe(410);
  });

  it('no RC from the pass: no RC ledger row with a Battle Pass reference', async () => {
    const rc = await h.connection
      .collection('wallet_transactions')
      .countDocuments({
        userId: new Types.ObjectId(captain.mongoId),
        currency: LedgerAsset.RC,
        $or: [
          { passId: { $exists: true, $ne: null } },
          { source: 'battle_pass' },
        ],
      });
    expect(rc).toBe(0);
  });

  it('BF30 dev grant rewrite (Maulik §91.4): an S1 placeholder grant moves to its final id, the sweep finishes it once', async () => {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const migration =
      require('../migrations/20261128120100-bf30S1GrantRewrite.js') as {
        rewrite(
          db: unknown,
          opts: { hasItem: (c: string) => boolean; userIds: unknown[] },
        ): Promise<number>;
      };
    /* eslint-enable @typescript-eslint/no-require-imports */
    const s = await h.auth('pc2_bf30-rewrite');
    extra.push(s);
    const userId = new Types.ObjectId(s.mongoId);
    const grantKey = bpClaimKey(s.mongoId, 'S1', 'premium', 2);
    const grants = h.connection.collection('reward_grants');
    // a dev claim made while S1 was on placeholder ids
    await grants.insertOne({
      userId,
      kind: 'battle_pass',
      grantKey,
      status: 'complete',
      rc: null,
      item: {
        itemCode: 'S1-02P',
        status: 'pending_catalog',
        assetType: null,
        assetId: null,
      },
      meta: { passId: 'S1', track: 'premium', tier: 2 },
    });
    try {
      // scoped to this Captain: the dev migration itself waits for Kanak's yes
      const opts = { hasItem: () => true, userIds: [userId] };
      expect(await migration.rewrite(h.connection.db, opts)).toBe(1);
      expect(await migration.rewrite(h.connection.db, opts)).toBe(0);
      expect(await grants.findOne({ grantKey })).toMatchObject({
        status: 'pending',
        item: { itemCode: 'EXH-023', status: 'pending' },
        meta: { rewrittenFrom: 'S1-02P', rewrite: BF30_GRANT_REWRITE },
      });

      expect(await service.finishRewrittenGrants()).toBeGreaterThanOrEqual(1);
      const done = await grants.findOne({ grantKey });
      expect(done).toMatchObject({
        status: 'complete',
        item: { itemCode: 'EXH-023' },
        meta: { rewrittenFrom: 'S1-02P' },
      });
      // granted once the catalog row is in; held for it until then
      expect(['granted', 'pending_catalog']).toContain(done!.item.status);
      const after = await service.finishRewrittenGrants();
      expect(await grants.countDocuments({ grantKey, status: 'pending' })).toBe(
        0,
      );
      expect(after).toBeGreaterThanOrEqual(0);
    } finally {
      await grants.deleteOne({ grantKey }).catch(() => undefined);
    }
  });
});
