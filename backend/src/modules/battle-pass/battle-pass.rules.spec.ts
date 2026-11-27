import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
  liveBattlePassChange,
} from '../config/keys/battle-passes.schema';
import {
  bpxpIntoTier,
  catchUpOptions,
  claimableTiers,
  daysLeft,
  isConsumable,
  monthEnd,
  monthStart,
  passPhase,
  passWindow,
  premiumPlusOffer,
  purchasePayout,
  resolvePasses,
  tierReached,
} from './battle-pass.rules';

const cfg = BATTLE_PASSES_DEFAULTS;
const pass = (id: string) => cfg.passes.find((p) => p.id === id)!;
const prices = pass('BP1').prices;

describe('purchasePayout (Maulik §31)', () => {
  const bp1 = BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'BP1')!;
  it('Premium: premium 1..payTo; Plus: + free of the added tiers; catch-up and old rows pay nothing', () => {
    const prem = purchasePayout(
      bp1,
      [{ kind: 'premium', payFrom: 17, payTo: 17 }],
      [],
      [],
    );
    expect(
      prem.filter((d) => d.track === 'premium').map((d) => d.tier),
    ).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
    expect(prem.filter((d) => d.track === 'free')).toEqual([]);
    const plus = purchasePayout(
      bp1,
      [{ kind: 'premium_plus', payFrom: 17, payTo: 27 }],
      [3],
      [1, 2],
    );
    expect(plus.filter((d) => d.track === 'premium')).toHaveLength(25);
    expect(plus.filter((d) => d.track === 'free').map((d) => d.tier)).toEqual(
      bp1.tiers
        .filter((t) => t.free && t.tier > 17 && t.tier <= 27)
        .map((t) => t.tier),
    );
    expect(
      purchasePayout(
        bp1,
        [{ kind: 'catch_up' }, { kind: 'premium', payTo: null }],
        [],
        [],
      ),
    ).toEqual([]);
  });
});

describe('battle_passes seed (Battle Pass S1)', () => {
  it('has S1 (Jan 2027), BP1 (Feb 2027), BP2 (Mar 2027; BF19) with 50 tiers x 100 BPXP and a 7-day grace', () => {
    expect(cfg.tier_bpxp).toBe(100);
    expect(cfg.grace_days).toBe(7);
    expect(cfg.passes.map((p) => [p.id, p.month])).toEqual([
      ['S1', '2027-01'],
      ['BP1', '2027-02'],
      ['BP2', '2027-03'],
    ]);
    for (const p of cfg.passes) expect(p.tiers).toHaveLength(50);
  });

  it('free track: 32 rewards and 18 blank tiers; every premium tier has a reward (Rules #18)', () => {
    for (const p of cfg.passes) {
      expect(p.tiers.filter((t) => t.free).length).toBe(32);
      expect(p.tiers.filter((t) => !t.free).length).toBe(18);
      expect(p.tiers.every((t) => Boolean(t.premium))).toBe(true);
    }
  });

  it('Rename Card on free T26 (Ashish §22)', () => {
    expect(pass('BP1').tiers[25].free).toBe('RNC-001');
  });

  it('prices: Premium 1,200 RG; Plus 1,450 RG / 10 tiers; catch-up 60 / 275 / 500, rest 50 per tier capped at 2,500 (Rules #5, #5a, #8)', () => {
    for (const p of cfg.passes) {
      expect(p.prices).toEqual({
        premium_rg: 1200,
        catch_up: {
          one_rg: 60,
          five_rg: 275,
          ten_rg: 500,
          per_tier_rg: 50,
          cap_rg: 2500,
        },
        premium_plus: { rg: 1450, tiers: 10 },
      });
    }
  });

  it('no RC, XP or currency in any reward: every code is a catalog item (Rules #7)', () => {
    const codes = cfg.passes.flatMap((p) =>
      p.tiers.flatMap((t) => [t.free, t.premium]).filter(Boolean),
    ) as string[];
    expect(codes.some((c) => /^(RC|RG|XP)/.test(c))).toBe(false);
  });

  it('rejects two passes in one month, an unknown item and tiers out of order', () => {
    const two = structuredClone(cfg);
    two.passes[1].month = two.passes[0].month;
    expect(battlePassesSchema.safeParse(two).success).toBe(false);

    const unknown = structuredClone(cfg);
    unknown.passes[0].tiers[0].premium = 'ZZZ-999';
    expect(battlePassesSchema.safeParse(unknown).success).toBe(false);

    const order = structuredClone(cfg);
    order.passes[0].tiers[0].tier = 2;
    expect(battlePassesSchema.safeParse(order).success).toBe(false);
  });

  it('BF29 · BP Rule 2: the S1 test pass is sold like any pass; a pass that grants items has its own items', () => {
    // Sold like any pass: Premium, Premium Plus and catch-up at BP1's prices.
    expect(pass('S1').prices).toEqual(pass('BP1').prices);
    // Placeholder until Ashish's S1 content (Maulik §25): BP1 layout, grants nothing.
    expect(pass('S1').test_rewards).toBe(true);
    expect(battlePassesSchema.safeParse(cfg).success).toBe(true);

    // S1 turned into a real pass while it still holds BP1's items: refused.
    const real = structuredClone(cfg);
    real.passes.find((p) => p.id === 'S1')!.test_rewards = false;
    const r = battlePassesSchema.safeParse(real);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toMatch(
      /already a reward of (S1|BP1); every pass has its own items/,
    );

    // BP2 reusing a BP1 item: refused; the Rename Card (free T26) is exempt.
    const reuse = structuredClone(cfg);
    const bp2 = reuse.passes.find((p) => p.id === 'BP2')!;
    bp2.tiers[1].premium = pass('BP1').tiers[1].premium;
    expect(battlePassesSchema.safeParse(reuse).success).toBe(false);
    expect(pass('BP1').tiers[25].free).toBe('RNC-001');
    expect(pass('BP2').tiers[25].free).toBe('RNC-001');
  });

  it('LEAD approval for a live pass change, a price change and the rules (Rules #24)', () => {
    const at = new Date('2027-02-10T12:00:00Z');
    expect(liveBattlePassChange(cfg, cfg, at)).toBeNull();

    const live = structuredClone(cfg);
    live.passes[1].tiers[0].premium = live.passes[1].tiers[1].premium;
    expect(liveBattlePassChange(live, cfg, at)).toMatch(
      /live pass change: BP1/,
    );

    const future = structuredClone(cfg);
    future.passes[2].tiers[0].premium = future.passes[2].tiers[1].premium;
    expect(liveBattlePassChange(future, cfg, at)).toBeNull();

    const price = structuredClone(cfg);
    price.passes[2].prices.premium_rg = 1000;
    expect(liveBattlePassChange(price, cfg, at)).toMatch(/pass prices: BP2/);

    const rules = { ...structuredClone(cfg), grace_days: 3 };
    expect(liveBattlePassChange(rules, cfg, at)).toMatch(/pass rules/);
  });
});

describe('pass calendar (Rules #1, #11; Asia/Riyadh)', () => {
  it('a pass runs its Riyadh calendar month', () => {
    expect(monthStart('2027-01').toISOString()).toBe(
      '2026-12-31T21:00:00.000Z',
    );
    expect(monthEnd('2027-01').toISOString()).toBe('2027-01-31T21:00:00.000Z');
    expect(monthEnd('2026-12').toISOString()).toBe('2026-12-31T21:00:00.000Z');
  });

  it('active in its month, grace for 7 days after, then closed', () => {
    const w = passWindow(pass('BP1'), 7);
    expect(passPhase(w, new Date('2027-01-31T20:59:59Z'))).toBe('upcoming');
    expect(passPhase(w, new Date('2027-01-31T21:00:00Z'))).toBe('active');
    expect(passPhase(w, new Date('2027-02-28T20:59:59Z'))).toBe('active');
    expect(passPhase(w, new Date('2027-02-28T21:00:00Z'))).toBe('grace');
    expect(passPhase(w, new Date('2027-03-07T20:59:59Z'))).toBe('grace');
    expect(passPhase(w, new Date('2027-03-07T21:00:00Z'))).toBe('closed');
  });

  it('during the grace week the new pass is active and the ended one is in grace', () => {
    const r = resolvePasses(cfg, new Date('2027-03-03T09:00:00Z'));
    expect(r.active?.pass.id).toBe('BP2');
    expect(r.grace?.pass.id).toBe('BP1');
    expect(r.next).toBeNull();
  });

  it('before January 2027: no active pass, S1 is next', () => {
    const r = resolvePasses(cfg, new Date('2026-11-17T09:00:00Z'));
    expect(r.active).toBeNull();
    expect(r.grace).toBeNull();
    expect(r.next?.pass.id).toBe('S1');
  });

  it('days left round up', () => {
    const at = new Date('2027-01-11T21:00:00Z');
    expect(daysLeft(monthEnd('2027-01'), at)).toBe(20);
    expect(daysLeft(new Date(at.getTime() + 1), at)).toBe(1);
    expect(daysLeft(at, new Date(at.getTime() + 5))).toBe(0);
  });
});

describe('tiers and catch-up (Rules #3, #8, #9)', () => {
  it('tier = floor(BPXP / 100) + tiers bought, capped at 50', () => {
    expect(tierReached(0, 0, 100)).toBe(0);
    expect(tierReached(1250, 0, 100)).toBe(12);
    expect(tierReached(1250, 5, 100)).toBe(17);
    expect(tierReached(4990, 10, 100)).toBe(50);
  });

  it('YOU pill: BPXP into the tier; tier 50 shows 100/100', () => {
    expect(bpxpIntoTier(1250, 12, 100)).toBe(50);
    expect(bpxpIntoTier(5000, 50, 100)).toBe(100);
  });

  it('PRG-09 worked example: tier 12 → 38 tiers left = 1,900 RG', () => {
    expect(catchUpOptions(12, prices)).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 275 },
      { id: '10', tiers: 10, rg: 500 },
      { id: 'rest', tiers: 38, rg: 1900 },
    ]);
  });

  it('complete-the-pass is capped at 2,500 RG', () => {
    expect(catchUpOptions(0, prices).find((o) => o.id === 'rest')).toEqual({
      id: 'rest',
      tiers: 50,
      rg: 2500,
    });
  });

  it('packs larger than the tiers left are not offered; none at tier 50', () => {
    expect(catchUpOptions(46, prices).map((o) => o.id)).toEqual(['1', 'rest']);
    expect(catchUpOptions(50, prices)).toEqual([]);
  });
});

describe('Premium Plus (Rules #5a, #5b; Ashish 2026-11-19)', () => {
  it('1,450 RG = Premium + 10 tiers; bought separately 1,200 + 500 = 1,700, save 250', () => {
    expect(prices.premium_plus).toEqual({ rg: 1450, tiers: 10 });
    expect(premiumPlusOffer(12, false, prices)).toEqual({
      rg: 1450,
      tiers: 10,
      separate_rg: 1700,
      save_rg: 250,
    });
  });

  it('offered at tier 0–40 while Premium is not owned; never past 40 or with Premium', () => {
    expect(premiumPlusOffer(0, false, prices)).not.toBeNull();
    expect(premiumPlusOffer(40, false, prices)).not.toBeNull();
    expect(premiumPlusOffer(41, false, prices)).toBeNull();
    expect(premiumPlusOffer(12, true, prices)).toBeNull();
  });

  it('price and tier count are live-ops config (the tier limit follows the count)', () => {
    const p = { ...prices, premium_plus: { rg: 1300, tiers: 5 } };
    expect(premiumPlusOffer(45, false, p)).toEqual({
      rg: 1300,
      tiers: 5,
      separate_rg: 1475,
      save_rg: 175,
    });
    expect(premiumPlusOffer(46, false, p)).toBeNull();
  });

  it('a stored pass without premium_plus reads the GDD default', () => {
    const raw = structuredClone(cfg) as unknown as {
      passes: { prices: Record<string, unknown> }[];
    };
    delete raw.passes[0].prices.premium_plus;
    expect(battlePassesSchema.parse(raw).passes[0].prices.premium_plus).toEqual(
      {
        rg: 1450,
        tiers: 10,
      },
    );
  });
});

describe('claims', () => {
  const p = pass('BP1');

  it('free: reached, has a reward, not claimed', () => {
    const blank = p.tiers.find((t) => !t.free)!.tier;
    const got = claimableTiers(p, 'free', 10, false, []);
    expect(got.every((t) => t <= 10)).toBe(true);
    expect(got).not.toContain(blank <= 10 ? blank : -1);
    const claimed = claimableTiers(p, 'free', 10, false, [got[0]]);
    expect(claimed).not.toContain(got[0]);
  });

  it('premium only with Premium', () => {
    expect(claimableTiers(p, 'premium', 10, false, [])).toEqual([]);
    expect(claimableTiers(p, 'premium', 10, true, [])).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it('Rename Cards stack; everything else is owned once', () => {
    expect(isConsumable('RNC-001')).toBe(true);
    expect(isConsumable('DEC-051')).toBe(false);
  });
});
