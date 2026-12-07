import Alert from "@mui/material/Alert";
import type { DifficultyRc, EconomyConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";
import type { ConfigCheck } from "./ReviewPanels";

const DIFFICULTIES = ["easy", "medium", "hard"] as const;

/**
 * Missions per pass by difficulty (Mission Machine R8/R9; Analytics AC-21):
 * daily 28 days × 2 slots = 16 Easy / 24 Medium / 16 Hard; weekly 4 weeks ×
 * 6 tasks = 8 / 8 / 8.
 */
const PER_PASS: Record<"daily" | "weekly", DifficultyRc> = {
  daily: { easy: 16, medium: 24, hard: 16 },
  weekly: { easy: 8, medium: 8, hard: 8 },
};

/** Mission Machine Overview #3: the RC budget per pass. */
const PASS_BUDGET = 2640;

const passRc = (cadence: "daily" | "weekly", rc: DifficultyRc) =>
  DIFFICULTIES.reduce((sum, d) => sum + PER_PASS[cadence][d] * rc[d], 0);

/** The board's Checks list for the economy key (ADM-42). */
export const economyChecks = (value: EconomyConfig): ConfigCheck[] => {
  const table = value.mission_rc_table;
  const total = passRc("daily", table.daily) + passRc("weekly", table.weekly);
  const rcValues = [
    value.level_up_rc,
    value.base_pay_rc,
    value.ach_tier_rc,
    value.rank_promotion_rc,
    value.rc_daily_alert,
    value.regular_rc_per_day ?? 0,
    ...DIFFICULTIES.flatMap((d) => [table.daily[d], table.weekly[d]]),
  ];
  return [
    { ok: rcValues.every((n) => Number.isInteger(n) && n >= 0), text: "Whole RC, 0 or more" },
    { ok: null, text: "GDD reference filled", detail: "Asked when you save" },
    {
      ok: total === PASS_BUDGET,
      text: "Mission RC per pass = 2,640 (1,280 daily + 1,360 weekly)",
      detail: `Now ${total.toLocaleString()}`,
    },
    { ok: null, text: "Matches the value in that GDD row" },
    { ok: null, text: "Economy dashboards compare against the new model" },
  ];
};

/**
 * ADM-42 Economy values (`economy` key, DESIGN and ADMIN edit). Economy values
 * are design changes (LC-R2): saving asks for the GDD reference.
 */
const EconomyForm = ({ value, onChange, disabled }: ConfigFormProps<EconomyConfig>) => {
  const table = value.mission_rc_table;
  const setRc = (cadence: "daily" | "weekly", d: (typeof DIFFICULTIES)[number], rc: number) =>
    onChange({
      ...value,
      mission_rc_table: { ...table, [cadence]: { ...table[cadence], [d]: rc } },
    });
  const daily = passRc("daily", table.daily);
  const weekly = passRc("weekly", table.weekly);

  return (
    <div className="flex flex-col gap-3">
      <Alert severity="info">
        The Prosperity Index (ADM-06a) steers overall income. Use it for income level; change
        these values only for a design change.
      </Alert>
      <p className="font-semibold">RC values</p>
      <div className="flex flex-wrap gap-3">
        <NumberField label="Level-up RC" min={0} max={100000} value={value.level_up_rc}
          disabled={disabled} width={260}
          helper="GDD default 50 RC per level-up, one time (Level Rewards, Currency System #1)"
          onChange={(next) => onChange({ ...value, level_up_rc: next ?? 0 })} />
        <NumberField label="Base pay RC" min={0} max={100000} value={value.base_pay_rc}
          disabled={disabled} width={260}
          helper="GDD default 10 RC per completed Drift Duel or Elimination match. None on quit or disconnect, or in Training, Drift Club or Custom Rooms."
          onChange={(next) => onChange({ ...value, base_pay_rc: next ?? 0 })} />
        <NumberField label="Achievement tier RC" min={0} max={100000} value={value.ach_tier_rc}
          disabled={disabled} width={260}
          helper="GDD default 100 RC with every achievement tier, plus its Player Title (Achievements #2)."
          onChange={(next) => onChange({ ...value, ach_tier_rc: next ?? 0 })} />
        <NumberField label="Rank promotion RC" min={0} max={100000} value={value.rank_promotion_rc}
          disabled={disabled} width={260}
          helper="GDD default 200 RC on every full-rank promotion, every season, re-climbs after the soft reset included (Rank Rewards #3)."
          onChange={(next) => onChange({ ...value, rank_promotion_rc: next ?? 0 })} />
        <NumberField label="Daily RC alert" min={1} max={1000000} value={value.rc_daily_alert}
          disabled={disabled} width={260}
          helper="GDD default 360 RC earned per active Captain per day (model 300 + 20%). Raises an alert only; never caps earnings (Analytics › Alerts)."
          onChange={(next) => onChange({ ...value, rc_daily_alert: next ?? 1 })} />
        <NumberField label="Regular RC per day" min={1} max={100000}
          value={value.regular_rc_per_day ?? 320} disabled={disabled} width={260}
          helper='GDD default 320 RC a day for a Regular player (Currency System, Tycoon Economy). Used for the Wishlist "about N days away" estimate when a Captain has fewer than 7 days of income history. Never changes payouts.'
          onChange={(next) => onChange({ ...value, regular_rc_per_day: next ?? 1 })} />
      </div>

      <div className="flex items-baseline gap-3">
        <p className="font-semibold">Mission RC</p>
        <span className="text-sm text-slate-500">{(daily + weekly).toLocaleString()} RC per pass</span>
      </div>
      <table className="text-sm" aria-label="Mission RC by difficulty">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1 pr-6">Board</th>
            <th className="py-1 pr-6">Easy</th>
            <th className="py-1 pr-6">Medium</th>
            <th className="py-1 pr-6">Hard</th>
            <th className="py-1">Per pass</th>
          </tr>
        </thead>
        <tbody>
          {(["daily", "weekly"] as const).map((cadence) => (
            <tr key={cadence} className="border-t border-slate-100">
              <td className="py-2 pr-6">{cadence === "daily" ? "Daily · 2 slots" : "Weekly · 6 tasks"}</td>
              {DIFFICULTIES.map((d) => (
                <td key={d} className="py-2 pr-6">
                  <NumberField label={`${cadence} ${d}`} min={0} max={100000}
                    value={table[cadence][d]} disabled={disabled} width={120} helper=" "
                    onChange={(next) => setRc(cadence, d, next ?? 0)} />
                </td>
              ))}
              <td className="py-2">{(cadence === "daily" ? daily : weekly).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {daily + weekly !== PASS_BUDGET && (
        <Alert severity="warning">
          Mission RC per pass is {(daily + weekly).toLocaleString()}; the GDD budget is{" "}
          {PASS_BUDGET.toLocaleString()} (1,280 daily + 1,360 weekly).
        </Alert>
      )}
      <p className="text-sm text-slate-500">
        Daily: days 1–2 Easy · 3–5 Medium · 6–7 Hard. Weekly: SR3/SR4 Easy · SR1/SR2 Medium ·
        SR5/SR6 Hard. SR1 Play Time counts match time (match start → match end, elimination or
        win); lobby and waiting time do not count. BPXP per mission is edited on the Mission
        boards (ADM-48).
      </p>

      <div className="text-sm flex flex-col gap-1">
        <p className="font-semibold">How the values combine</p>
        <span>Match RC: (EXP ÷ 5, rounded down + Base pay) × Prosperity Index</span>
        <span>Level-up RC: Level-up RC × Prosperity Index</span>
        <span>Mission RC: Table value × Prosperity Index</span>
        <span>Rounding: rounded down after the Index, per payout</span>
        <span className="text-slate-500">
          Not here: EXP tables, RXP, LXP, BPXP, Daily Reward amounts and prices. Those live in
          the GDD and their own config.
        </span>
      </div>
    </div>
  );
};

export default EconomyForm;
