import type { LocalizedText, SeasonDef } from "../game-config/game-config.type";
import {
  BP_CHAPTER_SIZE,
  BP_PLUS_DEFAULT,
  BP_TIERS,
  type BattlePassesConfig,
  type BpPrices,
  type BpPass,
  type CatalogItem,
  type PassStatus,
} from "./battle-pass.type";

const ITEM_CODE = /^[A-Z]{3}-\d{3}$/;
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
    chapters: (last?.chapters ?? []).map((c) => ({ ...c, name: { ...c.name } })),
    tiers: Array.from({ length: BP_TIERS }, (_, i) => ({ tier: i + 1, free: null, premium: "" })),
    prices: structuredClone(
      last?.prices ?? {
        premium_rg: 1200,
        catch_up: { one_rg: 60, five_rg: 275, ten_rg: 500, per_tier_rg: 50, cap_rg: 2500 },
        premium_plus: { ...BP_PLUS_DEFAULT },
      },
    ),
  };
};

/** Tabs for tiers 1–10, 11–20 … with the pass's chapter name when it has one. */
export const chapterTabs = (pass: BpPass) =>
  Array.from({ length: BP_TIERS / BP_CHAPTER_SIZE }, (_, i) => {
    const from = i * BP_CHAPTER_SIZE + 1;
    const to = from + BP_CHAPTER_SIZE - 1;
    const chapter = pass.chapters.find((c) => c.from === from && c.to === to);
    return { from, to, name: chapter?.name.en ?? "" };
  });

/** The pass's Premium Plus (the game's default when the stored pass has none). */
export const plusOf = (p: BpPrices) => p.premium_plus ?? BP_PLUS_DEFAULT;

/** RG for `n` catch-up tiers bought on their own (the 1 / 5 / 10 packs, else per tier with the cap). */
export const catchUpPrice = (n: number, p: BpPrices) =>
  n === 1
    ? p.catch_up.one_rg
    : n === 5
      ? p.catch_up.five_rg
      : n === 10
        ? p.catch_up.ten_rg
        : Math.min(p.catch_up.cap_rg, n * p.catch_up.per_tier_rg);

/** Premium + the Plus tiers bought separately (the struck price on PRG-08: 1,200 + 500 = 1,700). */
export const plusSeparate = (p: BpPrices) => p.premium_rg + catchUpPrice(plusOf(p).tiers, p);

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
  const bad = new Set<string>();
  pass.tiers.forEach((t) => {
    for (const code of [t.free, t.premium]) {
      if (!code) continue;
      if (!ITEM_CODE.test(code)) bad.add(`${code} is not an item id like DEC-051 (tier ${t.tier}).`);
      else if (catalog.size > 0 && !catalog.has(code)) bad.add(`${code} is not in the catalog (tier ${t.tier}).`);
    }
    if (!t.premium) bad.add(`Tier ${t.tier}: the Premium item is required.`);
  });
  out.push(...bad);
  const p = pass.prices;
  const price = (label: string, value: number, max: number) => {
    if (!Number.isInteger(value) || value < 1 || value > max) {
      out.push(`${label}: a whole number 1–${max.toLocaleString("en-US")} RG.`);
    }
  };
  price("Premium unlock", p.premium_rg, 100_000);
  price("Catch-up 1 tier", p.catch_up.one_rg, 100_000);
  price("Catch-up 5 tiers", p.catch_up.five_rg, 100_000);
  price("Catch-up 10 tiers", p.catch_up.ten_rg, 100_000);
  price("Complete remaining, per tier", p.catch_up.per_tier_rg, 100_000);
  price("Complete remaining, cap", p.catch_up.cap_rg, 1_000_000);
  const plus = plusOf(p);
  price("Premium Plus", plus.rg, 100_000);
  if (!Number.isInteger(plus.tiers) || plus.tiers < 1 || plus.tiers > BP_TIERS - 1) {
    out.push(`Premium Plus tiers: a whole number 1–${BP_TIERS - 1}.`);
  }
  return out;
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
      return code ? [{ tier: t.tier, track, code, item: catalog.get(code) }] : [];
    }),
  );
  const prefix = (s: { code: string }) => s.code.slice(0, 3);

  const total = pass.tiers.length * cfg.tier_bpxp;
  add(
    pass.tiers.length === BP_TIERS && total === 5000,
    `${pass.tiers.length} tiers × ${cfg.tier_bpxp} BPXP = ${total.toLocaleString("en-US")}`,
  );
  const premium = pass.tiers.filter((t) => !!t.premium).length;
  add(premium === BP_TIERS, `Premium filled on ${premium} of ${BP_TIERS} tiers`);
  const free = pass.tiers.filter((t) => !!t.free).length;
  add(
    BP_TIERS - free === 18,
    `Free ${free} filled, ${BP_TIERS - free} blank (no fillers; the GDD keeps 18 blank)`,
    18,
  );
  add(pass.tiers[25]?.free === "RNC-001", "Rename Card RNC-001 on free tier 26", 22);

  const chr = slots.filter((s) => prefix(s) === "CHR");
  add(
    chr.length === 2 &&
      chr.some((s) => s.tier === 20 && s.track === "free") &&
      chr.some((s) => s.tier === 49 && s.track === "premium"),
    `Characters: Desert Rider outfits only (free T20, premium T49)${
      chr.length ? ` · found ${chr.map((s) => `T${s.tier} ${s.track}`).join(", ")}` : ""
    }`,
  );
  const rims = slots.filter((s) => prefix(s) === "RIM");
  const trails = slots.filter((s) => prefix(s) === "TRL").length;
  add(
    rims.length === 2 &&
      rims.some((s) => s.tier === 21 && rarityOf(s.item) === "rare") &&
      rims.some((s) => s.tier === 36 && rarityOf(s.item) === "epic") &&
      trails <= 4,
    `Rims: ${rims.length} standalone (${
      rims.map((s) => `T${s.tier} ${rarityOf(s.item) || "?"}`).join(", ") || "none"
    }; GDD T21 Rare, T36 Epic) · Drift Trails ${trails} (max 4)`,
    22,
  );
  const carsFree = slots.filter((s) => prefix(s) === "CAR" && s.track === "free").length;
  const carsPrem = slots.filter((s) => prefix(s) === "CAR" && s.track === "premium").length;
  add(carsFree <= 1 && carsPrem <= 1, `Cars: ${carsFree} free + ${carsPrem} premium (max 2)`);
  const never = slots.filter(
    (s) =>
      (s.item?.assetType && NEVER_TYPES.has(s.item.assetType)) ||
      s.item?.source === "rank" ||
      ["EMO", "STP", "CMP"].includes(prefix(s)),
  );
  add(
    never.length === 0,
    never.length
      ? `Not allowed in a pass (RC, XP, Companions, Emotes, Stamps, plate numbers): ${never.map((s) => s.code).join(", ")}`
      : "No RC, Companions, Emotes, Stamps, plate numbers or Rank Badges",
    22,
  );

  const loose = slots.filter((s) => s.item && s.item.source !== "bp" && s.code !== "RNC-001");
  // Another pass that holds the item counts unless that pass is a test pass; RNC-001 is always exempt.
  const others = cfg.passes.filter((p) => p.id !== pass.id && !p.test_rewards);
  const reused = new Map<string, string>();
  for (const o of others) {
    for (const t of o.tiers) {
      for (const c of [t.free, t.premium]) {
        if (c && c !== "RNC-001" && slots.some((s) => s.code === c)) reused.set(c, o.id);
      }
    }
  }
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
        else if (a && b && a.slice(0, 3) === b.slice(0, 3) && rarityOf(catalog.get(a)) === rarityOf(catalog.get(b))) {
          match += 1;
        }
      }
    }
    checks.push({ tone: "info", text: `Same shape as ${prev.id} (category and rarity per tier): ${match} of ${all} slots` });
  } else {
    checks.push({ tone: "info", text: "No earlier pass to compare the tier shape with" });
  }
  return checks;
};

/**
 * Items used on more than one slot of the pass (either track), with where:
 * `T2 premium`, `T30 free`. DriftGame's schema does not reject this (hand-off #32).
 */
export const duplicateItems = (pass: BpPass): { code: string; at: string[] }[] => {
  const at = new Map<string, string[]>();
  for (const t of pass.tiers) {
    for (const track of ["free", "premium"] as const) {
      const code = t[track];
      if (code) at.set(code, [...(at.get(code) ?? []), `T${t.tier} ${track}`]);
    }
  }
  return [...at].filter(([, where]) => where.length > 1).map(([code, where]) => ({ code, at: where }));
};

/** Rule 20 premium milestones: tier, category (and rarity where the GDD names one). */
const MILESTONES: { tier: number; category: string; rarity?: string; label: string }[] = [
  { tier: 1, category: "car", rarity: "legendary", label: "Legendary car" },
  { tier: 10, category: "title", label: "Title" },
  { tier: 20, category: "exhaust", label: "Exhaust" },
  { tier: 30, category: "horn", label: "Horn" },
  { tier: 40, category: "engine", label: "Engine" },
  { tier: 50, category: "trail", rarity: "royal", label: "Royal trail" },
];
const PREFIX_CATEGORY: Record<string, string> = {
  CAR: "car",
  TTL: "title",
  TRL: "trail",
  RIM: "rims",
  EXH: "exhaust",
  HRN: "horn",
  ENG: "engine",
};

/** Item category for the tier-shape rule: the kit slot when the catalog has one, else the id prefix. */
const categoryOf = (code: string, item: CatalogItem | undefined) =>
  item?.kitSlot ?? PREFIX_CATEGORY[code.slice(0, 3)] ?? code.slice(0, 3);

type Slot = { tier: number; track: "free" | "premium"; code: string; item: CatalogItem | undefined };

/**
 * Rule 20: premium milestones (blocks Send), and no category twice in a tier or
 * within 2 tiers on one track. The spacing line warns only: the GDD's own BP1/BP2
 * have decals at T6 free + T6/T8/T9 premium (open question to Ashish).
 */
const addShapeChecks = (slots: Slot[], add: (ok: boolean, text: string, rule?: BpRule) => void) => {
  const miss = MILESTONES.filter((m) => {
    const s = slots.find((x) => x.tier === m.tier && x.track === "premium");
    return !s || categoryOf(s.code, s.item) !== m.category || (!!m.rarity && rarityOf(s.item) !== m.rarity);
  }).map((m) => `T${m.tier} ${m.label}`);
  add(
    miss.length === 0,
    miss.length
      ? `Premium milestones missing: ${miss.join(", ")}`
      : "Premium milestones: T1 Legendary car, T10 Title, T20 Exhaust, T30 Horn, T40 Engine, T50 Royal trail",
    20,
  );
  const clash: string[] = [];
  const cat = slots.map((s) => ({ ...s, cat: categoryOf(s.code, s.item) }));
  cat.forEach((a, i) =>
    cat.slice(i + 1).forEach((b) => {
      if (a.cat !== b.cat) return;
      const sameTier = a.tier === b.tier;
      const near = a.track === b.track && Math.abs(a.tier - b.tier) <= 2;
      if (sameTier || near) clash.push(`${a.cat} T${a.tier} ${a.track} / T${b.tier} ${b.track}`);
    }),
  );
  add(
    clash.length === 0,
    clash.length
      ? `Same category twice in a tier or within 2 tiers on a track: ${clash.slice(0, 6).join("; ")}${
          clash.length > 6 ? ` and ${clash.length - 6} more` : ""
        }`
      : "No category twice in a tier or within 2 tiers on a track",
  );
};

/**
 * Checks that block Send for approval: a failed Rule 14 / 18 / 20 / 22 check
 * on a real pass. A test pass is never blocked (warnings only), and Save
 * draft is never blocked by these.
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

/** The pass in `cfg` with this id replaced, or appended when it is new. */
export const withPass = (cfg: BattlePassesConfig, pass: BpPass): BattlePassesConfig => ({
  ...cfg,
  passes: cfg.passes.some((p) => p.id === pass.id)
    ? cfg.passes.map((p) => (p.id === pass.id ? pass : p))
    : [...cfg.passes, pass],
});

/** What the Review change panel lists for tiers: the track, old and new item. */
export const tierChanges = (before: BpPass | undefined, after: BpPass) =>
  after.tiers.flatMap((t) =>
    (["free", "premium"] as const).flatMap((track) => {
      const old = before?.tiers[t.tier - 1]?.[track] ?? null;
      const now = t[track] || null;
      return old === now ? [] : [{ tier: t.tier, track, before: old, after: now }];
    }),
  );
