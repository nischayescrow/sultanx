import { useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type { DailyRewardWeeksConfig, DailyWeekItems } from "../game-config.type";
import { addDays, isMonday, isoWeekOf, mondayOfIsoWeek, riyadhWeekStart } from "../iso-week";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { blankItem, blankRental } from "../daily-items";
import type { ConfigCheck } from "./ReviewPanels";
import DailyItemFields from "./DailyItemFields";
import { NumberField, Toggle } from "./fields";

/** Board copy (ADM-44), kept here so a later language layer can pick it up. */
export const DAILY_COPY = {
  carAuto: "Set automatically from Store drops. Any rarity.",
  minutesHelp: "Admin config per week. Default 30 min. Timer starts on first drive; use before the Monday reset.",
  day3Rule: "Day 3 rule: Common or Uncommon recolour. From the Season Theme Kit; rotate categories.",
  weekHelp: "Monday–Sunday. Not tied to Battle Pass months.",
} as const;

/** Every week (launch and live-ops) of a weekly-items value. */
const allWeeks = (value: DailyRewardWeeksConfig) => [...value.launch_weeks, ...value.weeks];

/** The board's Checks list for the weekly items; rules not computable from the value are info lines. */
export const dailyWeeksChecks = (value: DailyRewardWeeksConfig): ConfigCheck[] => {
  const weeks = allWeeks(value);
  return [
    {
      ok: (value.launch_start === null || isMonday(value.launch_start)) && value.weeks.every((w) => !!mondayOfIsoWeek(w.iso_week)),
      text: "Week starts on a Monday",
    },
    { ok: null, text: "One reward per day, never combined" },
    {
      ok: weeks.every((w) => Number.isInteger(w.day5.minutes) && w.day5.minutes >= 1),
      text: "Day 5 car is that week's Thursday drop · rental length set",
    },
    { ok: null, text: "Every item exists in the catalog and is cosmetic" },
    { ok: null, text: "Day 7 items are not in the store or any other source" },
    { ok: null, text: "Boosts multiply LXP only" },
    { ok: null, text: "RC days are multiplied by the Prosperity Index" },
  ];
};

/** One reward per day (DR R13): Day 3 cosmetic, Day 5 drop-car rental, Day 7 exclusive. */
const WeekItems = ({
  value,
  disabled,
  onChange,
}: {
  value: DailyWeekItems;
  disabled: boolean;
  onChange: (next: DailyWeekItems) => void;
}) => {
  const car = value.day5.car_id ?? "";
  return (
    <div className="flex flex-wrap gap-4">
      <DailyItemFields label="Day 3 · Wednesday · cosmetic (Common/Uncommon)" value={value.day3} disabled={disabled}
        onChange={(next) => onChange({ ...value, day3: next })} />
      <div className="flex flex-col gap-2 min-w-56 flex-1">
        <p className="text-sm font-semibold">Day 5 · Friday · drop-car rental</p>
        <div className="text-sm">
          <span className="text-slate-500">Car: </span>
          <span className="font-semibold">{car ? `This week's Thursday drop · ${car}` : "This week's Thursday drop"}</span>
          <p className="text-xs text-slate-500">
            {car ? "Read-only. " : "Not set yet. "}{DAILY_COPY.carAuto}
          </p>
        </div>
        <NumberField label="Rental length (min)" min={1} max={10080} value={value.day5.minutes} disabled={disabled}
          helper={DAILY_COPY.minutesHelp}
          onChange={(next) => onChange({ ...value, day5: { ...value.day5, minutes: next ?? 30 } })} />
      </div>
      <DailyItemFields label="Day 7 · Sunday · exclusive (Rare max; Epic in cultural weeks)" value={value.day7}
        disabled={disabled} onChange={(next) => onChange({ ...value, day7: next })} />
    </div>
  );
};

/**
 * ADM-44 weekly items (Daily_Reward R4, R5, R12–R15; MF4): every Mon–Sun week
 * stands alone. Launch weeks 1–8 (Weekly Items sheet) are used once from
 * their start Monday; after that Live Ops sets each ISO week's Day 3 item,
 * Day 5 drop-car rental (car + minutes) and Day 7 exclusive before that week
 * starts. A week with no items gives the fixed days only. A started week is
 * locked here and refused by the game.
 */
const DailyRewardWeeksForm = ({ value, onChange, disabled }: ConfigFormProps<DailyRewardWeeksConfig>) => {
  const [newWeek, setNewWeek] = useState("");
  const current = riyadhWeekStart();
  const started = (monday: string) => monday <= current;
  const launchStarted = value.launch_start !== null && started(value.launch_start);

  const newMonday = newWeek && isMonday(newWeek) ? newWeek : null;
  const newIso = newMonday ? isoWeekOf(newMonday) : null;
  const launchEnd = value.launch_start ? addDays(value.launch_start, value.launch_weeks.length * 7) : null;
  const newWeekProblem = !newWeek
    ? null
    : !newMonday
      ? "Pick a Monday"
      : started(newMonday)
        ? "This week has started: items are set before Monday 00:00 (Riyadh)"
        : value.weeks.some((w) => w.iso_week === newIso)
          ? `${newIso} is already listed`
          : value.launch_start && launchEnd && newMonday >= value.launch_start && newMonday < launchEnd
            ? `${newIso} is a Launch week`
            : null;

  const setLaunchWeek = (index: number, next: DailyWeekItems) =>
    onChange({
      ...value,
      launch_weeks: value.launch_weeks.map((w, i) => (i === index ? { ...w, ...next } : w)),
    });
  const setWeek = (iso: string, next: DailyWeekItems) =>
    onChange({ ...value, weeks: value.weeks.map((w) => (w.iso_week === iso ? { ...w, ...next } : w)) });

  return (
    <div className="flex flex-col gap-4">
      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <p className="font-semibold">Launch weeks · used once, in order</p>
        <div className="flex flex-wrap gap-4 items-start">
          <Toggle label="Launch start set" checked={value.launch_start !== null} disabled={disabled || launchStarted}
            onChange={(next) => onChange({ ...value, launch_start: next ? "" : null })} />
          {value.launch_start !== null && (
            <TextField type="date" size="small" label="Launch week 1 starts (a Monday)"
              value={value.launch_start} disabled={disabled || launchStarted}
              slotProps={{ inputLabel: { shrink: true } }}
              error={!isMonday(value.launch_start) || (!launchStarted && started(value.launch_start))}
              helperText={
                launchStarted
                  ? "Started: locked"
                  : !isMonday(value.launch_start)
                    ? "Pick a Monday"
                    : started(value.launch_start)
                      ? "Must be after the current week"
                      : `${isoWeekOf(value.launch_start)} · Riyadh calendar`
              }
              onChange={(event) => onChange({ ...value, launch_start: event.target.value })} />
          )}
        </div>
        <Alert severity="info">
          Launch week 9 does not go back to week 1: there is no loop. Day 7 items are only for that week's
          claimers, never sold and never given again.
        </Alert>
        {value.launch_weeks.map((week, index) => {
          const monday = value.launch_start ? addDays(value.launch_start, index * 7) : null;
          const locked = !!monday && started(monday);
          return (
            <Paper key={week.week} variant="outlined" className="p-3 flex flex-col gap-2">
              <div className="flex gap-2 items-center">
                <p className="font-semibold">Launch week {week.week}</p>
                {monday && <Chip size="small" label={`${isoWeekOf(monday)} · ${monday}`} />}
                {locked && <Chip size="small" label="Started: locked" />}
              </div>
              <WeekItems value={week} disabled={disabled || locked}
                onChange={(next) => setLaunchWeek(index, next)} />
            </Paper>
          );
        })}
      </Paper>

      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <p className="font-semibold">Weekly items · one entry per week, set before it starts</p>
        <p className="text-sm text-slate-500">{DAILY_COPY.day3Rule} {DAILY_COPY.weekHelp}</p>
        {value.weeks.length === 0 && (
          <Alert severity="warning">No weeks set after the Launch weeks: those weeks give the fixed days only.</Alert>
        )}
        {value.weeks.map((week) => {
          const monday = mondayOfIsoWeek(week.iso_week);
          const locked = !!monday && started(monday);
          return (
            <Paper key={week.iso_week} variant="outlined" className="p-3 flex flex-col gap-2">
              <div className="flex gap-2 items-center">
                <p className="font-semibold">{week.iso_week}</p>
                {monday && <Chip size="small" label={`${monday} → ${addDays(monday, 6)}`} />}
                {locked && <Chip size="small" label="Started: locked" />}
                <span className="flex-1" />
                {!disabled && !locked && (
                  <Button color="error" size="small"
                    onClick={() => onChange({ ...value, weeks: value.weeks.filter((w) => w.iso_week !== week.iso_week) })}>
                    Remove
                  </Button>
                )}
              </div>
              <WeekItems value={week} disabled={disabled || locked}
                onChange={(next) => setWeek(week.iso_week, next)} />
            </Paper>
          );
        })}
        {!disabled && (
          <div className="flex gap-2 items-start">
            <TextField type="date" size="small" label="Week starting (a Monday)" value={newWeek}
              slotProps={{ inputLabel: { shrink: true } }}
              error={!!newWeekProblem} helperText={newWeekProblem ?? (newIso ?? " ")}
              onChange={(event) => setNewWeek(event.target.value)} />
            <Button variant="outlined" disabled={!newIso || !!newWeekProblem}
              onClick={() => {
                const weeks = [
                  ...value.weeks,
                  { iso_week: newIso!, day3: blankItem(), day5: blankRental(), day7: blankItem() },
                ].sort((a, b) => a.iso_week.localeCompare(b.iso_week));
                onChange({ ...value, weeks });
                setNewWeek("");
              }}>
              Add week
            </Button>
          </div>
        )}
      </Paper>
    </div>
  );
};

export default DailyRewardWeeksForm;
