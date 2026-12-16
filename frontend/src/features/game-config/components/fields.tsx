import { useEffect, useId, useState } from "react";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import { useReportEmptyNumber } from "./emptyNumbersContext";
import { readNumberBox } from "../numberBox";

/**
 * Whole-number input; `nullable` lets an empty box mean "not set" (null).
 * BF68 item 4: without `nullable` an emptied box stays empty (it used to turn
 * into 0), keeps the last number as the value, and reports itself to the
 * enclosing `EmptyNumbersProvider` so Save is off until a number is typed.
 */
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
}) => {
  const id = useId();
  const report = useReportEmptyNumber();
  // Set while the box is emptied; it remembers the (unchanged) value it was emptied at,
  // so a value that changes from outside (reset, reload, another draft) wins.
  const [emptiedAt, setEmptiedAt] = useState<{ value: number | null } | null>(null);
  const emptied = emptiedAt !== null && emptiedAt.value === value;
  useEffect(() => {
    report?.(id, emptied && !disabled);
    return () => report?.(id, false);
  }, [report, id, emptied, disabled]);
  return (
    <TextField
      type="number"
      size="small"
      label={label}
      value={emptied ? "" : (value ?? "")}
      disabled={disabled}
      error={emptied}
      placeholder={nullable ? "Not set" : undefined}
      helperText={
        emptied
          ? "Required: enter a number"
          : (helper ??
            (min !== undefined && max !== undefined ? `${min}–${max}` : " "))
      }
      // QA-004: `width` sizes the input box only; long help text runs wider (up to 40rem) instead of a narrow column.
      sx={{
        maxWidth: "100%",
        "& .MuiInputBase-root": { width, maxWidth: "100%" },
        "& .MuiFormHelperText-root": { maxWidth: "40rem" },
      }}
      slotProps={{
        htmlInput: { min, max, step: step ?? 1 },
        inputLabel: { shrink: true },
      }}
      onBlur={onBlur}
      onChange={(event) => {
        const read = readNumberBox(event.target.value, !!nullable);
        if (read.kind === "empty") setEmptiedAt({ value });
        else if (read.kind === "null") {
          setEmptiedAt(null);
          onChange(null);
        } else if (read.kind === "number") {
          setEmptiedAt(null);
          onChange(read.value);
        }
      }}
    />
  );
};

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
