import { ROLE_LABEL } from "../../lib/access/role-labels";
import type { EconomyConfig, MissionBoardsConfig, MissionDef } from "./game-config.type";
import type { ConfigCheck, ReviewInfo } from "./components/ReviewPanels";

/** BPXP a pass needs for its last tier (BF30: 30 tiers × 170 BPXP). */
export const LAST_TIER_BPXP = 5100;
/** Mission Machine Overview #3: RC a pass's boards pay. */
export const PASS_RC = 2640;

export type MissionRcTable = EconomyConfig["mission_rc_table"];

/** ADM-48 "Review change" panel text (board, Mission Machine). */
export const MISSION_REVIEW: ReviewInfo = {
  applies: "Next mission reset · progress kept",
  whoEdits: "Design or Admin",
  approval: `${ROLE_LABEL.lead} approves`,
  review: ROLE_LABEL.design,
};

const RANK: Record<MissionDef["difficulty"], number> = { easy: 0, medium: 1, hard: 2 };
const num = (n: number) => n.toLocaleString("en-US");

/** Week (1–4) of a mission inside its pass board. */
function weekIn(missions: MissionDef[]) {
  const first = (t: MissionDef["type"]) =>
    Math.min(...missions.filter((m) => m.type === t).map((m) => m.index));
  const w = first("weekly");
  const d = first("daily");
  return (m: MissionDef) =>
    m.type === "weekly" ? m.index - w + 1 : Math.floor((m.index - d) / 7) + 1;
}

/** R13: BPXP rises with difficulty within a week, and never falls week to week. */
function rampBroken(missions: MissionDef[]): boolean {
  const weekOf = weekIn(missions);
  for (const type of ["daily", "weekly"] as const) {
    const list = missions.filter((m) => m.type === type);
    const range = (week: number, d: MissionDef["difficulty"]) => {
      const xp = list.filter((m) => weekOf(m) === week && m.difficulty === d).map((m) => m.bpxp);
      return xp.length ? { min: Math.min(...xp), max: Math.max(...xp) } : null;
    };
    const weeks = [...new Set(list.map(weekOf))].sort((a, b) => a - b);
    const ds = (Object.keys(RANK) as MissionDef["difficulty"][]).sort((a, b) => RANK[a] - RANK[b]);
    for (const week of weeks) {
      for (let i = 1; i < ds.length; i++) {
        const lo = range(week, ds[i - 1]);
        const hi = range(week, ds[i]);
        if (lo && hi && hi.min <= lo.max) return true;
      }
    }
    for (const d of ds) {
      for (let i = 1; i < weeks.length; i++) {
        const prev = range(weeks[i - 1], d);
        const cur = range(weeks[i], d);
        if (prev && cur && cur.min < prev.max) return true;
      }
    }
  }
  return false;
}

/**
 * The ADM-48 board's 7 "Checks" lines, computed from the draft. RC comes from
 * Economy values (ADM-42); until it loads the RC lines read as info. The game
 * refuses a board that breaks the rules; this only shows it earlier.
 */
export function missionBoardChecks(value: MissionBoardsConfig, rcTable: MissionRcTable | null): ConfigCheck[] {
  const passes = value.passes.map((p) => ({
    ...p,
    bpxp: p.missions.reduce((n, m) => n + m.bpxp, 0),
    rc: rcTable ? p.missions.reduce((n, m) => n + rcTable[m.type][m.difficulty], 0) : null,
  }));
  const low = passes.reduce<(typeof passes)[number] | null>((a, p) => (!a || p.bpxp < a.bpxp ? p : a), null);
  const pct = (bpxp: number) => Math.round((bpxp / LAST_TIER_BPXP) * 100);
  const rcOf = (type: MissionDef["type"]) => (p: (typeof passes)[number]) =>
    rcTable ? p.missions.filter((m) => m.type === type).reduce((n, m) => n + rcTable[type][m.difficulty], 0) : 0;

  const slotClash = passes.flatMap((p) => {
    const byDay = new Map<number, MissionDef[]>();
    p.missions.filter((m) => m.type === "daily").forEach((m) => byDay.set(m.index, [...(byDay.get(m.index) ?? []), m]));
    return [...byDay.values()]
      .filter((day) => new Set(day.map((m) => m.task_type)).size < day.length)
      .map((day) => day[0].id);
  });
  const streakBad = passes.flatMap((p) =>
    p.missions.filter((m) => m.task_type === "SR6" && m.mode !== "drift_duel").map((m) => m.id),
  );

  return [
    {
      ok: !!low && low.bpxp >= LAST_TIER_BPXP,
      text: low
        ? `Board BPXP ${num(low.bpxp)} ${low.bpxp >= LAST_TIER_BPXP ? "≥" : "<"} ${num(LAST_TIER_BPXP)} for tier 30 (${pct(low.bpxp)}%)`
        : "No pass boards",
      detail: passes.map((p) => `${p.name}: ${num(p.bpxp)} BPXP (${pct(p.bpxp)}%)`).join(" · "),
    },
    {
      ok: rcTable ? passes.every((p) => p.rc === PASS_RC) : null,
      text: rcTable
        ? `RC ${num(PASS_RC)} per pass${passes[0] ? ` (${num(rcOf("daily")(passes[0]))} + ${num(rcOf("weekly")(passes[0]))})` : ""}`
        : `RC ${num(PASS_RC)} per pass (Economy values loading)`,
      detail: rcTable ? passes.map((p) => `${p.name}: ${num(p.rc ?? 0)} RC`).join(" · ") : undefined,
    },
    {
      ok: rcTable ? true : null,
      text: "RC matches Economy values (ADM-42)",
      detail: "RC is read from Economy values by difficulty; it is not stored on the board.",
    },
    {
      ok: slotClash.length === 0,
      text: "Two daily slots never share a task type",
      detail: slotClash.length ? `Clash: ${slotClash.slice(0, 6).join(", ")}` : undefined,
    },
    {
      ok: passes.every((p) => !rampBroken(p.missions)),
      text: "BPXP rises with difficulty and week",
    },
    {
      ok: streakBad.length === 0,
      text: "SR6 streaks Drift Duel only",
      detail: streakBad.length ? `Not Drift Duel: ${streakBad.slice(0, 6).join(", ")}` : undefined,
    },
    { ok: null, text: "Days 29–31 repeat week 4", detail: "The game repeats the week-4 board; nothing to set here." },
  ];
}
