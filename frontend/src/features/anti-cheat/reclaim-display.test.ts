import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canRetryReclaim,
  hasPendingParts,
  historyAmountsText,
  isReversalIncomplete,
  pendingText,
  reclaimExtraLines,
  type ReclaimView,
} from "./reclaim-display.ts";

/** A flag decided before BF69: only the RC amounts. */
const OLD: ReclaimView = { rc_owed: 30, rc_taken: 30, rc_short: 0, at: "2026-12-01T10:00:00.000Z" };

/** A flag decided with BF69: a ranked win that gave +25 RXP, 40 LXP, 60 EXP and a level. */
const NEW: ReclaimView = {
  ...OLD,
  lxp_owed: 40,
  lxp_taken: 40,
  rxp_owed: 25,
  rxp_taken: 25,
  rxp_returned: 0,
  exp_owed: 60,
  exp_taken: 60,
  level_before: 8,
  level_after: 7,
  season_id: 3,
  rank_before: { rank: "saqr", sub_tier: 1, rank_xp: 110 },
  rank_after: { rank: "salik", sub_tier: 3, rank_xp: 85 },
  pending: [],
};

const clean = (lines: string[]) => lines.every((l) => !/undefined|NaN|null|\[object/.test(l));

describe("reclaimExtraLines", () => {
  it("shows nothing extra for a flag decided before BF69", () => {
    assert.deepEqual(reclaimExtraLines(OLD), []);
    assert.deepEqual(reclaimExtraLines(null), []);
    assert.deepEqual(reclaimExtraLines(undefined), []);
  });

  it("shows LXP, Level, RXP, EXP and rank for a new flag", () => {
    assert.deepEqual(reclaimExtraLines(NEW), [
      "LXP taken back 40 of 40",
      "Captain Level 8 → 7",
      "RXP taken back 25 of 25",
      "EXP taken back 60 of 60",
      "Season 3 rank: Saqr 1 · 110 RXP → Salik 3 · 85 RXP",
    ]);
  });

  it("says RXP was given back when the match had cost RXP (a loss)", () => {
    const lines = reclaimExtraLines({
      ...NEW,
      lxp_owed: 10,
      lxp_taken: 10,
      level_before: 8,
      level_after: 8,
      rxp_owed: 0,
      rxp_taken: 0,
      rxp_returned: 18,
      exp_owed: 0,
      exp_taken: 0,
      rank_before: { rank: "saqr", sub_tier: 1, rank_xp: 90 },
      rank_after: { rank: "saqr", sub_tier: 1, rank_xp: 108 },
    });
    assert.ok(lines.includes("RXP given back 18 (this match had cost RXP)"));
    assert.ok(!lines.some((l) => l.startsWith("RXP:")), "no second, contradicting RXP line");
    assert.ok(lines.includes("EXP: this match paid none"));
    assert.ok(lines.includes("Captain Level 8 (unchanged)"));
    assert.ok(clean(lines));
  });

  it("names a part that was not taken in full, but not while that part is still pending", () => {
    const short = reclaimExtraLines({ ...NEW, exp_taken: 0 });
    assert.ok(short.includes("EXP taken back 0 of 60 · 60 EXP not taken (no Crew, or another Crew now)"));
    const waiting = reclaimExtraLines({ ...NEW, exp_taken: 0, pending: ["exp"] });
    assert.ok(waiting.includes("EXP taken back 0 of 60"));
  });

  it("a match that paid nothing in a part says so; it is not a false 0 of 0", () => {
    const lines = reclaimExtraLines({
      ...NEW,
      lxp_owed: 0,
      lxp_taken: 0,
      rxp_owed: 0,
      rxp_taken: 0,
      exp_owed: 0,
      exp_taken: 0,
      level_before: null,
      level_after: null,
      season_id: null,
      rank_before: null,
      rank_after: null,
    });
    assert.deepEqual(lines, ["LXP: this match paid none", "RXP: this match paid none", "EXP: this match paid none"]);
  });

  it("builds a line only from numbers that were sent", () => {
    const partial = { ...OLD, lxp_owed: 5, rxp_owed: Number.NaN, exp_owed: "9" } as unknown as ReclaimView;
    const lines = reclaimExtraLines(partial);
    assert.deepEqual(lines, []);
    assert.ok(clean(lines));
    assert.ok(clean(reclaimExtraLines({ ...NEW, rank_after: { rank: "", sub_tier: null, rank_xp: Number.NaN } })));
  });

  it("a rank with no sub-tier (Sultan X) has no number", () => {
    const lines = reclaimExtraLines({
      ...NEW,
      rank_before: { rank: "sultan_x", sub_tier: null, rank_xp: 500 },
      rank_after: { rank: "sultan_x", sub_tier: null, rank_xp: 500 },
    });
    assert.ok(lines.includes("Season 3 rank: Sultan X · 500 RXP (unchanged)"));
  });
});

describe("pending parts and Reclaim", () => {
  it("lists what is missing in staff words", () => {
    assert.equal(pendingText(OLD), null);
    assert.equal(pendingText({ pending: [] }), null);
    assert.equal(
      pendingText({ pending: ["leaderboards", "exp", "something_new"] }),
      "Not taken back yet: Leaderboards, Crew EXP, something_new. The decision is saved. Press Reclaim to finish it.",
    );
    assert.equal(hasPendingParts({ pending: ["rxp"] }), true);
    assert.equal(hasPendingParts(null), false);
  });

  it("keeps Reclaim available on a decided flag with a missing part, even when RC is fully taken", () => {
    assert.equal(canRetryReclaim("voided", { ...OLD, pending: ["rxp"] }), true);
    assert.equal(canRetryReclaim("suspended", { ...OLD, pending: ["rc"] }), true);
    assert.equal(canRetryReclaim("voided", { ...OLD, rc_short: 12 }), true); // as before BF69
  });

  it("offers no Reclaim when nothing is missing, or the flag is not voided / suspended", () => {
    assert.equal(canRetryReclaim("voided", OLD), false);
    assert.equal(canRetryReclaim("voided", NEW), false);
    assert.equal(canRetryReclaim("voided", null), false);
    assert.equal(canRetryReclaim("open", { ...OLD, pending: ["rxp"] }), false);
    assert.equal(canRetryReclaim("released", { ...OLD, rc_short: 5 }), false);
  });
});

describe("isReversalIncomplete (HTTP 503 REVERSAL_INCOMPLETE)", () => {
  const http = (status: number, data?: unknown) => ({ response: { status, data } });

  it("is the saved-but-incomplete answer only for 503 with that code", () => {
    assert.equal(isReversalIncomplete(http(503, { code: "REVERSAL_INCOMPLETE", message: "x" })), true);
  });

  it("is a plain failure for any other answer", () => {
    assert.equal(isReversalIncomplete(http(503, { message: "Service Unavailable" })), false);
    assert.equal(isReversalIncomplete(http(503)), false);
    assert.equal(isReversalIncomplete(http(409, { code: "REVERSAL_INCOMPLETE" })), false);
    assert.equal(isReversalIncomplete(http(409, { code: "FLAG_ALREADY_DECIDED" })), false);
    assert.equal(isReversalIncomplete(new Error("Network Error")), false);
    assert.equal(isReversalIncomplete(null), false);
  });
});

describe("historyAmountsText (Captain's history)", () => {
  it("shows nothing for a row before BF69", () => {
    assert.equal(historyAmountsText({}), null);
    assert.equal(historyAmountsText({ amount_lxp: null, amount_rxp: null, amount_exp: null }), null);
    assert.equal(historyAmountsText({ amount_lxp: undefined, after: { reclaim: { rc_owed: 3 } } }), null);
  });

  it("shows LXP, RXP and EXP taken back", () => {
    assert.equal(
      historyAmountsText({ amount_lxp: 40, amount_rxp: 25, amount_exp: 60 }),
      "LXP 40 taken back so far · RXP 25 taken back so far · EXP 60 taken back so far",
    );
  });

  it("adds 'of owed' when the row's own reclaim has it, and keeps a short 0 visible", () => {
    const after = { reclaim: { lxp_owed: 40, rxp_owed: 25, exp_owed: 60 } };
    assert.equal(
      historyAmountsText({ amount_lxp: 40, amount_rxp: 10, amount_exp: 0, after }),
      "LXP 40 of 40 taken back so far · RXP 10 of 25 taken back so far · EXP 0 of 60 taken back so far",
    );
  });

  it("RXP below 0 reads as given back, not as a negative taken back", () => {
    const text = historyAmountsText({ amount_lxp: 10, amount_rxp: -18, amount_exp: 0 });
    assert.equal(text, "LXP 10 taken back so far · RXP 18 given back (the match had cost RXP)");
    assert.ok(!text?.includes("-"));
  });

  it("leaves out a 0 that has nothing behind it, and never prints NaN or undefined", () => {
    assert.equal(historyAmountsText({ amount_lxp: 0, amount_rxp: 0, amount_exp: 0 }), null);
    assert.equal(historyAmountsText({ amount_lxp: Number.NaN, amount_rxp: undefined, amount_exp: 5 }), "EXP 5 taken back so far");
  });
});
