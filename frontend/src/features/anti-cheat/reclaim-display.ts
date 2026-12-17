/**
 * ADM-19a / 19b, BF69 (Anti-Cheat #12, Rank Rewards #2): what a voided, suspended or reclaimed match took
 * back, as text. Pure on purpose (no React, no api): `reclaim-display.test.ts` runs it with `npm test`.
 *
 * A flag decided before BF69 has only the RC amounts. Every new field is optional, and a line is built only
 * from numbers that are really there: no empty row, no `undefined` / `NaN`, no zero that was never sent.
 */

export type LadderPlace = { rank: string; sub_tier: number | null; rank_xp: number };

/** The game's `reclaim` block (`AntiCheatReclaimView`). The BF69 fields are absent on an older flag. */
export type ReclaimView = {
  rc_owed: number;
  rc_taken: number;
  /** RC the Captain had already spent (RC never goes below 0). */
  rc_short: number;
  at: string;
  lxp_owed?: number;
  lxp_taken?: number;
  /** RXP the match really added to the season ladder. */
  rxp_owed?: number;
  rxp_taken?: number;
  /** RXP given back: the voided match had cost RXP. */
  rxp_returned?: number;
  /** Match EXP (stored as Crew EXP); `exp_taken` 0 = no Crew, or another Crew now. */
  exp_owed?: number;
  exp_taken?: number;
  level_before?: number | null;
  level_after?: number | null;
  season_id?: number | null;
  rank_before?: LadderPlace | null;
  rank_after?: LadderPlace | null;
  /** Parts not taken back yet; Reclaim on the same flag finishes them. */
  pending?: string[];
};

/** The game's code for "decision saved, one part still missing" (HTTP 503). */
export const REVERSAL_INCOMPLETE = "REVERSAL_INCOMPLETE";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What `pending[]` names mean to staff. An unknown name is shown as the game sent it. */
const PART_LABEL: Record<string, string> = {
  rc: "RC",
  lxp: "LXP",
  rxp: "RXP",
  leaderboards: "Leaderboards",
  exp: "Crew EXP",
  history: "Statistics and Match History",
  training_best: "Training All-Time Best",
  crew_score: "Crew score",
};

export const pendingParts = (r: Pick<ReclaimView, "pending"> | null | undefined): string[] =>
  Array.isArray(r?.pending) ? r.pending.filter((p): p is string => typeof p === "string" && p !== "") : [];

export const partLabel = (part: string): string => PART_LABEL[part] ?? part;

/** True when the flag has a part that is not taken back yet: Reclaim must stay available. */
export const hasPendingParts = (r: Pick<ReclaimView, "pending"> | null | undefined): boolean =>
  pendingParts(r).length > 0;

/** Reclaim stays on a decided flag while RC was short (already spent) or a part is still missing. */
export const canRetryReclaim = (
  status: string,
  r: Pick<ReclaimView, "pending" | "rc_short"> | null | undefined,
): boolean =>
  (status === "voided" || status === "suspended") && (((num(r?.rc_short) ?? 0) > 0) || hasPendingParts(r));

export const pendingText = (r: Pick<ReclaimView, "pending"> | null | undefined): string | null => {
  const parts = pendingParts(r);
  if (parts.length === 0) return null;
  return `Not taken back yet: ${parts.map(partLabel).join(", ")}. The decision is saved. Press Reclaim to finish it.`;
};

/** HTTP 503 `REVERSAL_INCOMPLETE` from Void, Suspend or Reclaim: saved, but not complete. */
export const isReversalIncomplete = (error: unknown): boolean => {
  const res = (error as { response?: { status?: unknown; data?: { code?: unknown } } } | null)?.response;
  return res?.status === 503 && res?.data?.code === REVERSAL_INCOMPLETE;
};

const title = (word: string) => (word ? word[0].toUpperCase() + word.slice(1) : word);

const placeText = (p: LadderPlace | null | undefined): string | null => {
  if (!p || typeof p.rank !== "string" || p.rank === "") return null;
  const xp = num(p.rank_xp);
  const sub = num(p.sub_tier);
  const name = p.rank.split("_").map(title).join(" ");
  return `${name}${sub !== null ? ` ${sub}` : ""}${xp !== null ? ` · ${xp} RXP` : ""}`;
};

/**
 * One amount: "LXP taken back 30 of 30", or "LXP: this match paid none". A short remainder is explained
 * only when the part is not pending (a pending part has simply not run yet).
 */
const amountLine = (
  label: string,
  owed: number | null,
  taken: number | null,
  pending: boolean,
  shortWhy: string,
): string | null => {
  if (owed === null || taken === null) return null;
  if (owed === 0 && taken === 0) return `${label}: this match paid none`;
  const short = Math.max(0, owed - taken);
  return `${label} taken back ${taken} of ${owed}${short > 0 && !pending ? ` · ${short} ${label} not taken (${shortWhy})` : ""}`;
};

/**
 * The BF69 lines of a reclaim (LXP, Level, RXP, EXP, rank). RC stays on `AC_COPY.reclaimLine`. Empty for a flag
 * decided before BF69.
 */
export const reclaimExtraLines = (r: ReclaimView | null | undefined): string[] => {
  if (!r) return [];
  const pending = new Set(pendingParts(r));
  const lines: (string | null)[] = [];

  lines.push(amountLine("LXP", num(r.lxp_owed), num(r.lxp_taken), pending.has("lxp"), "LXP never goes below 0"));
  const lb = num(r.level_before);
  const la = num(r.level_after);
  if (lb !== null && la !== null) {
    lines.push(lb === la ? `Captain Level ${lb} (unchanged)` : `Captain Level ${lb} → ${la}`);
  }

  const rxpOwed = num(r.rxp_owed);
  const rxpTaken = num(r.rxp_taken);
  const rxpBack = num(r.rxp_returned);
  if (rxpOwed !== null && rxpTaken !== null) {
    if (rxpBack !== null && rxpBack > 0) {
      lines.push(`RXP given back ${rxpBack} (this match had cost RXP)`);
    }
    if (!(rxpBack !== null && rxpBack > 0 && rxpOwed === 0 && rxpTaken === 0)) {
      lines.push(amountLine("RXP", rxpOwed, rxpTaken, pending.has("rxp"), "the rank floor or 0 kept it"));
    }
  }

  lines.push(amountLine("EXP", num(r.exp_owed), num(r.exp_taken), pending.has("exp"), "no Crew, or another Crew now"));

  const before = placeText(r.rank_before);
  const after = placeText(r.rank_after);
  if (before && after) {
    const season = num(r.season_id);
    const head = season !== null ? `Season ${season} rank` : "Rank";
    lines.push(before === after ? `${head}: ${after} (unchanged)` : `${head}: ${before} → ${after}`);
  }

  return lines.filter((l): l is string => l !== null);
};

// ------------------------------------------------------------------ Captain's history

/** The game's history row amounts (BF69). RXP below 0 means RXP was given back. All optional. */
export type HistoryAmounts = {
  amount_lxp?: number | null;
  amount_rxp?: number | null;
  amount_exp?: number | null;
  after?: unknown;
};

const owedOf = (after: unknown, key: string): number | null =>
  num((after as { reclaim?: Record<string, unknown> | null } | null)?.reclaim?.[key]);

/**
 * LXP / RXP / EXP part of an anti-cheat history row, or null (older rows, and rows with nothing to show).
 * Like `amount_rc`, each is the flag's total so far. "x of y" uses the row's own `after.reclaim` when it has it.
 */
export const historyAmountsText = (row: HistoryAmounts): string | null => {
  const parts: string[] = [];
  const add = (label: string, taken: number | null, owed: number | null) => {
    if (taken === null) return;
    if (taken === 0 && !(owed !== null && owed > 0)) return;
    parts.push(`${label} ${taken}${owed !== null ? ` of ${owed}` : ""} taken back so far`);
  };
  add("LXP", num(row.amount_lxp), owedOf(row.after, "lxp_owed"));
  const rxp = num(row.amount_rxp);
  if (rxp !== null && rxp < 0) {
    parts.push(`RXP ${-rxp} given back (the match had cost RXP)`);
  } else {
    add("RXP", rxp, owedOf(row.after, "rxp_owed"));
  }
  add("EXP", num(row.amount_exp), owedOf(row.after, "exp_owed"));
  return parts.length > 0 ? parts.join(" · ") : null;
};
