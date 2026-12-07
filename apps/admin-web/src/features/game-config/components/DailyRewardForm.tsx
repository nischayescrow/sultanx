import { useRef } from "react";
import Paper from "@mui/material/Paper";
import type { DailyRewardConfig, FixedDay } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import type { ConfigCheck } from "./ReviewPanels";
import { NumberField, Toggle } from "./fields";

const FIXED_DAYS: { key: keyof DailyRewardConfig["days"]; day: number; weekday: string }[] = [
  { key: "day1", day: 1, weekday: "Monday" },
  { key: "day2", day: 2, weekday: "Tuesday" },
  { key: "day4", day: 4, weekday: "Thursday" },
  { key: "day6", day: 6, weekday: "Saturday · GCC weekend" },
];

/**
 * Daily Reward GDD boost when a day is switched to a boost day (R3, Ashish row 37):
 * Day 2 = 2× LXP for 2 h, Day 6 = 2× LXP for 4 h, LXP only. Other days fall back to 2 h.
 */
const DEFAULT_BOOST_HOURS: Partial<Record<keyof DailyRewardConfig["days"], number>> = { day2: 2, day6: 4 };
const defaultBoost = (key: keyof DailyRewardConfig["days"]) => ({
  multiplier: 2,
  duration_s: (DEFAULT_BOOST_HOURS[key] ?? 2) * 3600,
});

/** Board copy (ADM-44). */
export const DAILY_FIXED_COPY = {
  boostNote:
    "The boost multiplies LXP only, never RC or RXP. Its timer starts on claim. It does not stack with an LXP Boost weekend: the higher multiplier applies.",
} as const;

/** Total RC of the fixed days in one week (board: "350 RC per week"). */
export const weeklyRc = (value: DailyRewardConfig) =>
  FIXED_DAYS.reduce((sum, { key }) => sum + value.days[key].rc, 0);

/** Checks for the fixed days: one reward per day is worked out, the rest are rules. */
export const dailyFixedChecks = (value: DailyRewardConfig): ConfigCheck[] => [
  {
    ok: FIXED_DAYS.every(({ key }) => value.days[key].rc > 0 !== (value.days[key].lxp_boost !== null)),
    text: "One reward per day, never combined (RC or a boost)",
  },
  { ok: null, text: "Boosts multiply LXP only" },
  { ok: null, text: "RC days are multiplied by the Prosperity Index" },
];

/**
 * Daily Reward fixed days (Daily_Reward GDD, R3): RC and LXP-boost days, the
 * same every week. Days 3, 5 and 7 are per week (`daily_reward_weeks`,
 * DailyRewardWeeksForm).
 */
const DailyRewardForm = ({ value, onChange, disabled }: ConfigFormProps<DailyRewardConfig>) => {
  const setDay = (key: keyof DailyRewardConfig["days"], next: FixedDay) =>
    onChange({ ...value, days: { ...value.days, [key]: next } });
  // R13 (the game's fixedDaySchema refine): RC or a boost, never both, never neither. Switching a
  // day to a boost clears its RC and remembers it, so switching back restores it.
  const lastRc = useRef<Partial<Record<keyof DailyRewardConfig["days"], number>>>({});
  const toggleBoost = (key: keyof DailyRewardConfig["days"], day: FixedDay, on: boolean) => {
    if (on) {
      if (day.rc > 0) lastRc.current[key] = day.rc;
      setDay(key, { rc: 0, lxp_boost: defaultBoost(key) });
    } else {
      setDay(key, { rc: lastRc.current[key] ?? day.rc, lxp_boost: null });
    }
  };
  // Typing RC on a boost day makes it an RC day.
  const setRc = (key: keyof DailyRewardConfig["days"], day: FixedDay, rc: number) =>
    setDay(key, { ...day, rc, lxp_boost: rc > 0 ? null : day.lxp_boost });

  return (
    <div className="flex flex-col gap-4">
      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-semibold">Fixed days · same every week</p>
          <span className="text-sm font-semibold">{weeklyRc(value).toLocaleString()} RC per week</span>
        </div>
        <p className="text-sm text-slate-500">
          One reward per day: Royal Coins or an LXP boost, not both (Daily Reward R13).
        </p>
        <table className="text-sm" aria-label="Fixed days">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Day</th>
              <th className="py-1 pr-4">Weekday</th>
              <th className="py-1 pr-4">RC</th>
              <th className="py-1 pr-4">LXP boost</th>
              <th className="py-1">Boost length</th>
            </tr>
          </thead>
          <tbody>
            {FIXED_DAYS.map(({ key, day: n, weekday }) => {
              const day = value.days[key];
              return (
                <tr key={key} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-4 font-semibold">{n}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{weekday}</td>
                  <td className="py-2 pr-4">
                    <NumberField label="" min={0} max={100000} value={day.rc} disabled={disabled}
                      width={120}
                      helper={day.rc <= 0 && !day.lxp_boost ? "Enter RC or turn the boost on" : "Before the Index"}
                      onChange={(next) => setRc(key, day, next ?? 0)} />
                  </td>
                  <td className="py-2 pr-4">
                    <div className="flex items-start gap-2">
                      <Toggle label="" checked={!!day.lxp_boost} disabled={disabled}
                        onChange={(next) => toggleBoost(key, day, next)} />
                      {day.lxp_boost ? (
                        <NumberField label="" min={1.01} max={10} step={0.1} value={day.lxp_boost.multiplier}
                          disabled={disabled} width={90} helper="× LXP only"
                          onChange={(next) =>
                            setDay(key, { ...day, lxp_boost: { ...day.lxp_boost!, multiplier: next ?? 2 } })} />
                      ) : (
                        <span className="pt-2 text-slate-500">—</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2">
                    {day.lxp_boost ? (
                      <NumberField label="" min={1} max={168} step={0.5} value={day.lxp_boost.duration_s / 3600}
                        disabled={disabled} width={150} helper="Hours · starts on claim"
                        onChange={(next) =>
                          setDay(key, {
                            ...day,
                            lxp_boost: { ...day.lxp_boost!, duration_s: Math.round((next ?? 1) * 3600) },
                          })} />
                    ) : (
                      <span className="inline-block pt-2 text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="text-sm text-slate-500">{DAILY_FIXED_COPY.boostNote}</p>
      </Paper>
    </div>
  );
};

export default DailyRewardForm;
