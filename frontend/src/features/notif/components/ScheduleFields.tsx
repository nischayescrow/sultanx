import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import { Toggle } from "../../game-config/components/fields";
import { readRiyadhBox, toRiyadhInput } from "../../game-config/datetime";
import { WEEKDAYS, type CampaignSchedule } from "../notif.type";

/** A campaign's send window: one-shot or recurring, player local time or the server clock (ADM-22a, ADM-24 reschedule). */
const ScheduleFields = ({
  schedule,
  onChange,
  disabled,
  slotHelper,
}: {
  schedule: CampaignSchedule;
  onChange: (patch: Partial<CampaignSchedule>) => void;
  disabled?: boolean;
  slotHelper?: string;
}) => (
  <>
    <div className="flex flex-wrap items-center gap-3">
      <ToggleButtonGroup size="small" exclusive value={schedule.mode} disabled={disabled}
        // Recurring defaults to player local time; the game also runs it on the server clock when the toggle is off.
        onChange={(_, v) => v && onChange(v === "recurring" ? { mode: v, repeat: "weekly", weekday: 1, local_time: true } : { mode: v, repeat: null, weekday: null, until: null })}>
        <ToggleButton value="once">One-shot</ToggleButton>
        <ToggleButton value="recurring">Recurring</ToggleButton>
      </ToggleButtonGroup>
      <Toggle label="Player local time" checked={schedule.local_time} disabled={disabled}
        onChange={(on) => onChange({ local_time: on })} />
    </div>
    <div className="flex flex-wrap gap-3">
      {schedule.mode === "once" && !schedule.local_time ? (
        <TextField size="small" type="datetime-local" label="Send at (Riyadh)" slotProps={{ inputLabel: { shrink: true } }}
          value={schedule.at ? toRiyadhInput(schedule.at) : ""} disabled={disabled}
          // BF68: the box is the Riyadh clock (UTC+3); the saved instant is the same one the game already reads.
          onChange={(e) => {
            const at = readRiyadhBox(e.target.value);
            if (at !== undefined) onChange({ at }); // undefined = a value Date can't hold: ignored
          }} />
      ) : (
        <>
          {schedule.mode === "once" ? (
            <TextField size="small" type="date" label="Day" slotProps={{ inputLabel: { shrink: true } }} value={schedule.day ?? ""}
              disabled={disabled} onChange={(e) => onChange({ day: e.target.value || null })} />
          ) : (
            <>
              <TextField select size="small" label="Repeat" sx={{ width: 140 }} value={schedule.repeat ?? "weekly"}
                disabled={disabled} onChange={(e) => onChange({ repeat: e.target.value as "daily" | "weekly", weekday: e.target.value === "weekly" ? schedule.weekday ?? 1 : null })}>
                <MenuItem value="daily">Daily</MenuItem>
                <MenuItem value="weekly">Weekly</MenuItem>
              </TextField>
              {schedule.repeat === "weekly" && (
                <TextField select size="small" label="Weekday" sx={{ width: 140 }} value={schedule.weekday ?? 1}
                  disabled={disabled} onChange={(e) => onChange({ weekday: Number(e.target.value) })}>
                  {WEEKDAYS.map((d, i) => <MenuItem key={d} value={i + 1}>{d}</MenuItem>)}
                </TextField>
              )}
              <TextField size="small" type="date" label="Until" slotProps={{ inputLabel: { shrink: true } }} value={schedule.until ?? ""}
                disabled={disabled} onChange={(e) => onChange({ until: e.target.value || null })} />
            </>
          )}
          <TextField size="small" type="time" label={schedule.local_time ? "Slot · player local" : "Slot · server (Riyadh)"}
            slotProps={{ inputLabel: { shrink: true } }} value={schedule.slot ?? ""}
            disabled={disabled} helperText={slotHelper ?? " "}
            onChange={(e) => onChange({ slot: e.target.value || null })} />
        </>
      )}
    </div>
  </>
);

export default ScheduleFields;
