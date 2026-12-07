import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import TextField from "@mui/material/TextField";
import type { SeasonCalendarConfig, SeasonDef } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";
import ArabicField from "./ArabicField";
import type { ConfigCheck } from "./ReviewPanels";

/** YYYY-MM of the month `months` after `start`. */
const addMonths = (start: string, months: number) => {
  const [y, m] = start.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Board "Boundaries · Riyadh": "1 Feb 00:00 → 31 Mar 23:59" (last day = the day before the next season). */
export const seasonBounds = (start: string, months: number) => {
  const [, m] = start.split("-").map(Number);
  const [ey, em] = addMonths(start, months).split("-").map(Number);
  const lastDay = new Date(Date.UTC(ey, em - 1, 0)).getUTCDate();
  return `1 ${MONTHS[m - 1]} 00:00 → ${lastDay} ${MONTHS[(em + 10) % 12]} 23:59`;
};

/** Current Riyadh month (UTC+3, no DST), YYYY-MM. */
const riyadhMonth = () =>
  new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 7);

/** Board copy (ADM-41), kept here so a later language layer can pick it up. */
export const SEASON_COPY = {
  subtitle:
    "Ranked seasons back to back. A season is 2 calendar months with 2 passes; Season 1, the soft-launch season, is one month with one test pass.",
  estimates:
    "Dates are estimates and move with the build; the order of seasons is fixed. Boundaries use the server clock (Asia/Riyadh).",
} as const;

/** The board's Checks list for the season calendar; the last two are rules, not computed from the value. */
export const seasonChecks = (value: SeasonCalendarConfig): ConfigCheck[] => {
  const seasons = value.seasons;
  const numbered = seasons.every((s, i) => s.id === i + 1);
  const backToBack = seasons.every((s, i) => i === 0 || s.start === addMonths(seasons[i - 1].start, seasons[i - 1].months));
  const passesOk = seasons.every((s) => s.passes <= s.months);
  return [
    { ok: numbered, text: "Numbers run 1, 2, 3 with no gap" },
    { ok: backToBack, text: "Back to back: no gap or overlap" },
    { ok: passesOk, text: "Passes ≤ months" },
    { ok: null, text: "Live and past seasons are locked" },
    { ok: null, text: "Name the season before its first pass is scheduled" },
    { ok: null, text: "Season Drift Trail IDs set before the season ends" },
  ];
};

/**
 * ADM-41 Season calendar (`season_calendar`, ADMIN only: a change moves rank
 * resets). Seasons are back to back from Season 1; boundaries are Riyadh
 * midnight on the 1st. A season that has started is shown read-only; the game
 * checks ids 1..n, back to back and passes ≤ months.
 */
const SeasonCalendarForm = ({
  value,
  onChange,
  disabled,
}: ConfigFormProps<SeasonCalendarConfig>) => {
  const seasons = value.seasons;
  const now = riyadhMonth();

  const setSeason = (index: number, patch: Partial<SeasonDef>) => {
    const next = seasons.map((s, i) => (i === index ? { ...s, ...patch } : { ...s }));
    // Keep later seasons back to back after a length change.
    for (let i = index + 1; i < next.length; i++) {
      next[i].start = addMonths(next[i - 1].start, next[i - 1].months);
    }
    onChange({ seasons: next });
  };

  const add = () => {
    const last = seasons[seasons.length - 1];
    const start = last ? addMonths(last.start, last.months) : now;
    onChange({
      seasons: [...seasons, { id: seasons.length + 1, start, months: 2, passes: 2 }],
    });
  };

  const started = (s: SeasonDef) => s.start <= now;
  /** Board Status: live and past seasons are Locked, a future season is a Draft. */
  const status = (s: SeasonDef) => (started(s) ? "Locked" : "Draft");

  return (
    <div className="flex flex-col gap-3">
      <Alert severity="info">{SEASON_COPY.estimates}</Alert>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1">Season</th>
            <th className="py-1">Name</th>
            <th className="py-1">First month (Riyadh)</th>
            <th className="py-1">Months</th>
            <th className="py-1">Battle Passes</th>
            <th className="py-1">Boundaries · Riyadh</th>
            <th className="py-1">Status</th>
          </tr>
        </thead>
        <tbody>
          {seasons.map((s, i) => {
            const locked = disabled || started(s);
            return (
              <tr key={s.id} className="border-t border-slate-100 align-top">
                <td className="py-2">{s.id}</td>
                <td className="py-2 min-w-56">
                  <div className="flex flex-col gap-1">
                    <TextField size="small" label="Name · English" value={s.name?.en ?? ""}
                      disabled={locked} slotProps={{ htmlInput: { maxLength: 60 } }}
                      onChange={(event) =>
                        setSeason(i, {
                          name: event.target.value
                            ? { en: event.target.value, ar: s.name?.ar ?? null }
                            : null,
                        })} />
                    {s.name?.en && (
                      <ArabicField label="Name" value={s.name.ar} english={s.name.en}
                        disabled={locked} maxLength={60}
                        onChange={(ar) => setSeason(i, { name: { en: s.name!.en, ar } })} />
                    )}
                  </div>
                </td>
                <td className="py-2">
                  <TextField type="month" size="small" value={s.start} sx={{ width: 170 }}
                    disabled={locked || i > 0}
                    helperText={i > 0 ? "Follows the previous season" : " "}
                    onChange={(event) => setSeason(i, { start: event.target.value })} />
                </td>
                <td className="py-2">
                  <NumberField label="Months" min={1} max={12} value={s.months} disabled={locked}
                    width={110} onChange={(next) => setSeason(i, { months: next ?? 1 })} />
                </td>
                <td className="py-2">
                  <NumberField label="Passes" min={1} max={s.months} value={s.passes}
                    disabled={locked} width={110}
                    onChange={(next) => setSeason(i, { passes: next ?? 1 })} />
                </td>
                <td className="py-2 whitespace-nowrap">{seasonBounds(s.start, s.months)}</td>
                <td className="py-2">
                  <Chip size="small" label={status(s)} color={started(s) ? "default" : "warning"}
                    variant="outlined" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!disabled && (
        <div className="flex gap-2">
          <Button variant="outlined" onClick={add}>Add season</Button>
          {seasons.length > 1 && !started(seasons[seasons.length - 1]) && (
            <Button onClick={() => onChange({ seasons: seasons.slice(0, -1) })}>
              Remove S{seasons.length}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

export default SeasonCalendarForm;
