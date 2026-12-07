import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import type { PopupItem, PopupsConfig, PopupTargetKind } from "../game-config.type";
import { fetchUsedPopupIds, newPopup } from "../popups";
import { fromRiyadhInput, httpStatus, toRiyadhInput } from "../datetime";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import type { ConfigCheck, ReviewInfo } from "./ReviewPanels";
import { NumberField, Toggle } from "./fields";
import ArabicField from "./ArabicField";
import { fetchSegments } from "../../notif/services/notif.service";
import type { Segment } from "../../notif/notif.type";

const TARGETS: { kind: PopupTargetKind; label: string; ref: string }[] = [
  { kind: "event", label: "Event", ref: "Event ID" },
  { kind: "offer", label: "Store offer", ref: "Offer (BND- / DSC-)" },
  { kind: "drop", label: "Store drop", ref: "Drop ID" },
  { kind: "battle_pass", label: "Battle Pass", ref: "" },
  { kind: "screen", label: "Screen", ref: "Screen (e.g. garage, missions)" },
];

const PLATFORMS: { value: string; label: string; list: PopupItem["platforms"] }[] = [
  { value: "both", label: "Android and iOS", list: ["android", "ios"] },
  { value: "android", label: "Android only", list: ["android"] },
  { value: "ios", label: "iOS only", list: ["ios"] },
];

const targetLabel = (item: PopupItem) => {
  const t = TARGETS.find((x) => x.kind === item.target.kind);
  return item.target.ref ? `${t?.label ?? item.target.kind} · ${item.target.ref}` : t?.label ?? item.target.kind;
};

/**
 * Board copy for the ADM-07 "Rules for every popup" block (Lobby Config #22, #23;
 * row 40, Ashish FINAL): max 1 per session (fixed), New Captains rules read-only.
 * Ashish rows 14 + 16 (Maulik §104): one global cooldown (hours, default 24) across every
 * popup (offer, drop, event, screen), Battle Pass exempt; the 1-per-session limit and the caps
 * still apply on top. The per-popup cooldown is hidden and no longer used.
 */
export const POPUP_RULES = [
  { label: "New Captains", text: "No popups before onboarding ends." },
  {
    label: "Offers and drops",
    text: "Offer and drop popups show only from Match 15 (fixed; EX-001 does not change it). Battle Pass popups are exempt.",
  },
  {
    label: "Several eligible",
    text: "Highest priority shows (1 = highest); ties go to the earliest start. The rest wait for a later session.",
  },
] as const;

/** Review change lines of ADM-07. */
export const POPUPS_REVIEW: ReviewInfo = {
  applies: "Next Lobby visit · never mid-match",
  approval: "One admin, no second approval",
};

/** "Checks" of ADM-07, worked out from the edited popups. */
export const popupsChecks = (value: PopupsConfig): ConfigCheck[] => {
  const items = value.items;
  const names = (list: PopupItem[]) => list.map((i) => i.id).join(", ");
  const badWindow = items.filter((i) => !(Date.parse(i.window.from) < Date.parse(i.window.to)));
  const noTarget = items.filter((i) => i.target.kind !== "battle_pass" && !(i.target.ref ?? "").trim());
  const noCopy = items.filter((i) => !i.title.en.trim() || !i.cta.en.trim());
  const ids = items.map((i) => i.id);
  return [
    {
      ok: badWindow.length === 0,
      text: "Every window starts before it ends",
      detail: badWindow.length ? names(badWindow) : undefined,
    },
    {
      ok: noTarget.length === 0,
      text: "Every popup has a target ID (Battle Pass needs none)",
      detail: noTarget.length ? names(noTarget) : undefined,
    },
    {
      ok: noCopy.length === 0,
      text: "Every popup has a title and a button label",
      detail: noCopy.length ? names(noCopy) : undefined,
    },
    { ok: ids.length === new Set(ids).size, text: "Popup IDs are unique" },
    { ok: value.max_per_session <= 1, text: "Max 1 popup per session (fixed)" },
    {
      // The game's popups schema: `cooldown_h` int 0–720.
      ok: Number.isInteger(value.cooldown_h ?? 24) && (value.cooldown_h ?? 24) >= 0 && (value.cooldown_h ?? 24) <= 720,
      text: "Global cooldown is a whole number of hours, 0–720 (default 24)",
    },
    { ok: null, text: "Offer and drop popups show only from Match 15; the game enforces it" },
  ];
};

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Paper variant="outlined" className="p-3 flex flex-col gap-3">
    <p className="font-semibold">{title}</p>
    {children}
  </Paper>
);

/**
 * ADM-07 Lobby popups (Lobby Config R18, Live Events R10; rules decided
 * 2026-10-22): global rules, the popup table and the editor (Target, Copy &
 * art, Schedule & frequency, Audience). The game validates every change
 * (window inside one season, unique ids, no rewards) and applies it at the
 * next Lobby visit; one admin can act alone (LC-R11).
 */
const PopupsForm = ({ value, onChange, disabled }: ConfigFormProps<PopupsConfig>) => {
  const [cooldownBlank, setCooldownBlank] = useState(false);
  const [selected, setSelected] = useState<string | null>(value.items[0]?.id ?? null);
  const item = value.items.find((i) => i.id === selected) ?? null;
  // Every id ever saved or handed out here; null until the history loads.
  const [usedIds, setUsedIds] = useState<Set<string> | null>(null);
  // ADM-27 segments for the audience (null until loaded; [] if this role cannot read them).
  const [segments, setSegments] = useState<Segment[] | null>(null);

  useEffect(() => {
    fetchSegments()
      .then((res) => setSegments(res.data.data ?? []))
      .catch(() => setSegments([]));
  }, []);

  const audienceLabel = (audience: string) => {
    if (audience === "all") return "All Captains";
    const seg = segments?.find((s) => s.id === audience);
    return seg ? `${seg.id} · ${seg.name}` : audience;
  };

  useEffect(() => {
    fetchUsedPopupIds()
      .then(setUsedIds)
      .catch((error) => {
        if (httpStatus(error) !== 401) toast.error("Could not load the popup history, so New popup is off. Reload to retry.");
      });
  }, []);

  const setItem = (patch: Partial<PopupItem>) =>
    onChange({
      ...value,
      items: value.items.map((i) => (i.id === selected ? { ...i, ...patch } : i)),
    });

  const add = () => {
    if (!usedIds) return;
    const next = newPopup(value.items, usedIds);
    setUsedIds(new Set(usedIds).add(next.id));
    onChange({ ...value, items: [...value.items, next] });
    setSelected(next.id);
  };

  const remove = () => {
    onChange({ ...value, items: value.items.filter((i) => i.id !== selected) });
    setSelected(null);
  };

  const sorted = [...value.items].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const targetDef = TARGETS.find((t) => t.kind === item?.target.kind);
  const platform =
    PLATFORMS.find((p) => item && p.list.length === item.platforms.length && p.list.every((x) => item.platforms.includes(x)))
      ?.value ?? "both";

  return (
    <div className="flex flex-col gap-4">
      <Section title="Rules for every popup">
        <div className="grid gap-3 md:grid-cols-2">
          <p className="text-sm text-slate-600 md:col-span-2">
            <b>Max per session:</b> {value.max_per_session} (fixed at 1, across all popups).
          </p>
          <div className="flex flex-col gap-1 md:col-span-2">
            {/* An empty box while retyping changes nothing (it used to send 0 h = no cooldown);
                leaving it empty shows the stored value again. */}
            <NumberField
              label="Cooldown per Captain (h)"
              min={0}
              max={720}
              nullable
              value={cooldownBlank ? null : (value.cooldown_h ?? 24)}
              disabled={disabled}
              helper="One cooldown across every popup (offer, drop, event, screen), whole hours. Default 24 h. Battle Pass popups are exempt. The 1-per-session limit and each popup's caps still apply."
              onBlur={() => setCooldownBlank(false)}
              onChange={(next) => {
                setCooldownBlank(next === null);
                if (next !== null) onChange({ ...value, cooldown_h: next });
              }}
            />
          </div>
          {POPUP_RULES.map((rule) => (
            <p key={rule.label} className="text-sm text-slate-600">
              <b>{rule.label}:</b> {rule.text}
            </p>
          ))}
        </div>
      </Section>

      <Section title="Popups">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-3">Popup</th>
                <th className="py-1 pr-3">Target</th>
                <th className="py-1 pr-3">Priority</th>
                <th className="py-1 pr-3">Audience</th>
                <th className="py-1 pr-3">Caps</th>
                <th className="py-1 pr-3">Window (Riyadh)</th>
                <th className="py-1">Enabled</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((i) => (
                <tr
                  key={i.id}
                  className={`cursor-pointer border-t ${i.id === selected ? "bg-amber-50" : ""}`}
                  onClick={() => setSelected(i.id)}
                >
                  <td className="py-1 pr-3">
                    <span className="font-mono text-xs text-slate-500">{i.id}</span>{" "}
                    {i.title.en || "(no title)"}
                  </td>
                  <td className="py-1 pr-3">{targetLabel(i)}</td>
                  <td className="py-1 pr-3">{i.priority}</td>
                  <td className="py-1 pr-3">{audienceLabel(i.audience)}</td>
                  <td className="py-1 pr-3">
                    {[
                      `${value.max_per_session} / session`,
                      i.per_day !== null ? `${i.per_day} / day` : null,
                      i.per_window !== null ? `${i.per_window} / window` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </td>
                  <td className="py-1 pr-3 whitespace-nowrap">
                    {toRiyadhInput(i.window.from).replace("T", " ")} → {toRiyadhInput(i.window.to).replace("T", " ")}
                  </td>
                  <td className="py-1">
                    <Chip size="small" color={i.enabled ? "success" : "default"} label={i.enabled ? "On" : "Off"} />
                  </td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-2 text-slate-500">
                    No popups yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {!disabled && (
          <Button variant="outlined" sx={{ alignSelf: "flex-start" }} disabled={!usedIds} onClick={add}>
            New popup
          </Button>
        )}
      </Section>

      {item && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">
              Edit · <span className="font-mono">{item.id}</span> {item.title.en}
            </p>
            <div className="flex items-center gap-2">
              <Toggle label="Enabled" checked={item.enabled} disabled={disabled} onChange={(enabled) => setItem({ enabled })} />
              {!disabled && (
                <Button color="error" size="small" onClick={remove}>
                  Remove
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <Section title="Target">
              <TextField
                select
                size="small"
                label="Target"
                value={item.target.kind}
                disabled={disabled}
                helperText="What the popup button opens."
                onChange={(event) => {
                  const kind = event.target.value as PopupTargetKind;
                  setItem({ target: { kind, ref: kind === "battle_pass" ? null : item.target.ref ?? "" } });
                }}
              >
                {TARGETS.map((t) => (
                  <MenuItem key={t.kind} value={t.kind}>
                    {t.label}
                  </MenuItem>
                ))}
              </TextField>
              {item.target.kind !== "battle_pass" && (
                <TextField
                  size="small"
                  label={targetDef?.ref ?? "Target ID"}
                  value={item.target.ref ?? ""}
                  disabled={disabled}
                  helperText="Must be live inside the window."
                  slotProps={{ htmlInput: { maxLength: 64 } }}
                  onChange={(event) => setItem({ target: { ...item.target, ref: event.target.value } })}
                />
              )}
              <NumberField
                label="Priority"
                min={1}
                max={100}
                value={item.priority}
                disabled={disabled}
                helper="1 = highest."
                onChange={(priority) => setItem({ priority: priority ?? 1 })}
              />
            </Section>

            <Section title="Copy & art">
              <TextField
                size="small"
                label="Title · English"
                value={item.title.en}
                disabled={disabled}
                slotProps={{ htmlInput: { maxLength: 60 } }}
                onChange={(event) => setItem({ title: { ...item.title, en: event.target.value } })}
              />
              <ArabicField
                label="Title"
                value={item.title.ar}
                english={item.title.en}
                disabled={disabled}
                maxLength={60}
                onChange={(ar) => setItem({ title: { ...item.title, ar } })}
              />
              <TextField
                size="small"
                multiline
                minRows={2}
                label="Body · English"
                value={item.body.en}
                disabled={disabled}
                slotProps={{ htmlInput: { maxLength: 200 } }}
                onChange={(event) => setItem({ body: { ...item.body, en: event.target.value } })}
              />
              <ArabicField
                label="Body"
                value={item.body.ar}
                english={item.body.en}
                disabled={disabled}
                maxLength={200}
                multiline
                onChange={(ar) => setItem({ body: { ...item.body, ar } })}
              />
              <TextField
                size="small"
                label="Button label · English"
                value={item.cta.en}
                disabled={disabled}
                helperText="e.g. Open event."
                slotProps={{ htmlInput: { maxLength: 30 } }}
                onChange={(event) => setItem({ cta: { ...item.cta, en: event.target.value } })}
              />
              <ArabicField
                label="Button label"
                value={item.cta.ar}
                english={item.cta.en}
                disabled={disabled}
                maxLength={30}
                onChange={(ar) => setItem({ cta: { ...item.cta, ar } })}
              />
              <TextField
                size="small"
                label="Art (asset key)"
                value={item.art ?? ""}
                disabled={disabled}
                placeholder="Empty = the target's art"
                slotProps={{ htmlInput: { maxLength: 128 } }}
                onChange={(event) => setItem({ art: event.target.value.trim() ? event.target.value : null })}
              />
            </Section>

            <Section title="Schedule & frequency">
              <div className="flex flex-wrap gap-3">
                <TextField
                  type="datetime-local"
                  size="small"
                  label="Window start · server clock (Riyadh)"
                  value={toRiyadhInput(item.window.from)}
                  disabled={disabled}
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={(event) => setItem({ window: { ...item.window, from: fromRiyadhInput(event.target.value) } })}
                />
                <TextField
                  type="datetime-local"
                  size="small"
                  label="Window end · server clock (Riyadh)"
                  value={toRiyadhInput(item.window.to)}
                  disabled={disabled}
                  helperText="Inside one season. Start before end."
                  slotProps={{ inputLabel: { shrink: true } }}
                  onChange={(event) => setItem({ window: { ...item.window, to: fromRiyadhInput(event.target.value) } })}
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <NumberField
                  label="Per day"
                  nullable
                  min={1}
                  max={24}
                  value={item.per_day}
                  disabled={disabled}
                  helper="Optional extra cap."
                  onChange={(per_day) => setItem({ per_day })}
                />
                <NumberField
                  label="Per window"
                  nullable
                  min={1}
                  max={1000}
                  value={item.per_window}
                  disabled={disabled}
                  helper="Optional extra cap."
                  onChange={(per_window) => setItem({ per_window })}
                />
              </div>
            </Section>

            <Section title="Audience">
              <TextField
                select
                size="small"
                label="Audience"
                value={item.audience}
                disabled={disabled}
                onChange={(event) => setItem({ audience: event.target.value })}
                helperText="All Captains or one ADM-27 segment. Only segments the game can count are open."
              >
                <MenuItem value="all">All Captains</MenuItem>
                {segments === null && <MenuItem value="" disabled>Loading segments…</MenuItem>}
                {item.audience !== "all" && !segments?.some((s) => s.id === item.audience) && (
                  <MenuItem value={item.audience}>{item.audience} (not in the segment list)</MenuItem>
                )}
                {segments?.map((s) => (
                  <MenuItem key={s.id} value={s.id} disabled={!s.available}>
                    {s.id} · {s.name}
                    {s.players != null ? ` · ${s.players.toLocaleString("en-US")} Captains` : ""}
                    {!s.available ? " · not targetable yet" : ""}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Platforms"
                value={platform}
                disabled={disabled}
                onChange={(event) =>
                  setItem({ platforms: PLATFORMS.find((p) => p.value === event.target.value)?.list ?? ["android", "ios"] })
                }
              >
                {PLATFORMS.map((p) => (
                  <MenuItem key={p.value} value={p.value}>
                    {p.label}
                  </MenuItem>
                ))}
              </TextField>
              <NumberField
                label="Minimum build"
                nullable
                min={1}
                max={2000000000}
                value={item.min_build}
                disabled={disabled}
                helper="Optional. Older builds never see it."
                onChange={(min_build) => setItem({ min_build })}
              />
            </Section>
          </div>
        </div>
      )}
    </div>
  );
};

export default PopupsForm;
