import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import type { ConfigFormProps } from "../../game-config/components/ConfigKeyEditor";
import { NumberField } from "../../game-config/components/fields";
import { fromLocalInput, toLocalInput } from "../../game-config/datetime";

export type NotifGuardrailsConfig = {
  daily_cap: number;
  weekly_cap: number;
  weekly_cap_fatigued: number;
  weekly_cap_overlap: number;
  quiet_hours: { start: string; end: string };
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
  </div>
);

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
          <TextField size="small" type="datetime-local" label="Ramadan from" value={toLocalInput(r.from)} disabled={disabled}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => onChange({ ...value, ramadan: { ...r, from: fromLocalInput(e.target.value) } })} />
          <TextField size="small" type="datetime-local" label="Ramadan to" value={toLocalInput(r.to)} disabled={disabled}
            slotProps={{ inputLabel: { shrink: true } }}
            onChange={(e) => onChange({ ...value, ramadan: { ...r, to: fromLocalInput(e.target.value) } })} />
          <TextField size="small" label="SG-14 geos" value={r.geos.join(", ")} disabled={disabled} sx={{ minWidth: 280 }}
            helperText="ISO country codes, comma separated; empty = every Captain"
            onChange={(e) => onChange({ ...value, ramadan: { ...r, geos: e.target.value.toUpperCase().split(/[\s,]+/).filter(Boolean) } })} />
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
