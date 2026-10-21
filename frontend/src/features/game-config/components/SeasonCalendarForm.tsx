import TextField from "@mui/material/TextField";
import type { SeasonCalendarConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { Toggle } from "./fields";

/** First ranked season month (Asia/Riyadh); seasons are 2 calendar months. */
const SeasonCalendarForm = ({
  value,
  onChange,
  disabled,
}: ConfigFormProps<SeasonCalendarConfig>) => (
  <div className="flex flex-col gap-3">
    <Toggle
      label="First season month is decided"
      checked={value.first_month_key !== null}
      disabled={disabled}
      onChange={(next) =>
        onChange({ first_month_key: next ? new Date().toISOString().slice(0, 7) : null })
      }
    />
    {value.first_month_key !== null && (
      <TextField
        type="month"
        size="small"
        label="First season month"
        value={value.first_month_key}
        disabled={disabled}
        sx={{ width: 220 }}
        slotProps={{ inputLabel: { shrink: true } }}
        helperText="Season 1 starts on the 1st of this month, Riyadh time"
        onChange={(event) => onChange({ first_month_key: event.target.value || null })}
      />
    )}
  </div>
);

export default SeasonCalendarForm;
