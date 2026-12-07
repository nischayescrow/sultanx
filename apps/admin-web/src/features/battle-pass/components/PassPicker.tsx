import { useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import Autocomplete from "@mui/material/Autocomplete";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import { IoChevronBack, IoChevronForward, IoWarning } from "react-icons/io5";

export type PassOptionTone = "success" | "info" | "warning" | "default";

/** One pass in the picker (Battle Pass editor, Mission boards). */
export interface PassOption {
  id: string;
  name: string;
  /** Pass month, `YYYY-MM`; the list is sorted and stepped by it. */
  month: string;
  /** Group heading, e.g. "Season 1" or "2027". Defaults to the month's year. */
  group?: string;
  status?: { label: string; tone: PassOptionTone };
  /** Shown as a red warning on the option and on the selected value (e.g. short on BPXP). */
  warn?: string;
}

const monthText = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month || "No month";
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
};

const groupOf = (o: PassOption) => o.group ?? (o.month ? o.month.slice(0, 4) : "No month");

/**
 * Pass switcher (QA-009 / QA-010): a searchable dropdown grouped by season or year and sorted by
 * month, with ‹ Prev / Next › to step through passes. Scales to any number of passes; replaces the
 * one-button-per-pass rows that overflowed.
 */
const PassPicker = ({
  options,
  value,
  onChange,
  label = "Pass",
  allHref,
  extra,
}: {
  options: PassOption[];
  /** Selected pass id; `null` while making a new pass. */
  value: string | null;
  onChange: (id: string) => void;
  label?: string;
  /** "All passes" link next to the picker. */
  allHref?: string;
  /** Anything shown after the controls (e.g. a "New pass" chip). */
  extra?: ReactNode;
}) => {
  const sorted = useMemo(() => {
    // Groups in calendar order (by their earliest pass month), passes by month inside each group.
    const first = new Map<string, string>();
    for (const o of options) {
      const g = groupOf(o);
      const m = o.month || "9999-99";
      if (!first.has(g) || m < first.get(g)!) first.set(g, m);
    }
    return [...options].sort(
      (a, b) =>
        first.get(groupOf(a))!.localeCompare(first.get(groupOf(b))!) ||
        groupOf(a).localeCompare(groupOf(b), "en", { numeric: true }) ||
        a.month.localeCompare(b.month) ||
        a.id.localeCompare(b.id),
    );
  }, [options]);
  const byMonth = useMemo(() => [...options].sort((a, b) => a.month.localeCompare(b.month) || a.id.localeCompare(b.id)), [options]);
  const current = sorted.find((o) => o.id === value) ?? null;
  const at = current ? byMonth.findIndex((o) => o.id === current.id) : -1;
  const prev = at > 0 ? byMonth[at - 1] : null;
  const next = at >= 0 && at < byMonth.length - 1 ? byMonth[at + 1] : null;

  return (
    <div className="flex flex-wrap items-center gap-2 w-full">
      <Tooltip title={prev ? `Previous: ${prev.id} · ${prev.name}` : ""}>
        <span>
          <IconButton size="small" aria-label="Previous pass" disabled={!prev} onClick={() => prev && onChange(prev.id)}>
            <IoChevronBack />
          </IconButton>
        </span>
      </Tooltip>
      <Autocomplete
        size="small"
        options={sorted}
        value={current}
        onChange={(_, o) => o && onChange(o.id)}
        groupBy={groupOf}
        getOptionLabel={(o) => `${o.id} · ${o.name}`}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        disableClearable={!!current}
        autoHighlight
        sx={{ flex: "1 1 22rem", maxWidth: "36rem", minWidth: 0 }}
        renderOption={(props, o) => {
          const { key, ...rest } = props as typeof props & { key: string };
          return (
            <li key={key} {...rest}>
              <div className="flex items-center gap-2 w-full min-w-0">
                <span className="font-semibold shrink-0">{o.id}</span>
                <span className="truncate flex-1" title={o.name}>{o.name}</span>
                <span className="text-xs text-slate-500 shrink-0">{monthText(o.month)}</span>
                {o.status && <Chip size="small" label={o.status.label} color={o.status.tone} />}
                {o.warn && (
                  <Tooltip title={o.warn}>
                    <span className="shrink-0 flex" style={{ color: "#ff7868" }} aria-label={o.warn}>
                      <IoWarning />
                    </span>
                  </Tooltip>
                )}
              </div>
            </li>
          );
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            label={label}
            placeholder={value === null ? "New pass" : "Search ID or name"}
            error={!!current?.warn}
            helperText={current?.warn ?? undefined}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        )}
      />
      <Tooltip title={next ? `Next: ${next.id} · ${next.name}` : ""}>
        <span>
          <IconButton size="small" aria-label="Next pass" disabled={!next} onClick={() => next && onChange(next.id)}>
            <IoChevronForward />
          </IconButton>
        </span>
      </Tooltip>
      {current && (
        <span className="text-sm text-slate-500">
          {monthText(current.month)}
          {current.status ? " · " : ""}
        </span>
      )}
      {current?.status && <Chip size="small" label={current.status.label} color={current.status.tone} />}
      {extra}
      {allHref && (
        <Link to={allHref} className="text-sm font-semibold text-[var(--accent)] hover:underline ml-auto">
          All passes
        </Link>
      )}
    </div>
  );
};

export default PassPicker;
