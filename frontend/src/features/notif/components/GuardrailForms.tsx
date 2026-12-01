import { useState } from "react";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import type { ConfigFormProps } from "../../game-config/components/ConfigKeyEditor";
import { NumberField } from "../../game-config/components/fields";
import { fromRiyadhInput, toRiyadhInput } from "../../game-config/datetime";

export type NotifGuardrailsConfig = {
  daily_cap: number;
  weekly_cap: number;
  weekly_cap_fatigued: number;
  weekly_cap_overlap: number;
  quiet_hours: { start: string; end: string };
  /** Hours after a push in which an opt-out counts against the campaign (default 24; Ashish §67 open). */
  opt_out_window_h?: number;
  /** ADM-25 error spike (Ashish 2026-12-01 row 13): over 5 % failed in 15 min, once 500 sends went out. */
  error_spike_fail_pct?: number;
  error_spike_window_min?: number;
  error_spike_min_sends?: number;
};

export type CalendarWindowsConfig = {
  ramadan: { from: string; to: string; geos: string[] } | null;
  freeze_windows: { id: string; label: string; from: string; to: string }[];
};

/** `notif_guardrails` (ADMIN, reason required): the GDD values are upper bounds; a cap can be tightened, never loosened. */
export const NotifGuardrailsForm = ({ value, onChange, disabled }: ConfigFormProps<NotifGuardrailsConfig>) => (
  <div className="flex flex-col gap-3">
    <div className="flex flex-wrap gap-3">
      <NumberField label="Daily push cap" min={0} max={2} value={value.daily_cap} disabled={disabled}
        helper="GDD 2 per player; transactional exempt" width={220}
        onChange={(n) => onChange({ ...value, daily_cap: n ?? 0 })} />
      <NumberField label="Weekly push cap" min={0} max={6} value={value.weekly_cap} disabled={disabled}
        helper="GDD 6 per player (week starts Monday)" width={220}
        onChange={(n) => onChange({ ...value, weekly_cap: n ?? 0 })} />
      <NumberField label="Fatigued cap" min={0} max={4} value={value.weekly_cap_fatigued} disabled={disabled}
        helper="GDD 4 per week (SG-16)" width={220}
        onChange={(n) => onChange({ ...value, weekly_cap_fatigued: n ?? 0 })} />
      <NumberField label="Overlap cap" min={0} max={8} value={value.weekly_cap_overlap} disabled={disabled}
        helper="GDD 8 per week, only when a drop and the season end share the week" width={220}
        onChange={(n) => onChange({ ...value, weekly_cap_overlap: n ?? 0 })} />
    </div>
    <div className="flex flex-wrap gap-3">
      <TextField size="small" type="time" label="Quiet hours start (local)" value={value.quiet_hours.start} disabled={disabled}
        slotProps={{ inputLabel: { shrink: true } }} helperText="GDD 23:00"
        onChange={(e) => onChange({ ...value, quiet_hours: { ...value.quiet_hours, start: e.target.value } })} />
      <TextField size="small" type="time" label="Quiet hours end (local)" value={value.quiet_hours.end} disabled={disabled}
        slotProps={{ inputLabel: { shrink: true } }} helperText="GDD 09:00"
        onChange={(e) => onChange({ ...value, quiet_hours: { ...value.quiet_hours, end: e.target.value } })} />
    </div>
    <div className="flex flex-wrap gap-3">
      <NumberField label="Opt-out window (hours)" min={1} max={168} value={value.opt_out_window_h ?? 24} disabled={disabled}
        helper="An opt-out within this many hours of a push counts against that campaign · default 24 h" width={320}
        onChange={(n) => onChange({ ...value, opt_out_window_h: n ?? 24 })} />
    </div>
    <div className="flex flex-wrap gap-3">
      <NumberField label="Error spike · failed sends over (%)" min={0.1} max={100} value={value.error_spike_fail_pct ?? 5} disabled={disabled}
        helper="A running campaign auto-pauses above this · default 5 %" width={280}
        onChange={(n) => onChange({ ...value, error_spike_fail_pct: n ?? 5 })} />
      <NumberField label="Error spike · window (minutes)" min={1} max={1440} value={value.error_spike_window_min ?? 15} disabled={disabled}
        helper="Default 15 min" width={240}
        onChange={(n) => onChange({ ...value, error_spike_window_min: n ?? 15 })} />
      <NumberField label="Error spike · counted from (sends)" min={1} max={1000000} value={value.error_spike_min_sends ?? 500} disabled={disabled}
        helper="Only once this many went out in the window · default 500" width={280}
        onChange={(n) => onChange({ ...value, error_spike_min_sends: n ?? 500 })} />
    </div>
    <p className="text-xs text-slate-500">Resume after an auto-pause is manual (live monitor).</p>
  </div>
);

const parseGeos = (text: string) => text.toUpperCase().split(/[\s,]+/).filter(Boolean);

/**
 * SG-14 country codes as free text. Keeps what was typed (commas and spaces included) and only resyncs when the
 * codes change from outside (discard, clear), so "SA, AE" can be typed one key at a time.
 */
const GeosField = ({ geos, disabled, onChange }: { geos: string[]; disabled?: boolean; onChange: (geos: string[]) => void }) => {
  const [text, setText] = useState(geos.join(", "));
  const joined = geos.join(",");
  const [seen, setSeen] = useState(joined);
  if (seen !== joined) {
    setSeen(joined);
    if (parseGeos(text).join(",") !== joined) setText(geos.join(", "));
  }
  return (
    <TextField size="small" label="SG-14 geos" value={text} disabled={disabled} sx={{ minWidth: 280 }}
      helperText="ISO country codes, comma separated; empty = every Captain"
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseGeos(e.target.value));
      }} />
  );
};

/**
 * `calendar_windows` (ADMIN, reason required): the shared live-ops calendar. Here: the Ramadan dates and the
 * SG-14 fasting geos (empty = every Captain; the server stores no country yet). Freeze windows belong to A/B (M25).
 */
export const CalendarWindowsForm = ({ value, onChange, disabled }: ConfigFormProps<CalendarWindowsConfig>) => {
  const r = value.ramadan;
  return (
    <div className="flex flex-col gap-3">
      {r ? (
        <div className="flex flex-wrap items-start gap-3">
          <TextField size="small" type="datetime-local" label="Ramadan from (Riyadh)" value={toRiyadhInput(r.from)} disabled={disabled}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => onChange({ ...value, ramadan: { ...r, from: fromRiyadhInput(e.target.value) } })} />
          <TextField size="small" type="datetime-local" label="Ramadan to (Riyadh)" value={toRiyadhInput(r.to)} disabled={disabled}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => onChange({ ...value, ramadan: { ...r, to: fromRiyadhInput(e.target.value) } })} />
          <GeosField geos={r.geos} disabled={disabled} onChange={(geos) => onChange({ ...value, ramadan: { ...r, geos } })} />
          <Button color="error" disabled={disabled} onClick={() => onChange({ ...value, ramadan: null })}>Clear dates</Button>
        </div>
      ) : (
        <Button sx={{ alignSelf: "flex-start" }} variant="outlined" disabled={disabled}
          onClick={() => {
            const from = new Date();
            onChange({ ...value, ramadan: { from: from.toISOString(), to: new Date(from.getTime() + 29 * 864e5).toISOString(), geos: [] } });
          }}>
          Set Ramadan dates
        </Button>
      )}
      <span className="text-sm text-slate-500">
        During these dates pushes shift into 19:30–23:30 local (fixed GDD window). Freeze windows: {value.freeze_windows.length} (edited with A/B testing).
      </span>
    </div>
  );
};
