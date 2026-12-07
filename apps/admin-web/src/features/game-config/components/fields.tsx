import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";

/** Whole-number input; `nullable` lets an empty box mean "not set" (null). */
export const NumberField = ({
  label,
  value,
  onChange,
  disabled,
  min,
  max,
  step,
  nullable,
  helper,
  width = 170,
  onBlur,
}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  helper?: string;
  width?: number;
  /** Runs when the box loses focus (e.g. to settle an empty or too-small value). */
  onBlur?: () => void;
}) => (
  <TextField
    type="number"
    size="small"
    label={label}
    value={value ?? ""}
    disabled={disabled}
    placeholder={nullable ? "Not set" : undefined}
    helperText={helper ?? (min !== undefined && max !== undefined ? `${min}–${max}` : " ")}
    // QA-004: `width` sizes the input box only; long help text runs wider (up to 40rem) instead of a narrow column.
    sx={{
      maxWidth: "100%",
      "& .MuiInputBase-root": { width, maxWidth: "100%" },
      "& .MuiFormHelperText-root": { maxWidth: "40rem" },
    }}
    slotProps={{ htmlInput: { min, max, step: step ?? 1 }, inputLabel: { shrink: true } }}
    onBlur={onBlur}
    onChange={(event) => {
      const raw = event.target.value;
      if (raw === "") {
        onChange(nullable ? null : 0);
        return;
      }
      const parsed = Number(raw);
      if (!Number.isNaN(parsed)) onChange(parsed);
    }}
  />
);

export const Toggle = ({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) => (
  <FormControlLabel
    control={
      <Switch
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    }
    label={label}
  />
);
