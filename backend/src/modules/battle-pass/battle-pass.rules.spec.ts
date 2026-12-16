import {
  BATTLE_PASSES_DEFAULTS,
  BP_CATEGORIES,
  BP_RESERVE_ITEMS,
  BP_TIER_BPXP,
  BP_TIERS,
  battlePassCarIssues,
  battlePassesSchema,
  isPlaceholderCode,
  liveBattlePassChange,
  newBattlePassCarIssues,
  passContentIssues,
  placeholderCode,
  slotCategory,
} from '../config/keys/battle-passes.schema';
import {
  bpxpIntoTier,
  catchUpClosed,
  catchUpOptions,
  catchUpPrice,
  catchUpSpent,
  chapterRevealsBetween,
  chaptersDone,
  claimableTiers,
  dayOneBuyoutRg,
  daysLeft,
  isChapterEnd,
  isConsumable,
  livePasses,
  maxTiersBought,
  monthEnd,
  monthStart,
  passPhase,
  passWindow,
  placeholdersAllowed,
  premiumPlusOffer,
  purchasePayout,
  resolvePasses,
  tierReached,
  unmappedPlaceholders,
} from './battle-pass.rules';
import { withS1Placeholders } from './testing/s1-placeholders';
import { catalogItem } from '../catalog/catalog.data';

const cfg = BATTLE_PASSES_DEFAULTS;
/** BF30: the config with S1 on its placeholder ids (before bf30S1FinalIds). */
const phCfg = withS1Placeholders(cfg);
const pass = (id: string) => cfg.passes.find((p) => p.id === id)!;
const prices = pass('BP1').prices;
const issuesOf = (c: unknown) => {
  const r = battlePassesSchema.safeParse(c);
  return r.success ? '' : r.error.issues.map((i) => i.message).join(' | ');
};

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

describe('battle_passes seed (Battle Pass, BF30: GDD 2026-11-27)', () => {
  it('has S1 (Jan 2027), BP1 (Feb 2027), BP2 (Mar 2027) with 30 tiers × 170 BPXP and a 7-day grace', () => {
    expect(cfg.tier_bpxp).toBe(170);
    expect(cfg.tier_bpxp).toBe(BP_TIER_BPXP);
    expect(BP_TIERS).toBe(30);
    expect(cfg.grace_days).toBe(7);
    expect(cfg.passes.map((p) => [p.id, p.month])).toEqual([
      ['S1', '2027-01'],
      ['BP1', '2027-02'],
      ['BP2', '2027-03'],
    ]);
    for (const p of cfg.passes) expect(p.tiers).toHaveLength(30);
  });

  it('free track: 20 rewards and 10 blank tiers; premium: 30 rewards (Rules #18, Overview #3)', () => {
    for (const p of cfg.passes) {
      expect(p.tiers.filter((t) => t.free).length).toBe(20);
      expect(p.tiers.filter((t) => !t.free).length).toBe(10);
      expect(p.tiers.every((t) => Boolean(t.premium))).toBe(true);
    }
  });

  it('5 chapters of 6 tiers; the reveal tiers are 6 / 12 / 18 / 24 / 30 (Rules #20)', () => {
    for (const p of cfg.passes) {
      expect(p.chapters.map((c) => [c.from, c.to])).toEqual([
        [1, 6],
        [7, 12],
        [13, 18],
        [19, 24],
        [25, 30],
      ]);
      // Each chapter ends on a free + premium reward pair.
      for (const c of p.chapters) {
        expect(p.tiers[c.to - 1].free).not.toBeNull();
        expect(p.tiers[c.to - 1].premium).toBeTruthy();
      }
    }
    expect(pass('BP1').chapters.map((c) => c.name.en)).toEqual([
      'The Challenger',
      'The Royal Circuit',
      "The Sultan's Test",
      'Blood Of The Dunes',
      'The Crown',
    ]);
    const ends = Array.from({ length: 30 }, (_, i) => i + 1).filter(
      isChapterEnd,
    );
    expect(ends).toEqual([6, 12, 18, 24, 30]);
    expect([0, 5, 6, 17, 18, 30, 31].map(chaptersDone)).toEqual([
      0, 0, 1, 2, 3, 5, 5,
    ]);
    expect(chapterRevealsBetween(5, 13)).toEqual([6, 12]);
    expect(chapterRevealsBetween(6, 11)).toEqual([]);
  });

  it('free milestones T3 Rare car, T16 Rename Card, T20 outfit, T30 Legendary underglow (Rules #21, #22)', () => {
    for (const id of ['BP1', 'BP2']) {
      const t = pass(id).tiers;
      expect(t[2].free).toMatch(/^CAR-/);
      expect(t[15].free).toBe('RNC-001');
      expect(t[19].free).toMatch(/^CHR-/);
      expect(t[29].free).toMatch(/^UGL-/);
    }
    expect(pass('BP1').tiers.map((t) => t.free)[29]).toBe('UGL-024');
    expect(pass('BP2').tiers.map((t) => t.free)[29]).toBe('UGL-026');
  });

  it('premium milestones T1 Legendary car, T6 Title, T12 Exhaust, T18 Horn, T24 Engine, T29 outfit, T30 Royal trail (Rules #20)', () => {
    const want = {
      1: 'CAR',
      6: 'TTL',
      12: 'EXH',
      18: 'HRN',
      24: 'ENG',
      29: 'CHR',
      30: 'TRL',
    };
    for (const p of cfg.passes) {
      for (const [tier, cat] of Object.entries(want)) {
        expect(slotCategory(p, p.tiers[Number(tier) - 1].premium)).toBe(cat);
      }
    }
    expect(pass('BP1').tiers[29].premium).toBe('TRL-019');
    expect(pass('BP2').tiers[0].premium).toBe('CAR-032');
  });

  it('prices: Premium 1,200 RG; Plus 1,250 RG / 5 tiers; catch-up 60 / 275, rest 50 per tier capped at 1,500; no 10-tier pack (Rules #5, #5a, #8)', () => {
    for (const p of cfg.passes) {
      expect(p.prices).toEqual({
        premium_rg: 1200,
        catch_up: {
          one_rg: 60,
          five_rg: 275,
          per_tier_rg: 50,
          cap_rg: 1500,
        },
        premium_plus: { rg: 1250, tiers: 5 },
      });
      expect('ten_rg' in p.prices.catch_up).toBe(false);
    }
    // A stored 10-tier pack is refused (the BF30 migration removes it).
    const ten = structuredClone(cfg) as unknown as {
      passes: { prices: { catch_up: Record<string, number> } }[];
    };
    ten.passes[0].prices.catch_up.ten_rg = 500;
    expect(battlePassesSchema.safeParse(ten).success).toBe(false);
  });

  it('no RC, XP or currency in any reward: every code is a catalog item or a pass placeholder (Rules #7)', () => {
    const codes = cfg.passes.flatMap((p) =>
      p.tiers.flatMap((t) => [t.free, t.premium]).filter(Boolean),
    ) as string[];
    expect(codes.some((c) => /^(RC|RG|XP)/.test(c))).toBe(false);
    expect(
      codes.every((c) => isPlaceholderCode(c) || /^[A-Z]{3}-\d{3}$/.test(c)),
    ).toBe(true);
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

  it('S1 Sandstorm Trial: sold like any pass, its own items (final ids, S1 Test Pass Tiers), RNC-001 on free T16, title "Sandstorm Challenger" (Rule 2)', () => {
    const s1 = pass('S1');
    expect(s1.name.en).toBe('Sandstorm Trial');
    expect(s1.test_rewards).toBe(false);
    expect(s1.prices).toEqual(pass('BP1').prices);
    expect(s1.tiers[0].premium).toBe('CAR-034');
    expect(s1.tiers[2].free).toBe('CAR-035');
    expect(s1.tiers[0].free).toBeNull();
    expect(s1.tiers[15].free).toBe('RNC-001');
    expect(s1.placeholders).toEqual({});
    expect(catalogItem(s1.tiers[5].premium)).toMatchObject({
      code: 'TTL-051',
      name: '"Sandstorm Challenger" Title',
      rarity: 'epic',
      artTemp: true,
      artFrom: 'TTL-012',
    });
    // 49 Sandstorm recolours (Smit), each on BP1's slot with BP1's category,
    // on the BP1 item's art until its own lands (Maulik §91.3).
    let n = 0;
    s1.tiers.forEach((t, i) => {
      for (const track of ['free', 'premium'] as const) {
        const code = t[track];
        const bp1 = pass('BP1').tiers[i][track];
        if (!code || code === 'RNC-001') continue;
        n += 1;
        expect(catalogItem(code)?.artFrom).toBe(bp1);
        expect(code.slice(0, 3)).toBe(bp1!.slice(0, 3));
      }
    });
    expect(n).toBe(49);
    expect(battlePassesSchema.safeParse(cfg).success).toBe(true);
    // the placeholder layout before the final ids was valid too
    expect(phCfg.passes[0].tiers[0].premium).toBe('S1-01P');
    expect(battlePassesSchema.safeParse(phCfg).success).toBe(true);
  });

  it('a placeholder id fits only its own slot and needs its entry', () => {
    const moved = structuredClone(phCfg);
    const s1 = moved.passes.find((p) => p.id === 'S1')!;
    s1.tiers[1].premium = 'S1-01P';
    expect(issuesOf(moved)).toMatch(
      /not this slot's placeholder id \(S1-02P\)/,
    );

    const other = structuredClone(phCfg);
    other.passes.find((p) => p.id === 'BP2')!.tiers[1].premium = 'S1-02P';
    expect(issuesOf(other)).toMatch(/BP2-02P/);

    const missing = structuredClone(phCfg);
    delete missing.passes.find((p) => p.id === 'S1')!.placeholders['S1-02P'];
    expect(issuesOf(missing)).toMatch(/S1-02P: add its name/);

    const badCat = structuredClone(phCfg);
    badCat.passes.find((p) => p.id === 'S1')!.placeholders['S1-02P'].category =
      'RNC';
    expect(issuesOf(badCat)).toMatch(/not a Battle Pass item category/);
  });

  it('no reused item id: a pass has its own items, each once; reserves are never released (Rules #14, Open Items #6)', () => {
    // BP2 reusing a BP1 item: refused; the Rename Card (free T16) is exempt.
    const reuse = structuredClone(cfg);
    const bp2 = reuse.passes.find((p) => p.id === 'BP2')!;
    bp2.tiers[1].premium = pass('BP1').tiers[1].premium;
    expect(issuesOf(reuse)).toMatch(/already a reward of BP1/);
    expect(pass('BP1').tiers[15].free).toBe('RNC-001');
    expect(pass('BP2').tiers[15].free).toBe('RNC-001');

    // The same item twice in one pass: refused.
    const twice = structuredClone(cfg);
    const bp1 = twice.passes.find((p) => p.id === 'BP1')!;
    bp1.tiers[9].premium = bp1.tiers[3].premium; // UGL-007 on T4 and T10
    expect(issuesOf(twice)).toMatch(/Rule 14: UGL-007 is already on T4/);

    // A cut item (reserve) put back in a pass: refused.
    expect(BP_RESERVE_ITEMS.size).toBe(96); // 16 + 16 earlier, 32 + 32 with the 30-tier pass
    for (const p of cfg.passes) {
      for (const t of p.tiers) {
        expect(BP_RESERVE_ITEMS.has(t.premium)).toBe(false);
        if (t.free) expect(BP_RESERVE_ITEMS.has(t.free)).toBe(false);
      }
    }
    const reserve = structuredClone(cfg);
    reserve.passes.find((p) => p.id === 'BP1')!.tiers[1].premium = 'EXH-008';
    expect(issuesOf(reserve)).toMatch(/EXH-008 is a reserve item/);

    // Placeholder ids are unique across passes.
    const ids = cfg.passes.flatMap((p) => Object.keys(p.placeholders));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('mix limits: Drift Trails ≤ 3, Rims ≤ 2, no category twice in a tier or within 2 tiers on a track (Rules #20, #22)', () => {
    for (const p of cfg.passes) expect(passContentIssues(p)).toEqual([]);
    for (const p of phCfg.passes) expect(passContentIssues(p)).toEqual([]);

    // A 4th Drift Trail (S1 premium T7 as a trail).
    const trails = structuredClone(phCfg);
    const t4 = trails.passes.find((p) => p.id === 'S1')!;
    t4.placeholders['S1-07P'] = {
      ...t4.placeholders['S1-07P'],
      category: 'TRL',
    };
    expect(issuesOf(trails)).toMatch(/Rule 22: 4 Drift Trails; at most 3/);

    const rims = structuredClone(phCfg);
    const r3 = rims.passes.find((p) => p.id === 'S1')!;
    r3.placeholders['S1-07P'] = {
      ...r3.placeholders['S1-07P'],
      category: 'RIM',
    };
    expect(issuesOf(rims)).toMatch(/Rule 22: 3 standalone Rims; at most 2/);

    // Same category in one tier (free + premium decals on T6).
    const tier = structuredClone(phCfg);
    const s1t = tier.passes.find((p) => p.id === 'S1')!;
    s1t.placeholders['S1-06P'] = {
      ...s1t.placeholders['S1-06P'],
      category: 'DEC',
    };
    expect(issuesOf(tier)).toMatch(/Rule 20: DEC on T6 free and T6 premium/);

    // Same category 2 tiers apart on one track (premium decals T3 and T5).
    const near = structuredClone(phCfg);
    const s1n = near.passes.find((p) => p.id === 'S1')!;
    s1n.placeholders['S1-05P'] = {
      ...s1n.placeholders['S1-05P'],
      category: 'DEC',
    };
    expect(issuesOf(near)).toMatch(/Rule 20: DEC on T3 premium and T5 premium/);

    // 3 tiers apart is fine (premium decals T3 / T8 in the GDD layout).
    const gap = structuredClone(phCfg);
    const s1g = gap.passes.find((p) => p.id === 'S1')!;
    s1g.placeholders['S1-02P'] = {
      ...s1g.placeholders['S1-02P'],
      category: 'PHO',
      stand_in: null,
    };
    expect(battlePassesSchema.safeParse(gap).success).toBe(true);
  });

  it('never Plate Numbers, Rank Badges, RC or XP: only Battle Pass categories (Rules #19, #22)', () => {
    expect(BP_CATEGORIES.has('RNC')).toBe(true);
    for (const banned of ['PLT', 'BDG', 'EMO', 'STP', 'MDL']) {
      expect(BP_CATEGORIES.has(banned)).toBe(false);
    }
    const model = structuredClone(cfg);
    model.passes.find((p) => p.id === 'BP1')!.tiers[1].premium = 'MDL-001';
    expect(issuesOf(model)).toMatch(/MDL is not a Battle Pass item category/);
  });

  it('chapters are none or exactly 5 × 6 (Rules #20)', () => {
    const bad = structuredClone(cfg);
    bad.passes[0].chapters[0].to = 7;
    bad.passes[0].chapters[1].from = 8;
    expect(issuesOf(bad)).toMatch(/5 chapters of 6 tiers/);
    const none = structuredClone(cfg);
    none.passes[0].chapters = [];
    expect(battlePassesSchema.safeParse(none).success).toBe(true);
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

  it('before January 2027: no active pass, S1 is next; S1 is on sale from 1 Jan 2027 00:00 Riyadh', () => {
    const r = resolvePasses(cfg, new Date('2026-11-17T09:00:00Z'));
    expect(r.active).toBeNull();
    expect(r.grace).toBeNull();
    expect(r.next?.pass.id).toBe('S1');
    const jan1 = resolvePasses(cfg, new Date('2026-12-31T21:00:00Z'));
    expect(jan1.active?.pass.id).toBe('S1');
  });

  it('BF30 guard (Maulik §81.2): S1 with unmapped placeholders is held from 1 Jan; BP1 / BP2 are not', () => {
    // the seed is mapped (final ids): nothing held
    expect(unmappedPlaceholders(pass('S1'))).toEqual([]);
    expect(
      livePasses(cfg, new Date('2027-01-10T09:00:00Z'), false).active?.pass.id,
    ).toBe('S1');
    const s1 = phCfg.passes.find((p) => p.id === 'S1')!;
    expect(unmappedPlaceholders(s1)).toHaveLength(49);
    expect(unmappedPlaceholders(s1)).toContain('S1-03F');
    for (const id of ['BP1', 'BP2'])
      expect(
        unmappedPlaceholders(cfg.passes.find((p) => p.id === id)!),
      ).toEqual([]);
    const jan = new Date('2027-01-10T09:00:00Z');
    const held = livePasses(phCfg, jan, false);
    expect([held.active, held.grace]).toEqual([null, null]);
    expect(held.held.map((w) => w.pass.id)).toEqual(['S1']);
    expect(held.next?.pass.id).toBe('BP1');
    expect(livePasses(phCfg, jan, true).active?.pass.id).toBe('S1');
    // S1 grace week (early Feb): held too; BP1 is live
    const feb = livePasses(phCfg, new Date('2027-02-03T09:00:00Z'), false);
    expect([feb.active?.pass.id, feb.grace]).toEqual(['BP1', null]);
    // before 1 Jan nothing is held: S1 previews as next
    expect(
      livePasses(phCfg, new Date('2026-12-10T09:00:00Z'), false),
    ).toMatchObject({ held: [], next: { pass: { id: 'S1' } } });
  });

  it('BF30 guard: placeholders go live only on a dev server that opts in, never in production', () => {
    expect(placeholdersAllowed({})).toBe(false);
    expect(
      placeholdersAllowed({
        BATTLE_PASS_ALLOW_PLACEHOLDERS: 'true',
        NODE_ENV: 'development',
      }),
    ).toBe(true);
    expect(
      placeholdersAllowed({
        BATTLE_PASS_ALLOW_PLACEHOLDERS: 'true',
        NODE_ENV: 'production',
      }),
    ).toBe(false);
    expect(
      placeholdersAllowed({
        BATTLE_PASS_ALLOW_PLACEHOLDERS: '1',
        NODE_ENV: 'development',
      }),
    ).toBe(false);
  });

  it('days left round up', () => {
    const at = new Date('2027-01-11T21:00:00Z');
    expect(daysLeft(monthEnd('2027-01'), at)).toBe(20);
    expect(daysLeft(new Date(at.getTime() + 1), at)).toBe(1);
    expect(daysLeft(at, new Date(at.getTime() + 5))).toBe(0);
  });
});

describe('tiers and catch-up (Rules #3, #8, #9; BF30)', () => {
  it('tier maths at 0 / 170 / 5,100 BPXP: tier = floor(BPXP / 170) + tiers bought, capped at 30', () => {
    expect(tierReached(0, 0, 170)).toBe(0);
    expect(tierReached(169, 0, 170)).toBe(0);
    expect(tierReached(170, 0, 170)).toBe(1);
    expect(tierReached(5_099, 0, 170)).toBe(29);
    expect(tierReached(5_100, 0, 170)).toBe(30);
    expect(tierReached(6_500, 0, 170)).toBe(30);
    expect(tierReached(2_040, 5, 170)).toBe(17);
    expect(tierReached(4_930, 10, 170)).toBe(30);
    expect(maxTiersBought(0, 170)).toBe(30);
    expect(maxTiersBought(5_100, 170)).toBe(0);
    // The GDD sheets' cumulative BPXP column: tier × 170.
    expect(30 * cfg.tier_bpxp).toBe(5_100);
  });

  it('YOU pill: BPXP into the tier; tier 30 shows 170/170', () => {
    expect(bpxpIntoTier(0, 0, 170)).toBe(0);
    expect(bpxpIntoTier(170, 1, 170)).toBe(0);
    expect(bpxpIntoTier(2_100, 12, 170)).toBe(60);
    expect(bpxpIntoTier(5_100, 30, 170)).toBe(170);
  });

  it('PRG-09 at tier 12: 1 tier 60, 5 tiers 275, the 18 left = 900 RG; no 10-tier pack', () => {
    expect(catchUpOptions(12, prices)).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 275 },
      { id: 'rest', tiers: 18, rg: 900 },
    ]);
    for (let t = 0; t <= 30; t++) {
      expect(catchUpOptions(t, prices).map((o) => o.id)).not.toContain('10');
    }
    expect(catchUpPrice(10, prices)).toBe(500); // 10 tiers = per tier, no pack price
  });

  it('complete-the-pass is capped at 1,500 RG; the full day-one buyout is 2,700 RG', () => {
    expect(catchUpOptions(0, prices).find((o) => o.id === 'rest')).toEqual({
      id: 'rest',
      tiers: 30,
      rg: 1500,
    });
    expect(catchUpPrice(30, prices)).toBe(1500);
    expect(catchUpOptions(1, prices).at(-1)).toEqual({
      id: 'rest',
      tiers: 29,
      rg: 1450,
    });
    expect(dayOneBuyoutRg(prices)).toBe(2_700);
    // Premium Plus then the rest stays under it: 1,250 + 25 × 50 = 2,500.
    expect(prices.premium_plus.rg + catchUpOptions(5, prices).at(-1)!.rg).toBe(
      2_500,
    );
  });

  it('Rules #8 (Ashish BF30 answer 3): total catch-up spend per pass capped at 1,500; a pack past it is priced down to what is left; closed once reached (Ashish §60)', () => {
    // 1-tier packs only: 25 × 60 = 1,500 at tier 25
    const ones = Array.from({ length: 25 }, () => ({
      kind: 'catch_up',
      rg: 60,
    }));
    expect(catchUpSpent(ones, 1_200)).toBe(1_500);
    // at the cap: closed; the options keep list prices for the disabled rows only
    expect(catchUpClosed(prices, 1_500)).toBe(true);
    expect(catchUpClosed(prices, 1_499)).toBe(false);
    expect(catchUpOptions(25, prices, 1_500)).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 275 },
      { id: 'rest', tiers: 5, rg: 250 },
    ]);
    // 1,470 spent: 30 left, every pack priced down to 30
    expect(catchUpOptions(20, prices, 1_470)).toEqual([
      { id: '1', tiers: 1, rg: 30 },
      { id: '5', tiers: 5, rg: 30 },
      { id: 'rest', tiers: 10, rg: 30 },
    ]);
    // under the cap with room: list prices
    expect(catchUpOptions(10, prices, 600)).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 275 },
      { id: 'rest', tiers: 20, rg: 900 },
    ]);
    // rest after 1,000 spent: 20 × 50 = 1,000 → 500 left
    expect(catchUpOptions(10, prices, 1_000).at(-1)).toEqual({
      id: 'rest',
      tiers: 20,
      rg: 500,
    });
    // catch-up + Plus's tier part (1,250 − 1,200 = 50) count; Premium and 0-RG dev grants don't
    expect(
      catchUpSpent(
        [
          { kind: 'premium', rg: 1_200 },
          { kind: 'premium_plus', rg: 1_250 },
          { kind: 'catch_up', rg: 275 },
          { kind: 'catch_up', rg: 0 },
        ],
        1_200,
      ),
    ).toBe(325);
    // Premium + any catch-up path ≤ 2,700
    let spent = 0;
    for (let t = 0; t < 30 && !catchUpClosed(prices, spent); t++)
      spent += catchUpOptions(t, prices, spent)[0].rg;
    expect(prices.premium_rg + spent).toBe(2_700);
  });

  it('Maulik §82.1: every catch-up price = max(0, min(list, 1,500 − spent)) at 0 / 1,450 / 1,500 spent; no pack mix passes 1,500', () => {
    // 0 spent: list prices
    expect(catchUpOptions(0, prices, 0)).toEqual([
      { id: '1', tiers: 1, rg: 60 },
      { id: '5', tiers: 5, rg: 275 },
      { id: 'rest', tiers: 30, rg: 1_500 },
    ]);
    // 1,450 spent: every pack costs the 50 left (§82 example: a 1-tier pack = 50)
    expect(catchUpOptions(10, prices, 1_450)).toEqual([
      { id: '1', tiers: 1, rg: 50 },
      { id: '5', tiers: 5, rg: 50 },
      { id: 'rest', tiers: 20, rg: 50 },
    ]);
    expect(catchUpClosed(prices, 1_450)).toBe(false);
    // 1,500 spent (and above): closed, nothing sold (Ashish §60 replaces §82's "0 RG")
    for (const spent of [1_500, 1_600])
      expect(catchUpClosed(prices, spent)).toBe(true);
    // pack mixes: buy until tier 30, the total never passes 1,500
    const mixes: ('1' | '5' | 'rest')[][] = [
      ['5'],
      ['1'],
      ['5', '1'],
      ['1', '1', '5'],
      ['5', '5', 'rest'],
      ['1', 'rest'],
      ['rest'],
    ];
    for (const mix of mixes) {
      for (const startSpent of [0, 50]) {
        let tier = 0;
        let spent = startSpent; // 50 = Premium Plus's tier part (Ashish Q5)
        for (let i = 0; tier < 30 && !catchUpClosed(prices, spent); i++) {
          const opts = catchUpOptions(tier, prices, spent);
          const want = mix[i % mix.length];
          const o = opts.find((x) => x.id === want) ?? opts[0];
          expect(o.rg).toBe(
            Math.max(
              0,
              Math.min(
                o.id === '1'
                  ? 60
                  : o.id === '5'
                    ? 275
                    : Math.min(1_500, o.tiers * 50),
                1_500 - spent,
              ),
            ),
          );
          spent += o.rg;
          tier += o.tiers;
          expect(spent).toBeLessThanOrEqual(1_500);
        }
        // tier 30 reached, or the cap reached and the rest must be earned
        expect(tier === 30 || spent === 1_500).toBe(true);
      }
    }
  });

  it('Ashish BF30 Q5: Premium Plus counts its 50 RG toward the cap; max 2,700 on every path', () => {
    const P = prices.premium_rg;
    // path 1: Premium 1,200 + catch-up 1,500 (single tiers)
    let spent = 0;
    for (let t = 0; t < 30 && !catchUpClosed(prices, spent); t++)
      spent += catchUpOptions(t, prices, spent)[0].rg;
    expect(P + spent).toBe(2_700);
    // path 2: Plus 1,250 at tier 0 (50 toward the cap) + single tiers → 1,450 more
    const plus = premiumPlusOffer(0, false, prices, 0)!;
    expect(plus.rg).toBe(1_250);
    let after = catchUpSpent([{ kind: 'premium_plus', rg: plus.rg }], P);
    expect(after).toBe(50);
    let more = 0;
    for (let t = 5; t < 30 && !catchUpClosed(prices, after); t++) {
      const rg = catchUpOptions(t, prices, after)[0].rg;
      more += rg;
      after += rg;
    }
    expect(more).toBe(1_450);
    expect(plus.rg + more).toBe(2_700);
    // priced down after Plus: 24 single tiers (1,440) + Plus's 50 → 10 left
    expect(catchUpOptions(29, prices, 50 + 1_440)).toEqual([
      { id: '1', tiers: 1, rg: 10 },
      { id: 'rest', tiers: 1, rg: 10 },
    ]);
    // Plus then complete-the-rest at tier 5: 25 × 50 = 1,250 (under the 1,450 left)
    expect(catchUpOptions(5, prices, 50).at(-1)!.rg).toBe(1_250);
    // Ashish BF30 Q1: Plus is hidden once less than its 50 RG is left of the cap (never priced down)
    expect(premiumPlusOffer(20, false, prices, 1_450)).toMatchObject({
      rg: 1_250,
      separate_rg: 1_250,
      save_rg: 0,
    });
    expect(premiumPlusOffer(20, false, prices, 1_451)).toBeNull();
    expect(premiumPlusOffer(20, false, prices, 1_470)).toBeNull();
    expect(premiumPlusOffer(20, false, prices, 1_500)).toBeNull();
    // under the cap with room: list price and saving
    expect(premiumPlusOffer(10, false, prices, 300)).toMatchObject({
      rg: 1_250,
      separate_rg: 1_475,
      save_rg: 225,
    });
    // the day-one buyout is still 2,700
    expect(dayOneBuyoutRg(prices)).toBe(2_700);
  });

  it('packs larger than the tiers left are not offered; none at tier 30', () => {
    expect(catchUpOptions(26, prices).map((o) => o.id)).toEqual(['1', 'rest']);
    expect(catchUpOptions(25, prices).map((o) => o.id)).toEqual([
      '1',
      '5',
      'rest',
    ]);
    expect(catchUpOptions(30, prices)).toEqual([]);
  });
});

describe('Premium Plus (Rules #5a, #5b; BF30)', () => {
  it('1,250 RG = Premium + 5 tiers; bought separately 1,200 + 275 = 1,475, save 225 (15 %)', () => {
    expect(prices.premium_plus).toEqual({ rg: 1250, tiers: 5 });
    expect(premiumPlusOffer(12, false, prices)).toEqual({
      rg: 1250,
      tiers: 5,
      separate_rg: 1475,
      save_rg: 225,
    });
  });

  it('shown at T25, hidden at T26 and once Premium is owned', () => {
    expect(premiumPlusOffer(0, false, prices)).not.toBeNull();
    expect(premiumPlusOffer(25, false, prices)).not.toBeNull();
    expect(premiumPlusOffer(26, false, prices)).toBeNull();
    expect(premiumPlusOffer(27, false, prices)).toBeNull(); // PRG-08f: tier 27, Premium only
    expect(premiumPlusOffer(30, false, prices)).toBeNull();
    expect(premiumPlusOffer(12, true, prices)).toBeNull();
    expect(premiumPlusOffer(25, true, prices)).toBeNull();
  });

  it('price and tier count are live-ops config (the tier limit follows the count)', () => {
    const p = { ...prices, premium_plus: { rg: 1300, tiers: 10 } };
    expect(premiumPlusOffer(20, false, p)).toEqual({
      rg: 1300,
      tiers: 10,
      separate_rg: 1700,
      save_rg: 400,
    });
    expect(premiumPlusOffer(21, false, p)).toBeNull();
  });

  it('a stored pass without premium_plus reads the GDD default', () => {
    const raw = structuredClone(cfg) as unknown as {
      passes: { prices: Record<string, unknown> }[];
    };
    delete raw.passes[0].prices.premium_plus;
    expect(battlePassesSchema.parse(raw).passes[0].prices.premium_plus).toEqual(
      {
        rg: 1250,
        tiers: 5,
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

describe('Rule 15: cars per pass (BF68 item 6)', () => {
  /** A copy of BP1 with one tier slot replaced. */
  const withSlot = (tier: number, track: 'free' | 'premium', code: string) => {
    const p = structuredClone(pass('BP1'));
    p.tiers.find((t) => t.tier === tier)![track] = code;
    return p;
  };

  it('the shipped passes follow it (1 Free Rare, 1 Premium Legendary)', () => {
    expect(battlePassCarIssues(cfg.passes)).toEqual([]);
    expect(battlePassCarIssues(phCfg.passes)).toEqual([]);
  });

  it('a second Free car is refused, a Free car that is not Rare too', () => {
    const two = battlePassCarIssues([withSlot(28, 'free', 'CAR-004')]);
    expect(two.map((i) => i.message)).toEqual([
      'Rule 15: pass BP1 has 2 cars on the Free track; at most 1',
    ]);
    const epic = battlePassCarIssues([withSlot(28, 'free', 'CAR-003')]);
    expect(epic.map((i) => i.message)).toContain(
      'Rule 15: pass BP1 T28 Free: CAR-003 is epic; the Free car is Rare',
    );
  });

  it('a second Premium car is refused, a Premium car that is not Legendary too (Royal never)', () => {
    expect(
      battlePassCarIssues([withSlot(28, 'premium', 'CAR-010')]).map(
        (i) => i.message,
      ),
    ).toEqual(['Rule 15: pass BP1 has 2 cars on the Premium track; at most 1']);
    expect(
      battlePassCarIssues([withSlot(1, 'premium', 'CAR-026')]).map(
        (i) => i.message,
      ),
    ).toEqual([
      'Rule 15: pass BP1 T1 Premium: CAR-026 is royal; the Premium car is Legendary',
    ]);
  });

  it('a car whose rarity is not known is refused', () => {
    expect(
      battlePassCarIssues([withSlot(28, 'free', 'CAR-999')]).map(
        (i) => i.message,
      ),
    ).toContain('Rule 15: pass BP1 has 2 cars on the Free track; at most 1');
    expect(
      battlePassCarIssues([withSlot(3, 'free', 'CAR-999')]).map(
        (i) => i.message,
      ),
    ).toEqual([
      'Rule 15: pass BP1 T3 Free: CAR-999 has no known rarity; the Free car is Rare',
    ]);
  });

  it('a placeholder car counts by its own rarity; a test_rewards pass is skipped', () => {
    const ph = structuredClone(phCfg.passes.find((p) => p.id === 'S1')!);
    expect(battlePassCarIssues([ph])).toEqual([]);
    const test = withSlot(28, 'free', 'CAR-004');
    test.test_rewards = true;
    expect(battlePassCarIssues([test])).toEqual([]);
  });

  it('only what a change ADDS counts: an old pass with 2 cars still loads and can be edited', () => {
    const old = withSlot(28, 'free', 'CAR-004');
    const stored = { ...cfg, passes: [old] };
    // It still parses (the rule is not in the schema), so it opens and loads.
    expect(battlePassesSchema.safeParse(stored).success).toBe(true);
    // The same payload against itself adds nothing.
    expect(newBattlePassCarIssues([old], [old])).toEqual([]);
    // A fresh violation on top of it does.
    const worse = structuredClone(old);
    worse.tiers.find((t) => t.tier === 28)!.premium = 'CAR-010';
    expect(
      newBattlePassCarIssues([worse], [old]).map((i) => i.message),
    ).toEqual(['Rule 15: pass BP1 has 2 cars on the Premium track; at most 1']);
  });
});
