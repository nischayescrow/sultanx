import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type {
  LobbyBackgroundConfig,
  LobbyBackgroundDef,
  LobbyBackgroundSchedule,
} from "../game-config.type";
import { fmtRiyadh, fromRiyadhInput, toRiyadhInput } from "../datetime";
import {
  DEFAULT_LOBBY_BACKGROUND,
  LOBBY_BG_ART,
  LOBBY_BG_RULES,
  backgroundName,
  lobbyBackgroundChecks,
  newSchedule,
  overlappingSchedules,
  scheduleStatus,
  type ScheduleStatus,
} from "../lobby-background";
import type { ConfigFormProps } from "./ConfigKeyEditor";

const Section = ({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) => (
  <Paper variant="outlined" className="p-3 flex flex-col gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-semibold">{title}</p>
      {aside}
    </div>
    {children}
  </Paper>
);

const STATUS_COLOR: Record<ScheduleStatus, "success" | "info" | "default"> = {
  Live: "success",
  Scheduled: "info",
  Ended: "default",
};

const windowText = (s: LobbyBackgroundSchedule) =>
  `${toRiyadhInput(s.start_at).replace("T", " ")} → ${toRiyadhInput(s.end_at).replace("T", " ")}`;

/** The board's 16:9 cover thumbnail of a background in the build; a grey box when the admin has no picture for the key. */
export const LobbyBgThumb = ({ bgKey, alt, className }: { bgKey: string; alt: string; className?: string }) => {
  const thumb = LOBBY_BG_ART[bgKey]?.thumb;
  return thumb ? (
    <img src={thumb} alt={alt} className={`w-full aspect-video object-cover rounded-md ${className ?? ""}`} />
  ) : (
    <div className={`w-full aspect-video rounded-md bg-slate-100 ${className ?? ""}`} aria-label={alt} />
  );
};

type Props = ConfigFormProps<LobbyBackgroundConfig> & {
  /** Backgrounds in the build (game list); null while loading. */
  backgrounds: LobbyBackgroundDef[] | null;
  /** Server time (ms) for the schedule status. */
  now: number;
};

/**
 * ADM-51 Lobby background (Lobby Config #33–35; BF42): the 5 backgrounds in
 * the build (set one as manual), the schedules (add / edit / delete)
 * and the rules. The game validates every save (key in the build, end after
 * start, no overlap) and applies it at the next Lobby visit; one admin can
 * act alone, every change is logged.
 */
const LobbyBackgroundForm = ({ value, onChange, disabled, backgrounds, now, onBlocked }: Props) => {
  const list = backgrounds ?? [];
  // Save is blocked while a board check fails (key not in the build, end not
  // after the start, overlapping windows); the game checks again on save.
  const blocked = lobbyBackgroundChecks(backgrounds)(value).some((check) => check.ok === false);
  useEffect(() => {
    onBlocked?.(blocked);
  }, [blocked, onBlocked]);
  useEffect(() => () => onBlocked?.(false), [onBlocked]);
  const [selected, setSelected] = useState<number | null>(value.schedules.length ? 0 : null);
  const order = value.schedules
    .map((s, index) => ({ s, index }))
    .sort((a, b) => Date.parse(a.s.start_at) - Date.parse(b.s.start_at));
  const overlap = new Set(overlappingSchedules(value.schedules));
  const editing = selected !== null ? value.schedules[selected] : undefined;
  const scheduledKeys = new Set(
    value.schedules.filter((s) => scheduleStatus(s, now) !== "Ended").map((s) => s.key),
  );
  const nameOf = (key: string) => backgroundName(key, list);

  const setSchedule = (patch: Partial<LobbyBackgroundSchedule>) => {
    if (selected === null) return;
    onChange({
      ...value,
      schedules: value.schedules.map((s, i) => (i === selected ? { ...s, ...patch } : s)),
    });
  };

  const add = () => {
    const next = newSchedule(value.schedules, value.manual_key || DEFAULT_LOBBY_BACKGROUND, now);
    onChange({ ...value, schedules: [...value.schedules, next] });
    setSelected(value.schedules.length);
  };

  const remove = () => {
    if (selected === null) return;
    const schedules = value.schedules.filter((_s, i) => i !== selected);
    onChange({ ...value, schedules });
    setSelected(schedules.length ? 0 : null);
  };

  return (
    <div className="flex flex-col gap-4">
      <Section
        title={`Backgrounds in the build · ${list.length}`}
        aside={<span className="text-sm text-slate-500">Manual = shows when no schedule is live</span>}
      >
        {backgrounds === null ? (
          <p className="text-sm text-slate-500">Loading the backgrounds in the build…</p>
        ) : (
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))]">
            {list.map((b) => {
              const manual = b.key === value.manual_key;
              return (
                <Paper
                  key={b.key}
                  variant="outlined"
                  className="p-3 flex flex-col gap-1"
                  sx={manual ? { borderColor: "warning.main", borderWidth: 2 } : undefined}
                >
                  <LobbyBgThumb bgKey={b.key} alt={`${b.name} background`} className="mb-1" />
                  <p className="font-semibold">{b.name}</p>
                  {LOBBY_BG_ART[b.key] && <p className="text-sm text-slate-500">{LOBBY_BG_ART[b.key].source}</p>}
                  <p className="text-xs font-mono text-slate-500 break-all">{b.key}</p>
                  <div className="flex flex-wrap gap-1 min-h-7">
                    {b.key === DEFAULT_LOBBY_BACKGROUND && <Chip size="small" label="Default" />}
                    {manual && <Chip size="small" color="warning" label="Manual" />}
                    {scheduledKeys.has(b.key) && <Chip size="small" color="info" label="Scheduled" />}
                  </div>
                  {!manual && !disabled && (
                    <Button
                      size="small"
                      variant="outlined"
                      sx={{ alignSelf: "flex-start" }}
                      onClick={() => onChange({ ...value, manual_key: b.key })}
                    >
                      Set as manual
                    </Button>
                  )}
                </Paper>
              );
            })}
          </div>
        )}
        <p className="text-sm text-slate-500">
          Only backgrounds that ship in the game build are listed. There is no upload: a new background needs an app update first.
        </p>
        {backgrounds && !list.some((b) => b.key === value.manual_key) && (
          <Alert severity="warning">
            The manual background <span className="font-mono">{value.manual_key}</span> is not in the build. Pick one above.
          </Alert>
        )}
      </Section>

      <Section
        title="Scheduled backgrounds"
        aside={
          !disabled && (
            <Button variant="outlined" size="small" disabled={!backgrounds} onClick={add}>
              New schedule
            </Button>
          )
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-3">Scheduled background</th>
                <th className="py-1 pr-3">Window · server clock (Riyadh)</th>
                <th className="py-1">Status</th>
              </tr>
            </thead>
            <tbody>
              {order.map(({ s, index }) => {
                const status = scheduleStatus(s, now);
                return (
                  <tr
                    key={s.id || index}
                    className={`cursor-pointer border-t ${index === selected ? "bg-amber-50" : ""}`}
                    onClick={() => setSelected(index)}
                  >
                    <td className="py-1 pr-3 font-medium">{nameOf(s.key)}</td>
                    <td className="py-1 pr-3 whitespace-nowrap">
                      {windowText(s)}
                      {overlap.has(index) && <span className="text-red-700"> · overlaps</span>}
                    </td>
                    <td className="py-1">
                      <Chip size="small" color={STATUS_COLOR[status]} label={status} />
                    </td>
                  </tr>
                );
              })}
              {order.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-2 text-slate-500">
                    No schedules. The manual background shows.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {editing && (
          <Paper variant="outlined" className="p-3 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">Edit schedule · {nameOf(editing.key)}</p>
              {!disabled && (
                <Button color="error" size="small" onClick={remove}>
                  Delete schedule
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              <TextField
                select
                size="small"
                label="Background"
                value={editing.key}
                disabled={disabled}
                sx={{ minWidth: 240 }}
                helperText="Only backgrounds in the build."
                onChange={(event) => setSchedule({ key: event.target.value })}
              >
                {list.map((b) => (
                  <MenuItem key={b.key} value={b.key}>
                    {b.key === DEFAULT_LOBBY_BACKGROUND ? `${b.name} · default` : b.name}
                  </MenuItem>
                ))}
                {!list.some((b) => b.key === editing.key) && (
                  <MenuItem value={editing.key} disabled>
                    {editing.key} (not in the build)
                  </MenuItem>
                )}
              </TextField>
              <TextField
                type="datetime-local"
                size="small"
                label="Start · server clock (Riyadh)"
                value={toRiyadhInput(editing.start_at)}
                disabled={disabled}
                slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) => setSchedule({ start_at: fromRiyadhInput(event.target.value) })}
              />
              <TextField
                type="datetime-local"
                size="small"
                label="End · server clock (Riyadh)"
                value={toRiyadhInput(editing.end_at)}
                disabled={disabled}
                helperText="After the start. Cannot overlap another schedule."
                slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) => setSchedule({ end_at: fromRiyadhInput(event.target.value) })}
              />
            </div>
            <p className="text-sm text-slate-500">
              {fmtRiyadh(editing.start_at)} → {fmtRiyadh(editing.end_at)}
            </p>
            <Alert severity="info">
              While the window is live, this background replaces the manual one. When it ends, the manual background returns.
            </Alert>
          </Paper>
        )}
      </Section>

      <Section title="Rules">
        <div className="flex flex-col gap-1">
          {LOBBY_BG_RULES.map((rule) => (
            <p key={rule.label} className="text-sm text-slate-600">
              <b>{rule.label}:</b> {rule.text}
            </p>
          ))}
        </div>
      </Section>
    </div>
  );
};

export default LobbyBackgroundForm;
