import Paper from "@mui/material/Paper";
import type { DailyRewardConfig, FixedDay } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField, Toggle } from "./fields";

const FIXED_DAYS: { key: keyof DailyRewardConfig["days"]; label: string }[] = [
  { key: "day1", label: "Day 1 (Monday)" },
  { key: "day2", label: "Day 2" },
  { key: "day4", label: "Day 4" },
  { key: "day6", label: "Day 6" },
];

/**
 * Daily Reward fixed days (Daily_Reward GDD, R3): RC and LXP-boost days, the
 * same every week. Days 3, 5 and 7 are per week (`daily_reward_weeks`,
 * DailyRewardWeeksForm).
 */
const DailyRewardForm = ({ value, onChange, disabled }: ConfigFormProps<DailyRewardConfig>) => {
  const setDay = (key: keyof DailyRewardConfig["days"], next: FixedDay) =>
    onChange({ ...value, days: { ...value.days, [key]: next } });

  return (
    <div className="flex flex-col gap-4">
      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <p className="font-semibold">Fixed days (same every week)</p>
        <p className="text-sm text-slate-500">One reward per day: Royal Coins or an LXP boost, not both (Daily Reward R13).</p>
        {FIXED_DAYS.map(({ key, label }) => {
          const day = value.days[key];
          return (
            <div key={key} className="flex flex-wrap gap-3 items-start">
              <p className="w-32 pt-2 text-sm font-semibold">{label}</p>
              <NumberField label="Royal Coins" min={0} max={100000} value={day.rc} disabled={disabled}
                helper="Before the Prosperity Index" onChange={(next) => setDay(key, { ...day, rc: next ?? 0 })} />
              <Toggle label="LXP boost" checked={!!day.lxp_boost} disabled={disabled}
                onChange={(next) =>
                  setDay(key, { ...day, lxp_boost: next ? { multiplier: 1.5, duration_s: 7200 } : null })} />
              {day.lxp_boost && (
                <>
                  <NumberField label="Multiplier" min={1.01} max={10} step={0.1}
                    value={day.lxp_boost.multiplier} disabled={disabled} helper="LXP only"
                    onChange={(next) =>
                      setDay(key, { ...day, lxp_boost: { ...day.lxp_boost!, multiplier: next ?? 1.5 } })} />
                  <NumberField label="Hours" min={1} max={168} step={0.5}
                    value={day.lxp_boost.duration_s / 3600} disabled={disabled} helper="Starts on claim"
                    onChange={(next) =>
                      setDay(key, {
                        ...day,
                        lxp_boost: { ...day.lxp_boost!, duration_s: Math.round((next ?? 1) * 3600) },
                      })} />
                </>
              )}
            </div>
          );
        })}
      </Paper>

    </div>
  );
};

export default DailyRewardForm;
