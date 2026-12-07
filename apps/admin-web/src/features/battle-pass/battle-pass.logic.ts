import type { LocalizedText, SeasonDef } from "../game-config/game-config.type";
import {
  BP_CATEGORIES,
  BP_CHAPTERS,
  BP_CHAPTER_SIZE,
  BP_MAX_RIMS,
  BP_MAX_TRAILS,
  BP_PLUS_DEFAULT,
  BP_RESERVE_ITEMS,
  BP_TIERS,
  BP_TIER_BPXP,
  type BattlePassesConfig,
  type BpChapter,
  type BpPlaceholder,
  type BpPrices,
  type BpPass,
  type CatalogItem,
  type PassStatus,
} from "./battle-pass.type";

const ITEM_CODE = /^[A-Z]{3}-\d{3}$/;
/** A pass's placeholder item id (BF30, S1 Test Pass Tiers): `<pass>-<tier 2 digits><F|P>`, like S1-03F. */
const PLACEHOLDER = /^([A-Z0-9_]{1,16})-(\d{2})([FP])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const PASS_ID = /^[A-Z0-9_]{1,16}$/;
const THEME = /^[a-z0-9_]{1,32}$/;
const BOARD = /^BP\d+$/;
const DAY_MS = 86_400_000;
/** The game's server clock is Asia/Riyadh (UTC+3, no daylight saving). */
const RIYADH_MS = 3 * 3_600_000;

/** `YYYY-MM` on the Riyadh clock. */
export const riyadhMonth = (at: Date = new Date()) =>
  new Date(at.getTime() + RIYADH_MS).toISOString().slice(0, 7);

/** Server minus browser clock (ms), from the admin `now` reply; the midpoint of the request is used. */
export const clockOffset = (serverIso: string, sentAt: number, receivedAt: number) => {
  const server = Date.parse(serverIso);
  return Number.isNaN(server) ? 0 : server - (sentAt + receivedAt) / 2;
};

/** The admin server's current time, given the offset (server - browser). */
export const serverTime = (offsetMs: number, browserMs: number = Date.now()) => new Date(browserMs + offsetMs);

/** First instant after the pass month (1st 00:00 Riyadh of the next month). */
const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return Date.UTC(y, m, 1) - RIYADH_MS;
};

export const monthLabel = (month: string) => {
  if (!MONTH.test(month)) return month || "—";
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

/**
 * Last day (Riyadh) of the grace week. The game's grace end is exclusive
 * (month end + `graceDays`, DriftGame `passWindow`), so the last day is the
 * day before it; with 0 grace days it is the last day of the month.
 */
export const graceEndsLabel = (month: string, graceDays: number) => {
  if (!MONTH.test(month)) return "—";
  const end = new Date(monthEnd(month) + graceDays * DAY_MS - 1 + RIYADH_MS);
  return end.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

export type StatusInfo = { status: PassStatus; label: string };

/**
 * Draft (not in the live version) → Scheduled (month ahead) → Live (current
 * month) → Grace (days after month end: BPXP frozen, purchases only) → Ended.
 */
export const passStatus = (
  pass: BpPass,
  liveIds: ReadonlySet<string>,
  graceDays: number,
  at: Date = new Date(),
): StatusInfo => {
  if (!liveIds.has(pass.id)) return { status: "draft", label: "Draft" };
  const now = riyadhMonth(at);
  if (pass.month > now) return { status: "scheduled", label: "Scheduled" };
  if (pass.month === now) return { status: "live", label: "Live" };
  const left = Math.ceil((monthEnd(pass.month) + graceDays * DAY_MS - at.getTime()) / DAY_MS);
  if (left > 0) return { status: "grace", label: `Grace · ${left} day${left === 1 ? "" : "s"}` };
  return { status: "ended", label: "Ended" };
};

/** The season (Season calendar, ADM-41) whose months hold the pass month. */
export const seasonOf = (
  month: string,
  seasons: SeasonDef[],
): { label: string; passNo: number; passes: number } | null => {
  if (!MONTH.test(month)) return null;
  const idx = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));
  const target = idx(month);
  const season = seasons.find((s) => target >= idx(s.start) && target < idx(s.start) + s.months);
  if (!season) return null;
  return {
    label: season.name?.en?.trim() || `Season ${season.id}`,
    passNo: target - idx(season.start) + 1,
    passes: season.passes,
  };
};

export const blankText = (): LocalizedText => ({ en: "", ar: null });

const addMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
};

/**
 * The next calendar month after the latest pass month that no pass uses
 * (`YYYY-MM`); the current Riyadh month (or the next free one) when there are no passes.
 */
export const nextFreeMonth = (passes: readonly { month: string }[], at: Date = new Date()) => {
  const used = new Set(passes.map((p) => p.month));
  const latest = passes.map((p) => p.month).filter((m) => MONTH.test(m)).sort().at(-1);
  let month = latest ? addMonth(latest) : riyadhMonth(at);
  while (used.has(month)) month = addMonth(month);
  return month;
};

/**
 * A new pass: prices and chapter shape (names, tier ranges) from the latest
 * pass, tiers empty (Bilkesh picks the items), the next free month, real rewards.
 */
export const blankPass = (cfg: BattlePassesConfig, at: Date = new Date()): BpPass => {
  const last = [...cfg.passes].sort((a, b) => a.month.localeCompare(b.month)).at(-1);
  return {
    id: "",
    name: blankText(),
    theme: "",
    month: nextFreeMonth(cfg.passes, at),
    mission_board: "",
    test_rewards: false,
    // Chapter names carry over only when the latest pass already has the 5 × 6 layout (a pass from
    // before BF30 has 10-tier chapters the game refuses on a 30-tier pass).
    chapters: (() => {
      const fit = fitChapters(last?.chapters ?? []);
      return fit.length === BP_CHAPTERS ? fit.map((c) => ({ ...c, name: { ...c.name } })) : [];
    })(),
    tiers: Array.from({ length: BP_TIERS }, (_, i) => ({ tier: i + 1, free: null, premium: "" })),
    prices: bf30Prices(
      structuredClone(
        last?.prices ?? {
          premium_rg: 1200,
          catch_up: { one_rg: 60, five_rg: 275, per_tier_rg: 50, cap_rg: 1500 },
          premium_plus: { ...BP_PLUS_DEFAULT },
        },
      ),
    ),
    placeholders: {},
  };
};

/** Prices without the removed 10-tier pack (BF30): DriftGame refuses a stored `ten_rg`. */
export const bf30Prices = (p: BpPrices): BpPrices => {
  const { one_rg, five_rg, per_tier_rg, cap_rg } = p.catch_up;
  return { ...p, catch_up: { one_rg, five_rg, per_tier_rg, cap_rg } };
};

/** The chapters that sit exactly on a 6-tier tab (1–6 … 25–30); others are from before BF30. */
export const fitChapters = (chapters: readonly BpChapter[]): BpChapter[] =>
  chapters.filter(
    (c) => c.from >= 1 && (c.from - 1) % BP_CHAPTER_SIZE === 0 && c.to === c.from + BP_CHAPTER_SIZE - 1 && c.to <= BP_TIERS,
  );

/** A pass stored before BF30: not 30 tiers, or chapter names on the old 10-tier ranges. */
export const needsRelay = (pass: BpPass) =>
  pass.tiers.length !== BP_TIERS ||
  pass.tiers.some((t, i) => t.tier !== i + 1) ||
  fitChapters(pass.chapters).length !== pass.chapters.length;

/**
 * BF30 re-lay in the editor (the game's migration stops on a pass it has no
 * 30-tier layout for, "re-lay it in ADM-40 first"): keep tiers 1–30 (blank ones
 * added if fewer), renumber them, and keep only chapter names on a 6-tier tab.
 * `cut` lists the items on the removed tiers so the editor can show them.
 */
export const relayTo30 = (pass: BpPass): { pass: BpPass; cut: string[]; droppedChapters: number } => {
  const cut = pass.tiers
    .slice(BP_TIERS)
    .flatMap((t) => [t.free, t.premium])
    .filter((c): c is string => !!c);
  const tiers = Array.from({ length: BP_TIERS }, (_, i) => {
    const t = pass.tiers[i];
    return { tier: i + 1, free: t?.free ?? null, premium: t?.premium ?? "" };
  });
  const chapters = fitChapters(pass.chapters);
  // Placeholders of removed tiers can go too (their ids name the tier).
  const kept = new Set(tiers.flatMap((t) => [t.free, t.premium]).filter(Boolean) as string[]);
  const placeholders = Object.fromEntries(Object.entries(pass.placeholders ?? {}).filter(([code]) => kept.has(code)));
  return {
    pass: { ...pass, tiers, chapters, placeholders, prices: bf30Prices(pass.prices) },
    cut,
    droppedChapters: pass.chapters.length - chapters.length,
  };
};

/** A Rename Card (`RNC-*`): DriftGame lets it repeat in a pass and across passes (free T16 in every pass). */
export const isRenameCard = (code: string) => code.startsWith("RNC-");

/** The placeholder id of a slot (`S1-03F`). */
export const placeholderCode = (passId: string, tier: number, track: "free" | "premium") =>
  `${passId}-${String(tier).padStart(2, "0")}${track === "free" ? "F" : "P"}`;

export const isPlaceholderCode = (code: string) => PLACEHOLDER.test(code) && !ITEM_CODE.test(code);

/** The pass's placeholder entry for this id, if any. */
export const placeholderOf = (pass: BpPass, code: string | null): BpPlaceholder | undefined =>
  code ? pass.placeholders?.[code] : undefined;

/**
 * A slot's item for display and checks: the catalog row, or for a placeholder
 * its own name / rarity on the stand-in's row (art pending).
 */
export const slotItem = (
  pass: BpPass,
  code: string,
  catalog: ReadonlyMap<string, CatalogItem>,
): CatalogItem | undefined => {
  const ph = placeholderOf(pass, code);
  if (!ph) return catalog.get(code);
  const stand = ph.stand_in ? catalog.get(ph.stand_in) : undefined;
  return {
    itemCode: code,
    assetType: stand?.assetType ?? null,
    name: ph.name,
    rarity: ph.rarity ?? stand?.rarity ?? null,
    source: "bp",
    hidden: false,
    neverSold: true,
    placeholder: true,
    carCode: stand?.carCode ?? null,
    kitSlot: stand?.kitSlot ?? null,
  };
};

/** A slot's category: the placeholder's, else the id prefix (DriftGame `slotCategory`). */
export const slotCategory = (pass: BpPass, code: string) => placeholderOf(pass, code)?.category ?? code.slice(0, 3);

/** Tabs for tiers 1–6, 7–12 … 25–30 (Rules #20) with the pass's chapter name when it has one. */
export const chapterTabs = (pass: BpPass) =>
  Array.from({ length: BP_CHAPTERS }, (_, i) => {
    const from = i * BP_CHAPTER_SIZE + 1;
    const to = from + BP_CHAPTER_SIZE - 1;
    const chapter = pass.chapters.find((c) => c.from === from && c.to === to);
    return { from, to, name: chapter?.name.en ?? "" };
  });

/** The pass's Premium Plus (the game's default when the stored pass has none). */
export const plusOf = (p: BpPrices) => p.premium_plus ?? BP_PLUS_DEFAULT;

/** RG for `n` catch-up tiers bought on their own (the 1 / 5 packs, else per tier with the cap; no 10 pack). */
export const catchUpPrice = (n: number, p: BpPrices) =>
  n === 1 ? p.catch_up.one_rg : n === 5 ? p.catch_up.five_rg : Math.min(p.catch_up.cap_rg, n * p.catch_up.per_tier_rg);

/**
 * Premium + the Plus tiers bought separately (the struck price on PRG-08: 1,200 + 275 = 1,475).
 * The tier part never exceeds the catch-up cap, as in DriftGame's `premiumPlusOffer` before any spend.
 */
export const plusSeparate = (p: BpPrices) =>
  p.premium_rg + Math.min(catchUpPrice(plusOf(p).tiers, p), p.catch_up.cap_rg);

/** RG Premium Plus costs over Premium (1,250 − 1,200 = 50): what counts toward the catch-up cap (Rules #8). */
export const plusExtra = (p: BpPrices) => plusOf(p).rg - p.premium_rg;

/** Rules #8: the full day-one buyout, Premium + every tier at the capped rate (1,200 + 1,500 = 2,700). */
export const dayOneBuyout = (p: BpPrices) =>
  p.premium_rg + Math.min(p.catch_up.cap_rg, BP_TIERS * p.catch_up.per_tier_rg);

/** Blocking problems (the rules DriftGame's schema enforces); the game re-checks on save. */
export const validatePass = (
  pass: BpPass,
  cfg: BattlePassesConfig,
  catalog: ReadonlyMap<string, CatalogItem>,
  isNew: boolean,
): string[] => {
  const out: string[] = [];
  if (!PASS_ID.test(pass.id)) out.push("Pass ID: use 1–16 capitals, digits or _ (like BP3).");
  else if (isNew && cfg.passes.some((p) => p.id === pass.id)) out.push(`Pass ID ${pass.id} is already used.`);
  if (!pass.name.en.trim() || pass.name.en.trim().length > 60) out.push("Name (English): 1–60 characters.");
  if ((pass.name.ar ?? "").length > 60) out.push("Name (Arabic): at most 60 characters.");
  if (!THEME.test(pass.theme)) out.push("Theme: a key like desert_crown (lowercase, digits, _).");
  if (!MONTH.test(pass.month)) out.push("Month: pick a month.");
  else if (cfg.passes.some((p) => p.id !== pass.id && p.month === pass.month)) {
    out.push(`One Battle Pass per month: ${monthLabel(pass.month)} is taken.`);
  }
  if (!BOARD.test(pass.mission_board)) out.push("Mission board: a pass id like BP1.");
  pass.chapters.forEach((c, i) => {
    if (!c.name.en.trim() || c.name.en.trim().length > 40) out.push(`Chapter ${i + 1} name: 1–40 characters.`);
    if (c.from > c.to) out.push(`Chapter ${i + 1} ends before it starts.`);
  });
  const fiveBySix =
    pass.chapters.length === BP_CHAPTERS &&
    pass.chapters.every((c, i) => c.from === i * BP_CHAPTER_SIZE + 1 && c.to === (i + 1) * BP_CHAPTER_SIZE);
  if (pass.chapters.length > 0 && !fiveBySix) {
    out.push(`Chapters: name all ${BP_CHAPTERS} chapters of ${BP_CHAPTER_SIZE} tiers (1–6 … 25–30), or none.`);
  }
  if (pass.tiers.length !== BP_TIERS) out.push(`Tiers: a pass has ${BP_TIERS} tiers.`);
  const bad = new Set<string>();
  pass.tiers.forEach((t) => {
    for (const track of ["free", "premium"] as const) {
      const code = t[track];
      if (!code) continue;
      if (PLACEHOLDER.test(code) && !ITEM_CODE.test(code)) {
        if (code !== placeholderCode(pass.id, t.tier, track)) {
          bad.add(`${code}: a placeholder id goes on its own slot (${placeholderCode(pass.id, t.tier, track)}).`);
        } else if (!placeholderOf(pass, code)) {
          bad.add(`${code} has no placeholder entry (name, category, rarity).`);
        }
        continue;
      }
      if (!ITEM_CODE.test(code)) bad.add(`${code} is not an item id like DEC-051 (tier ${t.tier}).`);
      else if (catalog.size > 0 && !catalog.has(code)) bad.add(`${code} is not in the catalog (tier ${t.tier}).`);
      else if (BP_RESERVE_ITEMS.has(code)) bad.add(`${code} is a reserve item (Open Items #6): never in a pass.`);
      else if (!BP_CATEGORIES.has(code.slice(0, 3))) bad.add(`${code}: this category is never in a pass.`);
      else if (catalog.get(code)?.source === "rank") bad.add(`${code}: Rank items are never in a pass.`);
    }
    if (!t.premium) bad.add(`Tier ${t.tier}: the Premium item is required.`);
  });
  for (const [code, ph] of Object.entries(pass.placeholders ?? {})) {
    const m = PLACEHOLDER.exec(code);
    if (!m || m[1] !== pass.id) bad.add(`Placeholder ${code}: the id starts with the pass id (${pass.id}-).`);
    if (!BP_CATEGORIES.has(ph.category) || ph.category === "RNC") bad.add(`Placeholder ${code}: category ${ph.category} is not allowed.`);
    if (ph.stand_in && ph.stand_in.slice(0, 3) !== ph.category) {
      bad.add(`Placeholder ${code}: stand-in ${ph.stand_in} is not a ${ph.category} item.`);
    }
  }
  out.push(...bad);
  if ("ten_rg" in (pass.prices.catch_up as object)) {
    out.push("Catch-up: the 10-tier pack is gone (BF30); the game refuses it. Re-open the pass to drop it.");
  }
  const p = pass.prices;
  const price = (label: string, value: number, max: number) => {
    if (!Number.isInteger(value) || value < 1 || value > max) {
      out.push(`${label}: a whole number 1–${max.toLocaleString("en-US")} RG.`);
    }
  };
  price("Premium unlock", p.premium_rg, 100_000);
  price("Catch-up 1 tier", p.catch_up.one_rg, 100_000);
  price("Catch-up 5 tiers", p.catch_up.five_rg, 100_000);
  price("Complete remaining, per tier", p.catch_up.per_tier_rg, 100_000);
  price("Complete remaining, cap", p.catch_up.cap_rg, 1_000_000);
  const plus = plusOf(p);
  price("Premium Plus", plus.rg, 100_000);
  if (!Number.isInteger(plus.tiers) || plus.tiers < 1 || plus.tiers > BP_TIERS - 1) {
    out.push(`Premium Plus tiers: a whole number 1–${BP_TIERS - 1}.`);
  }
  out.push(...hardRuleProblems(pass, cfg));
  return out;
};

/**
 * The GDD rules DriftGame's schema refuses outright on a real pass (BF29 / BF30):
 * an item twice in the pass, more than 3 Drift Trails or 2 Rims, a category twice
 * in a tier or within 2 tiers on a track, and an item another real pass holds.
 * Rename Cards (`RNC-*`) may repeat. A test pass skips all of these, as in the game.
 */
export const hardRuleProblems = (pass: BpPass, cfg: BattlePassesConfig): string[] => {
  if (pass.test_rewards) return [];
  const out: string[] = [];
  for (const d of duplicateItems(pass)) {
    out.push(`Rule 14: ${d.code} is on ${d.at.join(" and ")}; each item once per pass.`);
  }
  const slots = slotsOf(pass);
  const trails = slots.filter((s) => s.cat === "TRL").length;
  if (trails > BP_MAX_TRAILS) out.push(`Rule 22: ${trails} Drift Trails; at most ${BP_MAX_TRAILS} per pass.`);
  const rims = slots.filter((s) => s.cat === "RIM").length;
  if (rims > BP_MAX_RIMS) out.push(`Rule 22: ${rims} standalone Rims; at most ${BP_MAX_RIMS} per pass.`);
  const clash = categoryClashes(slots);
  if (clash.length) {
    out.push(
      `Rule 20: same category twice in a tier or within 2 tiers on a track: ${clash.slice(0, 4).join("; ")}${
        clash.length > 4 ? ` and ${clash.length - 4} more` : ""
      }.`,
    );
  }
  for (const [code, other] of reusedFromOtherPasses(pass, cfg)) {
    out.push(`Rule 14: ${code} is already a reward of ${other}; every pass has its own items.`);
  }
  return out;
};

/** Every filled slot of the pass with its category (the placeholder's, else the id prefix). */
const slotsOf = (pass: BpPass) =>
  pass.tiers.flatMap((t) =>
    (["free", "premium"] as const).flatMap((track) => {
      const code = t[track];
      return code ? [{ tier: t.tier, track, code, cat: slotCategory(pass, code) }] : [];
    }),
  );

/** Rule 20 spacing, as DriftGame checks it: a category twice in one tier, or within 2 tiers on one track. */
const categoryClashes = (slots: readonly { tier: number; track: "free" | "premium"; cat: string }[]): string[] => {
  const clash: string[] = [];
  slots.forEach((a, i) =>
    slots.slice(i + 1).forEach((b) => {
      if (a.cat !== b.cat) return;
      const sameTier = a.tier === b.tier;
      const near = a.track === b.track && Math.abs(a.tier - b.tier) <= 2;
      if (sameTier || near) clash.push(`${a.cat} T${a.tier} ${a.track} / T${b.tier} ${b.track}`);
    }),
  );
  return clash;
};

/** Items of this real pass that another real pass already holds (Rename Cards exempt), with that pass's id. */
const reusedFromOtherPasses = (pass: BpPass, cfg: BattlePassesConfig): Map<string, string> => {
  const reused = new Map<string, string>();
  if (pass.test_rewards) return reused;
  const mine = new Set(
    pass.tiers.flatMap((t) => [t.free, t.premium]).filter((c): c is string => !!c && !isRenameCard(c)),
  );
  for (const o of cfg.passes) {
    if (o.id === pass.id || o.test_rewards) continue;
    for (const t of o.tiers) {
      for (const c of [t.free, t.premium]) {
        if (c && mine.has(c) && !reused.has(c)) reused.set(c, o.id);
      }
    }
  }
  return reused;
};

/** GDD Battle Pass rules that block Send for approval on a real pass (14 reuse, 18 blanks, 20 shape, 22 mix). */
export type BpRule = 14 | 18 | 20 | 22;

export type Check = { tone: "ok" | "warn" | "info"; text: string; rule?: BpRule };

const NEVER_TYPES = new Set([
  "currency",
  "xp",
  "combo",
  "number_plate_number",
  "companion",
  "emote",
  "post_match_stamp",
]);
const rarityOf = (item: CatalogItem | undefined) => item?.rarity ?? "";

/** The Checks panel: GDD content rules (Battle Pass S1 Rules #3, #7, #15–22) read from the pass. */
export const passChecks = (
  pass: BpPass,
  cfg: BattlePassesConfig,
  catalog: ReadonlyMap<string, CatalogItem>,
): Check[] => {
  const checks: Check[] = [];
  const add = (ok: boolean, text: string, rule?: BpRule) =>
    checks.push({ tone: ok ? "ok" : "warn", text: rule ? `Rule ${rule}: ${text}` : text, rule });
  const slots = pass.tiers.flatMap((t) =>
    (["free", "premium"] as const).flatMap((track) => {
      const code = t[track];
      return code ? [{ tier: t.tier, track, code, item: slotItem(pass, code, catalog), cat: slotCategory(pass, code) }] : [];
    }),
  );
  const prefix = (s: { cat: string }) => s.cat;

  const total = pass.tiers.length * cfg.tier_bpxp;
  add(
    pass.tiers.length === BP_TIERS && total === BP_TIERS * BP_TIER_BPXP,
    `${pass.tiers.length} tiers × ${cfg.tier_bpxp} BPXP = ${total.toLocaleString("en-US")} (GDD ${BP_TIERS} × ${BP_TIER_BPXP} = ${(
      BP_TIERS * BP_TIER_BPXP
    ).toLocaleString("en-US")})`,
  );
  const premium = pass.tiers.filter((t) => !!t.premium).length;
  add(premium === BP_TIERS, `Premium filled on ${premium} of ${BP_TIERS} tiers`);
  const free = pass.tiers.filter((t) => !!t.free).length;
  add(
    BP_TIERS - free === 10,
    `Free ${free} filled, ${BP_TIERS - free} blank (no fillers; the GDD keeps 10 blank)`,
    18,
  );
  add(pass.tiers[15]?.free === "RNC-001", "Rename Card RNC-001 on free tier 16", 22);

  const chr = slots.filter((s) => prefix(s) === "CHR");
  add(
    chr.length === 2 &&
      chr.some((s) => s.tier === 20 && s.track === "free") &&
      chr.some((s) => s.tier === 29 && s.track === "premium"),
    `Characters: Desert Rider outfits only (free T20, premium T29)${
      chr.length ? ` · found ${chr.map((s) => `T${s.tier} ${s.track}`).join(", ")}` : ""
    }`,
  );
  const rims = slots.filter((s) => prefix(s) === "RIM");
  const trails = slots.filter((s) => prefix(s) === "TRL").length;
  add(
    rims.length === BP_MAX_RIMS &&
      rims.some((s) => s.tier === 14 && rarityOf(s.item) === "rare") &&
      rims.some((s) => s.tier === 23 && rarityOf(s.item) === "epic") &&
      trails <= BP_MAX_TRAILS,
    `Rims: ${rims.length} standalone (${
      rims.map((s) => `T${s.tier} ${rarityOf(s.item) || "?"}`).join(", ") || "none"
    }; GDD T14 Rare, T23 Epic) · Drift Trails ${trails} (max ${BP_MAX_TRAILS})`,
    22,
  );
  const reserves = slots.filter((s) => BP_RESERVE_ITEMS.has(s.code));
  add(
    reserves.length === 0,
    reserves.length
      ? `Reserve items (Open Items #6, never released in a pass): ${reserves.map((s) => s.code).join(", ")}`
      : "No reserve item (Open Items #6)",
    14,
  );
  const pending = slots.filter((s) => placeholderOf(pass, s.code));
  if (pending.length) {
    checks.push({
      tone: "info",
      text: `${pending.length} placeholder items (art pending): they grant under their own id and show the stand-in art until the catalog row is live`,
    });
  }
  const carsFree = slots.filter((s) => prefix(s) === "CAR" && s.track === "free").length;
  const carsPrem = slots.filter((s) => prefix(s) === "CAR" && s.track === "premium").length;
  add(carsFree <= 1 && carsPrem <= 1, `Cars: ${carsFree} free + ${carsPrem} premium (max 2)`);
  const never = slots.filter(
    (s) =>
      (s.item?.assetType && NEVER_TYPES.has(s.item.assetType)) ||
      s.item?.source === "rank" ||
      !BP_CATEGORIES.has(prefix(s)),
  );
  add(
    never.length === 0,
    never.length
      ? `Not allowed in a pass (RC, XP, Companions, Emotes, Stamps, plate numbers): ${never.map((s) => s.code).join(", ")}`
      : "No RC, Companions, Emotes, Stamps, plate numbers or Rank Badges",
    22,
  );

  const loose = slots.filter((s) => s.item && !s.item.placeholder && s.item.source !== "bp" && !isRenameCard(s.code));
  // Another real pass that holds the item counts; test passes and Rename Cards (RNC-*) never do (as in the game).
  const reused = reusedFromOtherPasses({ ...pass, test_rewards: false }, cfg);
  add(
    loose.length === 0 && reused.size === 0,
    loose.length || reused.size
      ? `Items in the store or another pass: ${[
          ...loose.map((s) => s.code),
          ...[...reused].map(([c, id]) => `${c} (${id})`),
        ].join(", ")} (items never return after the grace week)`
      : "No item in the store or another pass",
    14,
  );
  const twice = duplicateItems(pass);
  add(
    twice.length === 0,
    twice.length
      ? `Same item twice in this pass: ${twice
          .map((d) => `${d.code} (${d.at.join(", ")})`)
          .join("; ")} (a player would get an item they already own)`
      : "Every item appears once in this pass",
    14,
  );
  addShapeChecks(slots, add);
  const sameMonth = cfg.passes.filter((p) => p.id !== pass.id && p.month === pass.month);
  add(
    sameMonth.length === 0 && MONTH.test(pass.month),
    sameMonth.length
      ? `${sameMonth.map((p) => p.id).join(", ")} already holds ${monthLabel(pass.month)}`
      : "One pass in this calendar month",
  );

  const prev = cfg.passes
    .filter((p) => p.id !== pass.id && !p.test_rewards && p.month < pass.month)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
  if (prev) {
    let match = 0;
    let all = 0;
    for (const t of pass.tiers) {
      const before = prev.tiers[t.tier - 1];
      if (!before) continue;
      for (const track of ["free", "premium"] as const) {
        all += 1;
        const a = t[track];
        const b = before[track];
        if (!a && !b) match += 1;
        else if (
          a &&
          b &&
          slotCategory(pass, a) === slotCategory(prev, b) &&
          rarityOf(slotItem(pass, a, catalog)) === rarityOf(slotItem(prev, b, catalog))
        ) {
          match += 1;
        }
      }
    }
    checks.push({ tone: "info", text: `Same shape as ${prev.id} (category and rarity per tier): ${match} of ${all} slots` });
  } else {
    checks.push({ tone: "info", text: "No earlier pass to compare the tier shape with" });
  }
  checks.push({
    tone: "info",
    text: `Max spend (Rules #8): day-one buyout ${dayOneBuyout(pass.prices).toLocaleString("en-US")} RG = Premium ${pass.prices.premium_rg.toLocaleString("en-US")} + the rest capped at ${pass.prices.catch_up.cap_rg.toLocaleString("en-US")} (GDD 2,700); catch-up closes at the cap`,
  });
  addPlusChecks(pass.prices, add);
  return checks;
};

/**
 * Items used on more than one slot of the pass (either track), with where:
 * `T2 premium`, `T30 free`. DriftGame's schema refuses this on a real pass since
 * BF30 (Rule 14); Rename Cards (`RNC-*`) may repeat.
 */
export const duplicateItems = (pass: BpPass): { code: string; at: string[] }[] => {
  const at = new Map<string, string[]>();
  for (const t of pass.tiers) {
    for (const track of ["free", "premium"] as const) {
      const code = t[track];
      if (code && !isRenameCard(code)) at.set(code, [...(at.get(code) ?? []), `T${t.tier} ${track}`]);
    }
  }
  return [...at].filter(([, where]) => where.length > 1).map(([code, where]) => ({ code, at: where }));
};

/**
 * Premium Plus against Premium and the catch-up cap (Rules #5a, #8; Ashish BF30 Q1 / Q5). DriftGame
 * accepts these prices, so they warn without blocking: it counts only Plus's RG over Premium toward the
 * cap, and hides Plus once less than that is left of the cap.
 */
const addPlusChecks = (p: BpPrices, add: (ok: boolean, text: string) => void) => {
  const plus = plusOf(p);
  const extra = plusExtra(p);
  const cap = p.catch_up.cap_rg;
  const rg = (n: number) => `${n.toLocaleString("en-US")} RG`;
  if (extra <= 0) {
    add(
      false,
      `Premium Plus ${rg(plus.rg)} is not above Premium ${rg(p.premium_rg)}: its ${plus.tiers} tiers come free and count nothing toward the catch-up cap (GDD 1,250 = 1,200 + 50)`,
    );
  } else if (extra > cap) {
    add(
      false,
      `Premium Plus is never offered: its ${rg(extra)} over Premium is more than the catch-up cap ${rg(cap)}`,
    );
  } else {
    add(
      true,
      // Rule 8 wording (reply note 11): "50 RG counts toward the 1,500 RG cap; 1,450 left after Plus".
      `Premium Plus's ${rg(extra)} counts toward the ${rg(cap)} cap; ${rg(cap - extra)} left after Plus`,
    );
  }
  const separate = plusSeparate(p);
  add(
    plus.rg < separate,
    plus.rg < separate
      ? `Premium Plus saves ${rg(separate - plus.rg)} on Premium + ${plus.tiers} tiers bought separately (${rg(separate)})`
      : `Premium Plus ${rg(plus.rg)} saves nothing on Premium + ${plus.tiers} tiers bought separately (${rg(separate)})`,
  );
};

/** Rule 20 premium milestones (BF30): tier, id category (and rarity where the GDD names one). */
const MILESTONES: { tier: number; category: string; rarity?: string; label: string }[] = [
  { tier: 1, category: "CAR", rarity: "legendary", label: "Legendary car" },
  { tier: 6, category: "TTL", label: "Title" },
  { tier: 12, category: "EXH", label: "Exhaust" },
  { tier: 18, category: "HRN", label: "Horn" },
  { tier: 24, category: "ENG", label: "Engine" },
  // Rule 20 / Rule 21: premium T29 is an outfit of the default character (CHR).
  { tier: 29, category: "CHR", label: "outfit" },
  { tier: 30, category: "TRL", rarity: "royal", label: "Royal trail" },
];

type Slot = { tier: number; track: "free" | "premium"; code: string; item: CatalogItem | undefined; cat: string };

/**
 * Rule 20: premium milestones, and no category (id prefix, as DriftGame's
 * schema checks it) twice in a tier or within 2 tiers on one track. Both block
 * Send on a real pass; the GDD's 30-tier BP1 / BP2 / S1 pass them (BF30).
 */
const addShapeChecks = (slots: Slot[], add: (ok: boolean, text: string, rule?: BpRule) => void) => {
  const miss = MILESTONES.filter((m) => {
    const s = slots.find((x) => x.tier === m.tier && x.track === "premium");
    return !s || s.cat !== m.category || (!!m.rarity && rarityOf(s.item) !== m.rarity);
  }).map((m) => `T${m.tier} ${m.label}`);
  add(
    miss.length === 0,
    miss.length
      ? `Premium milestones missing: ${miss.join(", ")}`
      : `Premium milestones: ${MILESTONES.map((m) => `T${m.tier} ${m.label}`).join(", ")}`,
    20,
  );
  const clash = categoryClashes(slots);
  add(
    clash.length === 0,
    clash.length
      ? `Same category twice in a tier or within 2 tiers on a track: ${clash.slice(0, 6).join("; ")}${
          clash.length > 6 ? ` and ${clash.length - 6} more` : ""
        }`
      : "No category twice in a tier or within 2 tiers on a track",
    20,
  );
};

/**
 * Checks that block Send for approval: a failed Rule 14 / 18 / 20 / 22 check
 * on a real pass. A test pass is never blocked (warnings only). The ones the
 * game refuses outright also block Save draft (`hardRuleProblems`).
 */
export const sendBlockers = (pass: BpPass, checks: readonly Check[]): Check[] =>
  pass.test_rewards ? [] : checks.filter((c) => c.tone === "warn" && c.rule !== undefined);

/** Ids of passes the draft adds or changes against the live config: where the approval badge goes. */
export const changedPassIds = (draft: BattlePassesConfig, live: BattlePassesConfig | null): string[] =>
  draft.passes
    .filter((p) => {
      const before = live?.passes.find((l) => l.id === p.id);
      return !before || JSON.stringify(before) !== JSON.stringify(p);
    })
    .map((p) => p.id);

export const RARITY_COLOR: Record<string, string> = {
  common: "#64748b",
  uncommon: "#16a34a",
  rare: "#2563eb",
  epic: "#9333ea",
  legendary: "#d97706",
  royal: "#be123c",
};

export const rarityLabel = (rarity: string | null | undefined) =>
  rarity ? rarity.charAt(0).toUpperCase() + rarity.slice(1) : "";

/**
 * Mirror of DriftGame `liveBattlePassChange` (Rules #24): why saving this
 * config needs Bilkesh / LEAD approval, or null. The game decides; this only
 * tells the editor what to expect.
 */
export const approvalPreview = (
  next: BattlePassesConfig,
  current: BattlePassesConfig,
  at: Date = new Date(),
): string | null => {
  const month = riyadhMonth(at);
  const after = new Map(next.passes.map((p) => [p.id, p]));
  const live = current.passes
    .filter((p) => p.month <= month && JSON.stringify(p) !== JSON.stringify(after.get(p.id)))
    .map((p) => p.id);
  const prices = next.passes
    .filter((p) => {
      const before = current.passes.find((c) => c.id === p.id);
      return !before || JSON.stringify(before.prices) !== JSON.stringify(p.prices);
    })
    .map((p) => p.id);
  const why: string[] = [];
  if (live.length > 0) why.push(`live pass change: ${live.join(", ")}`);
  if (prices.length > 0) why.push(`pass prices: ${prices.join(", ")}`);
  if (next.grace_days !== current.grace_days || next.tier_bpxp !== current.tier_bpxp) {
    why.push("pass rules (tier BPXP / grace days)");
  }
  return why.length > 0 ? why.join("; ") : null;
};

/**
 * The pass in `cfg` with this id replaced, or appended when it is new. The whole
 * key is saved, so every other pass also drops a stored 10-tier pack (`ten_rg`),
 * which DriftGame refuses since BF30.
 */
export const withPass = (cfg: BattlePassesConfig, pass: BpPass): BattlePassesConfig => {
  const clean = (p: BpPass) => ("ten_rg" in (p.prices.catch_up as object) ? { ...p, prices: bf30Prices(p.prices) } : p);
  return {
    ...cfg,
    passes: cfg.passes.some((p) => p.id === pass.id)
      ? cfg.passes.map((p) => (p.id === pass.id ? pass : clean(p)))
      : [...cfg.passes.map(clean), pass],
  };
};

/** Other passes in `cfg` that still carry the removed 10-tier pack (dropped when this pass is saved). */
export const passesWithTenPack = (cfg: BattlePassesConfig, exceptId: string) =>
  cfg.passes.filter((p) => p.id !== exceptId && "ten_rg" in (p.prices.catch_up as object)).map((p) => p.id);

/** What the Review change panel lists for tiers: the track, old and new item. */
export const tierChanges = (before: BpPass | undefined, after: BpPass) =>
  after.tiers.flatMap((t) =>
    (["free", "premium"] as const).flatMap((track) => {
      const old = before?.tiers[t.tier - 1]?.[track] ?? null;
      const now = t[track] || null;
      return old === now ? [] : [{ tier: t.tier, track, before: old, after: now }];
    }),
  );
