import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import type { SeasonCalendarConfig, SeasonDef } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";
import ArabicField from "./ArabicField";

/** YYYY-MM of the month `months` after `start`. */
const addMonths = (start: string, months: number) => {
  const [y, m] = start.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

/** Current Riyadh month (UTC+3, no DST), YYYY-MM. */
const riyadhMonth = () =>
  new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 7);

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

  return (
    <div className="flex flex-col gap-3">
      <Alert severity="info">
        Seasons run back to back. Changing a season moves every later rank reset,
        Battle Pass month and the next Prosperity window.
      </Alert>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1">Season</th>
            <th className="py-1">Name</th>
            <th className="py-1">First month (Riyadh)</th>
            <th className="py-1">Months</th>
            <th className="py-1">Battle Passes</th>
            <th className="py-1">Ends before</th>
          </tr>
        </thead>
        <tbody>
          {seasons.map((s, i) => {
            const locked = disabled || started(s);
            return (
              <tr key={s.id} className="border-t border-slate-100 align-top">
                <td className="py-2">S{s.id}{started(s) ? " · started" : ""}</td>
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
                <td className="py-2">{addMonths(s.start, s.months)}-01</td>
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
