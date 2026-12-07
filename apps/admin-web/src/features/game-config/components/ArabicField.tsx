import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";

/**
 * Optional Arabic text (Phase 1 is English only): empty means players see
 * English. "Convert from English" copies the English text in for a
 * translator to edit (decision 2026-10-22).
 */
const ArabicField = ({
  label,
  fullLabel,
  value,
  english,
  onChange,
  disabled,
  maxLength,
  multiline,
}: {
  label: string;
  /** Replaces the default "<label> · Arabic (optional)" caption. */
  fullLabel?: string;
  value: string | null;
  english: string;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  maxLength?: number;
  multiline?: boolean;
}) => (
  <div className="flex flex-col gap-1">
    <TextField
      size="small"
      label={fullLabel ?? `${label} · Arabic (optional)`}
      value={value ?? ""}
      disabled={disabled}
      multiline={multiline}
      minRows={multiline ? 2 : undefined}
      helperText="Optional for now. Players see English until Arabic is filled."
      slotProps={{ htmlInput: { maxLength, dir: "rtl" } }}
      onChange={(event) => onChange(event.target.value || null)}
    />
    {!disabled && (
      <Button
        size="small"
        sx={{ alignSelf: "flex-start" }}
        disabled={!english.trim()}
        onClick={() => onChange(english)}
      >
        Convert from English
      </Button>
    )}
  </div>
);

export default ArabicField;
