import type {
  BattlePassDef,
  BattlePassesConfig,
  BattlePassPrices,
} from '@/modules/config/keys/battle-passes.schema';
import {
  BP_CHAPTER_SIZE,
  BP_TIERS,
  isPlaceholderCode,
} from '@/modules/config/keys/battle-passes.schema';

/**
 * Battle Pass engine rules (Battle Pass Rules #1–#14; 30 tiers since BF30), pure so specs and
 * the service share them. Months and days are Asia/Riyadh (UTC+3, no DST).
 */

const RIYADH_OFFSET = '+03:00';
const DAY_MS = 86_400_000;

export type PassTrack = 'free' | 'premium';

/** First instant of a `YYYY-MM` month in Riyadh. */
export function monthStart(month: string): Date {
  return new Date(`${month}-01T00:00:00${RIYADH_OFFSET}`);
}

/** First instant of the month after `YYYY-MM` (= the pass end, exclusive). */
export function monthEnd(month: string): Date {
  const [y, m] = month.split('-').map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return monthStart(`${ny}-${String(nm).padStart(2, '0')}`);
}

export type PassWindow = {
  pass: BattlePassDef;
  start: Date;
  /** Exclusive: the first instant of the next month. */
  end: Date;
  /** Exclusive: the end of the grace week (Rules #11). */
  graceEnd: Date;
};

export function passWindow(pass: BattlePassDef, graceDays: number): PassWindow {
  const start = monthStart(pass.month);
  const end = monthEnd(pass.month);
  return {
    pass,
    start,
    end,
    graceEnd: new Date(end.getTime() + graceDays * DAY_MS),
  };
}

export type PassPhase = 'active' | 'grace' | 'closed' | 'upcoming';

export function passPhase(w: PassWindow, at: Date): PassPhase {
  const t = at.getTime();
  if (t < w.start.getTime()) return 'upcoming';
  if (t < w.end.getTime()) return 'active';
  if (t < w.graceEnd.getTime()) return 'grace';
  return 'closed';
}

/** The pass of the current month, the ended pass in its grace week, and the next pass. */
export function resolvePasses(
  config: BattlePassesConfig,
  at: Date,
): {
  active: PassWindow | null;
  grace: PassWindow | null;
  next: PassWindow | null;
} {
  const windows = config.passes
    .map((p) => passWindow(p, config.grace_days))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const active = windows.find((w) => passPhase(w, at) === 'active') ?? null;
  const grace =
    windows
      .filter((w) => passPhase(w, at) === 'grace')
      .sort((a, b) => b.end.getTime() - a.end.getTime())[0] ?? null;
  const next = windows.find((w) => passPhase(w, at) === 'upcoming') ?? null;
  return { active, grace, next };
}

/**
 * BF30 guard (Maulik §81.2): the tier slots of a pass that still hold a
 * placeholder id (`S1-03F`), i.e. not yet mapped to the final catalog id.
 * Placeholder ids never become catalog ids (catalog ids are permanent).
 */
export function unmappedPlaceholders(pass: BattlePassDef): string[] {
  const out: string[] = [];
  for (const t of pass.tiers) {
    if (t.free && isPlaceholderCode(t.free)) out.push(t.free);
    if (isPlaceholderCode(t.premium)) out.push(t.premium);
  }
  return out;
}

/**
 * A pass with unmapped placeholders may go live / be sold only on a dev
 * server that opts in with `BATTLE_PASS_ALLOW_PLACEHOLDERS=true` (S1
 * playtests; those test grants are rewritten by a dev migration when the
 * mapping lands). Never in production.
 */
export function placeholdersAllowed(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env.NODE_ENV !== 'production' &&
    env.BATTLE_PASS_ALLOW_PLACEHOLDERS === 'true'
  );
}

/**
 * {@link resolvePasses} with the BF30 guard: a pass with an unmapped
 * placeholder is not live (no active / grace window: no BPXP, claims or
 * sales) unless `allowPlaceholders`. It still shows as `next` (preview with
 * art pending). `held` lists the passes kept off.
 */
export function livePasses(
  config: BattlePassesConfig,
  at: Date,
  allowPlaceholders: boolean,
): ReturnType<typeof resolvePasses> & { held: PassWindow[] } {
  const r = resolvePasses(config, at);
  if (allowPlaceholders) return { ...r, held: [] };
  const held = [r.active, r.grace].filter(
    (w): w is PassWindow => !!w && unmappedPlaceholders(w.pass).length > 0,
  );
  const off = (w: PassWindow | null) => (w && held.includes(w) ? null : w);
  return { active: off(r.active), grace: off(r.grace), next: r.next, held };
}

/** Whole days left, rounded up ("20 days left", "Last pass · 5 days"). */
export function daysLeft(until: Date, at: Date): number {
  return Math.max(0, Math.ceil((until.getTime() - at.getTime()) / DAY_MS));
}

/** Tier reached: BPXP tiers plus tiers bought, capped at 30 (Rules #3, #8). */
export function tierReached(
  bpxp: number,
  tiersBought: number,
  tierBpxp: number,
): number {
  return Math.min(BP_TIERS, Math.floor(bpxp / tierBpxp) + tiersBought);
}

/** Most catch-up tiers a Captain can hold: never past tier 30 with the BPXP tiers. */
export function maxTiersBought(bpxp: number, tierBpxp: number): number {
  return Math.max(0, BP_TIERS - Math.floor(bpxp / tierBpxp));
}

/**
 * BPXP into the next tier for the YOU pill ("n/170 BPXP"); tier 30 shows
 * 170/170. Bought tiers do not change the BPXP into the tier.
 */
export function bpxpIntoTier(
  bpxp: number,
  tier: number,
  tierBpxp: number,
): number {
  return tier >= BP_TIERS ? tierBpxp : bpxp % tierBpxp;
}

export type CatchUpOption = {
  /** `1`, `5` or `rest` (complete the pass). No 10-tier pack (BF30). */
  id: '1' | '5' | 'rest';
  tiers: number;
  rg: number;
};

/**
 * Catch-up offers at this tier (Rules #8, BF30): 1 tier (60) / 5 tiers (275)
 * while that many are left, and "complete" = the rest at 50 RG per tier,
 * capped at 1,500 (tier 12: 18 tiers = 900). No 10-tier pack. Same prices in
 * grace (Rules #13).
 */
export function catchUpOptions(
  tier: number,
  prices: BattlePassPrices,
  spent = 0,
): CatchUpOption[] {
  const left = BP_TIERS - tier;
  if (left <= 0) return [];
  const c = prices.catch_up;
  // Rules #8 (Ashish, BF30 answer 3): total catch-up spend per pass is capped;
  // a pack that would pass the cap is priced down to what is left. Once the cap
  // is reached catch-up is closed (`catchUpClosed`, Ashish §60): the list prices
  // are shown for the disabled options only, nothing is sold.
  const room = spent >= c.cap_rg ? c.cap_rg : c.cap_rg - spent;
  const at = (rg: number) => Math.min(rg, room);
  const out: CatchUpOption[] = [];
  if (left >= 1) out.push({ id: '1', tiers: 1, rg: at(c.one_rg) });
  if (left >= 5) out.push({ id: '5', tiers: 5, rg: at(c.five_rg) });
  out.push({
    id: 'rest',
    tiers: left,
    rg: at(Math.min(c.cap_rg, left * c.per_tier_rg)),
  });
  return out;
}

/**
 * Rules #8 (Ashish §60, Maulik §90.3): once a Captain's catch-up spend for a
 * pass reaches the cap (1,500, Premium Plus's 50 included), catch-up is no
 * longer sold for that pass; the remaining tiers must be earned.
 */
export function catchUpClosed(
  prices: BattlePassPrices,
  spent: number,
): boolean {
  return spent >= prices.catch_up.cap_rg;
}

/**
 * RG a Captain already spent on catch-up for one pass (Rules #8: capped at
 * `cap_rg` in total, whatever packs). Premium Plus counts its tier part, the
 * RG over Premium (1,250 − 1,200 = 50; Ashish BF30 Q5), so Premium + catch-up
 * is at most 2,700 on every path. Premium itself is not catch-up.
 */
export function catchUpSpent(
  purchases: readonly { kind: string; rg: number }[],
  premiumRg: number,
): number {
  return purchases.reduce((n, p) => {
    if (p.kind === 'catch_up') return n + (p.rg ?? 0);
    if (p.kind === 'premium_plus')
      return n + Math.max(0, (p.rg ?? 0) - premiumRg);
    return n;
  }, 0);
}

/** RG for `n` catch-up tiers bought on their own (Rules #8): the 1 / 5 packs, else per tier with the cap. */
export function catchUpPrice(n: number, prices: BattlePassPrices): number {
  const c = prices.catch_up;
  if (n === 1) return c.one_rg;
  if (n === 5) return c.five_rg;
  return Math.min(c.cap_rg, n * c.per_tier_rg);
}

/**
 * The full day-one buyout of one pass (Rules #8): Premium + "complete" from
 * tier 0 (the catch-up cap): 1,200 + 1,500 = 2,700 RG.
 */
export function dayOneBuyoutRg(prices: BattlePassPrices): number {
  return (
    prices.premium_rg +
    Math.min(prices.catch_up.cap_rg, BP_TIERS * prices.catch_up.per_tier_rg)
  );
}

/**
 * Chapter reveals (Rules #20): the chapter end tiers (6 / 12 / 18 / 24 / 30)
 * the Captain has reached, i.e. the chapters complete at this tier.
 */
export function chaptersDone(tier: number): number {
  return Math.floor(Math.min(BP_TIERS, Math.max(0, tier)) / BP_CHAPTER_SIZE);
}

/** True on a chapter's last tier (T6 / 12 / 18 / 24 / 30): the chapter reveal. */
export function isChapterEnd(tier: number): boolean {
  return tier >= 1 && tier <= BP_TIERS && tier % BP_CHAPTER_SIZE === 0;
}

/** Chapter end tiers crossed going from `from` to `to` (the reveals a tier-up shows). */
export function chapterRevealsBetween(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = Math.max(1, from + 1); t <= Math.min(BP_TIERS, to); t++) {
    if (isChapterEnd(t)) out.push(t);
  }
  return out;
}

export type PremiumPlusOffer = {
  rg: number;
  tiers: number;
  /** Premium + the same tiers bought separately (struck price: 1,200 + 275 = 1,475). */
  separate_rg: number;
  /** "Save 225 RG" (15 %). */
  save_rg: number;
};

/**
 * Premium Plus (Rules #5a, #5b; PRG-08): Premium + `tiers` tiers at once,
 * offered beside Premium only while Premium is not owned and every bonus
 * tier fits (tier ≤ 30 − tiers, i.e. ≤ 25). Never discounted; the same in
 * grace week (#12, #13). Its tier part (RG over Premium, 50) counts toward
 * the catch-up cap (Rules #8; Ashish BF30 Q5), and Plus is hidden once less
 * than that is left of the cap (Ashish BF30 Q1, 2026-11-28), so it is never
 * priced down. `spent` = {@link catchUpSpent}. Null when not offered.
 */
export function premiumPlusOffer(
  tier: number,
  premium: boolean,
  prices: BattlePassPrices,
  spent = 0,
): PremiumPlusOffer | null {
  const plus = prices.premium_plus;
  if (premium || tier > BP_TIERS - plus.tiers) return null;
  const room = Math.max(0, prices.catch_up.cap_rg - spent);
  const tierPart = Math.max(0, plus.rg - prices.premium_rg);
  if (room < tierPart) return null;
  const rg = prices.premium_rg + tierPart;
  const separate =
    prices.premium_rg + Math.min(catchUpPrice(plus.tiers, prices), room);
  return {
    rg,
    tiers: plus.tiers,
    separate_rg: separate,
    save_rg: Math.max(0, separate - rg),
  };
}

/** Tiers reached that have a reward on the track and are not claimed yet. */
export function claimableTiers(
  pass: BattlePassDef,
  track: PassTrack,
  tier: number,
  premium: boolean,
  claimed: readonly number[],
): number[] {
  if (track === 'premium' && !premium) return [];
  const done = new Set(claimed);
  return pass.tiers
    .filter(
      (t) =>
        t.tier <= tier &&
        !done.has(t.tier) &&
        (track === 'premium' ? Boolean(t.premium) : Boolean(t.free)),
    )
    .map((t) => t.tier);
}

/**
 * Rewards a purchase pays at once (Maulik hand-off §31; BP Rules #5, #5a):
 * Premium / Premium Plus pay every premium reward up to the tier reached after
 * the purchase (`payTo`), and Premium Plus also the free rewards of the tiers
 * it adds (`payFrom` < tier ≤ `payTo`). Tiers reached later in play keep the
 * normal claim flow. Already-claimed tiers are left out, so the list is what
 * is still owed; paying it twice is harmless (exactly-once claim keys).
 */
export function purchasePayout(
  pass: BattlePassDef,
  purchases: readonly {
    kind: string;
    payFrom?: number | null;
    payTo?: number | null;
  }[],
  claimedFree: readonly number[],
  claimedPremium: readonly number[],
): { track: PassTrack; tier: number }[] {
  let premiumTo = 0;
  const free = new Set<number>();
  for (const p of purchases) {
    if (p.kind === 'catch_up' || p.payTo == null) continue;
    const to = Math.min(BP_TIERS, p.payTo);
    premiumTo = Math.max(premiumTo, to);
    if (p.kind === 'premium_plus') {
      for (let t = Math.max(0, p.payFrom ?? to) + 1; t <= to; t++) free.add(t);
    }
  }
  const doneFree = new Set(claimedFree);
  const donePremium = new Set(claimedPremium);
  const out: { track: PassTrack; tier: number }[] = [];
  for (const t of pass.tiers) {
    if (t.free && free.has(t.tier) && !doneFree.has(t.tier)) {
      out.push({ track: 'free', tier: t.tier });
    }
  }
  for (const t of pass.tiers) {
    if (t.premium && t.tier <= premiumTo && !donePremium.has(t.tier)) {
      out.push({ track: 'premium', tier: t.tier });
    }
  }
  return out;
}

/** Rename Card stacks (Categories #20); every other pass item is owned once. */
export function isConsumable(itemCode: string): boolean {
  return itemCode.startsWith('RNC-');
}
