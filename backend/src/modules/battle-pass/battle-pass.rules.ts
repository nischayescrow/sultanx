import type {
  BattlePassDef,
  BattlePassesConfig,
  BattlePassPrices,
} from '@/modules/config/keys/battle-passes.schema';
import { BP_TIERS } from '@/modules/config/keys/battle-passes.schema';

/**
 * Battle Pass engine rules (Battle Pass S1 Rules #1–#14), pure so specs and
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

/** Whole days left, rounded up ("20 days left", "Last pass · 5 days"). */
export function daysLeft(until: Date, at: Date): number {
  return Math.max(0, Math.ceil((until.getTime() - at.getTime()) / DAY_MS));
}

/** Tier reached: BPXP tiers plus tiers bought, capped at 50 (Rules #3, #8). */
export function tierReached(
  bpxp: number,
  tiersBought: number,
  tierBpxp: number,
): number {
  return Math.min(BP_TIERS, Math.floor(bpxp / tierBpxp) + tiersBought);
}

/** Most catch-up tiers a Captain can hold: never past tier 50 with the BPXP tiers. */
export function maxTiersBought(bpxp: number, tierBpxp: number): number {
  return Math.max(0, BP_TIERS - Math.floor(bpxp / tierBpxp));
}

/**
 * BPXP into the next tier for the YOU pill ("n/100 BPXP"); tier 50 shows
 * 100/100. Bought tiers do not change the BPXP into the tier.
 */
export function bpxpIntoTier(
  bpxp: number,
  tier: number,
  tierBpxp: number,
): number {
  return tier >= BP_TIERS ? tierBpxp : bpxp % tierBpxp;
}

export type CatchUpOption = {
  /** `1`, `5`, `10` or `rest` (complete the pass). */
  id: '1' | '5' | '10' | 'rest';
  tiers: number;
  rg: number;
};

/**
 * Catch-up offers at this tier (Rules #8; PRG-09: "tier 12: 38 tiers =
 * 1,900"): 1 / 5 / 10 tiers while that many are left, and "complete" = the
 * rest at 50 RG per tier, capped at 2,500. Same prices in grace (Rules #13).
 */
export function catchUpOptions(
  tier: number,
  prices: BattlePassPrices,
): CatchUpOption[] {
  const left = BP_TIERS - tier;
  if (left <= 0) return [];
  const c = prices.catch_up;
  const out: CatchUpOption[] = [];
  if (left >= 1) out.push({ id: '1', tiers: 1, rg: c.one_rg });
  if (left >= 5) out.push({ id: '5', tiers: 5, rg: c.five_rg });
  if (left >= 10) out.push({ id: '10', tiers: 10, rg: c.ten_rg });
  out.push({
    id: 'rest',
    tiers: left,
    rg: Math.min(c.cap_rg, left * c.per_tier_rg),
  });
  return out;
}

/** RG for `n` catch-up tiers bought on their own (Rules #8): the 1 / 5 / 10 packs, else per tier with the cap. */
export function catchUpPrice(n: number, prices: BattlePassPrices): number {
  const c = prices.catch_up;
  if (n === 1) return c.one_rg;
  if (n === 5) return c.five_rg;
  if (n === 10) return c.ten_rg;
  return Math.min(c.cap_rg, n * c.per_tier_rg);
}

export type PremiumPlusOffer = {
  rg: number;
  tiers: number;
  /** Premium + the same tiers bought separately (struck price: 1,200 + 500 = 1,700). */
  separate_rg: number;
  /** "Save 250 RG". */
  save_rg: number;
};

/**
 * Premium Plus (Rules #5a, #5b; PRG-08): Premium + `tiers` tiers at once,
 * offered beside Premium only while Premium is not owned and every bonus
 * tier fits (tier ≤ 50 − tiers, i.e. ≤ 40). Fixed price, never discounted;
 * the same in grace week (#12, #13). Null when not offered.
 */
export function premiumPlusOffer(
  tier: number,
  premium: boolean,
  prices: BattlePassPrices,
): PremiumPlusOffer | null {
  const plus = prices.premium_plus;
  if (premium || tier > BP_TIERS - plus.tiers) return null;
  const separate = prices.premium_rg + catchUpPrice(plus.tiers, prices);
  return {
    rg: plus.rg,
    tiers: plus.tiers,
    separate_rg: separate,
    save_rg: Math.max(0, separate - plus.rg),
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
