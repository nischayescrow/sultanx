import { ROLE_LABEL } from "../lib/access/role-labels";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import ArabicField from "../features/game-config/components/ArabicField";
import { NumberField, Toggle } from "../features/game-config/components/fields";
import { fromRiyadhInput, httpStatus, toRiyadhInput } from "../features/game-config/datetime";
import type { ConfigIssue } from "../features/game-config/game-config.type";
import {
  activateGameConfigVersion,
  createGameConfigDraft,
} from "../features/game-config/services/game-config.service";
import { apiError } from "../features/push-notification/push-notification.type";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import { RARITY_COLOR, rarityLabel } from "../features/battle-pass/battle-pass.logic";
import {
  blankEvent,
  CULTURAL_DAYS,
  eventChecks,
  eventStatus,
  lengthDays,
  linkedEvents,
  popupsFor,
  riyadhDay,
  seasonOfEvent,
  STATUS_LABEL,
  templateLabel,
  validateEvent,
  windowLabel,
  withEvent,
} from "../features/live-events/live-events.logic";
import {
  CALENDAR_RC,
  EVENT_SET_DEPTH_MAX,
  EVENT_SET_DEPTH_MIN,
  LIVE_EVENT_TEMPLATES,
  MATCH_TYPES,
  MAX_MISSIONS,
  MISSION_MODES,
  MISSION_TASKS,
  SET_ITEMS_MAX,
  type CalendarItemDay,
  type EventMission,
  type LiveEvent,
  type LiveEventTemplate,
} from "../features/live-events/live-events.type";
import { LIVE_EVENTS_KEY, useLiveEventsData, type LiveEventsData } from "../features/live-events/useLiveEventsData";
import RingLoader from "../components/common/loader/RingLoader";
import { EmptyNumbersProvider } from "../features/game-config/components/EmptyNumbers";

const TONE_ICON = { ok: "✓", warn: "!", info: "i" } as const;
const TONE_COLOR = { ok: "#5ed096", warn: "#f0be5a", info: "#78dcec" } as const;

const SUBTITLE: Record<LiveEventTemplate, string> = {
  cultural: "Cultural event template: a themed store set for the window and a 7-day login calendar.",
  lxp_boost: "LXP Boost weekend template: 2× LXP for the window; never RXP, RC or BPXP.",
  store_offer: "Limited-time store offer template: an Event Set (DSC-004) for the window.",
  event_missions: "Event missions template: missions for the window that pay event cosmetics and mission BPXP.",
};

const Kv = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm py-0.5">
    <span className="text-slate-600">{label}</span>
    <b className="text-right">{children}</b>
  </div>
);

/** Item id box with the catalog name and rarity beside it. */
const ItemInput = ({
  code,
  label,
  disabled,
  data,
  onChange,
  fullWidth,
}: {
  code: string | null;
  label: string;
  disabled: boolean;
  data: LiveEventsData;
  onChange: (next: string | null) => void;
  fullWidth?: boolean;
}) => {
  const item = code ? data.catalog.get(code) : undefined;
  const unknown = !!code && data.catalogLoaded && !item;
  return (
    <div className="flex flex-col gap-1">
      <TextField
        size="small"
        label={label}
        value={code ?? ""}
        placeholder="Not set"
        disabled={disabled}
        error={unknown}
        sx={{ width: fullWidth ? "100%" : 130 }}
        slotProps={{ htmlInput: { maxLength: 7 }, inputLabel: { shrink: true } }}
        onChange={(event) => onChange(event.target.value.toUpperCase().trim() || null)}
      />
      {item ? (
        <span className="text-xs">
          {item.name}{" "}
          <span style={{ color: RARITY_COLOR[item.rarity ?? ""] ?? "inherit" }}>{rarityLabel(item.rarity)}</span>
        </span>
      ) : unknown ? (
        <span className="text-xs text-red-700">Not in the catalog</span>
      ) : null}
    </div>
  );
};

const CALENDAR_DAYS: { n: number; day?: CalendarItemDay; sub: string }[] = [
  { n: 1, sub: "Fixed · outside Prosperity" },
  { n: 2, day: "day2", sub: "Common · pick from event set" },
  { n: 3, day: "day3", sub: "Common · pick from event set" },
  { n: 4, sub: "Fixed · outside Prosperity" },
  { n: 5, day: "day5", sub: "Common · pick from event set" },
  { n: 6, day: "day6", sub: "Common · pick from event set" },
  { n: 7, day: "day7", sub: "Rare · pick from event set" },
];

const blankMission = (n: number): EventMission => ({
  id: `m${n}`,
  task: "SR1",
  mode: "any",
  match_type: "cumulative",
  target: 1,
  text: { en: "", ar: null },
  bpxp: 0,
  item: null,
});

const EventEditor = ({
  data,
  initial,
  originalId,
}: {
  data: LiveEventsData;
  initial: LiveEvent;
  originalId: string | null;
}) => {
  const navigate = useNavigate();
  const { working, active, windows, calendar, popups, catalog, catalogLoaded, canEdit, canApprove, serverNow } = data;
  const cfg = working!;
  const [ev, setEv] = useState<LiveEvent>(() => structuredClone(initial));
  const [reason, setReason] = useState("");
  // BF68 item 4: a number box the user emptied keeps no value, so Save stays off.
  const [numberEmpty, setNumberEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<ConfigIssue[]>([]);

  const isNew = originalId === null;
  const patch = (next: Partial<LiveEvent>) => setEv((e) => ({ ...e, ...next }));
  const nextCfg = useMemo(() => withEvent(cfg, ev, originalId), [cfg, ev, originalId]);
  const problems = useMemo(
    () => validateEvent(ev, cfg, originalId, catalog, catalogLoaded),
    [ev, cfg, originalId, catalog, catalogLoaded],
  );
  const checks = useMemo(() => eventChecks(ev, nextCfg, windows, calendar), [ev, nextCfg, windows, calendar]);
  const changed = isNew || JSON.stringify(ev) !== JSON.stringify(initial);
  const status = eventStatus(ev, active, serverNow().getTime());
  const season = seasonOfEvent(ev, windows);
  const days = lengthDays(ev);
  const off = !canEdit || busy;
  const blocked = checks.some((c) => c.tone === "warn" && !c.text.startsWith("Event Sets are paused"));

  const save = async (schedule: boolean) => {
    setBusy(true);
    setIssues([]);
    const payload = schedule ? withEvent(cfg, { ...ev, enabled: true }, originalId) : nextCfg;
    const why = reason.trim() || `${schedule ? "Schedule" : "Save"} ${ev.id}`;
    try {
      const res = await createGameConfigDraft(LIVE_EVENTS_KEY, payload, why, data.detail?.active.version);
      const { version, approvalRequired } = res.data.data;
      if (schedule && !approvalRequired) {
        await activateGameConfigVersion(LIVE_EVENTS_KEY, version, why, data.detail?.active.version);
        toast.success(`v${version} is live: ${ev.id} runs ${windowLabel(ev)} (server clock)`);
      } else {
        toast.success(
          approvalRequired
            ? `Draft v${version} saved; ${ROLE_LABEL.lead} must approve it before it goes live (${approvalRequired})`
            : `Draft v${version} saved. Schedule it, or make it live from Events calendar`,
        );
      }
      await data.reload();
      if (schedule) navigate("/live-events");
      else if (isNew || ev.id !== originalId)
        navigate(`/live-events/edit?id=${encodeURIComponent(ev.id)}`, { replace: true });
    } catch (error) {
      const body = (error as { response?: { data?: { issues?: unknown } } })?.response?.data;
      setIssues(Array.isArray(body?.issues) ? (body.issues as ConfigIssue[]) : []);
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  const setDay = (day: CalendarItemDay, code: string | null) =>
    setEv((e) => (e.calendar ? { ...e, calendar: { items: { ...e.calendar.items, [day]: code } } } : e));
  const setMission = (i: number, next: Partial<EventMission>) =>
    setEv((e) => ({ ...e, missions: e.missions.map((m, j) => (j === i ? { ...m, ...next } : m)) }));
  const setItems = (items: string[]) => setEv((e) => (e.set ? { ...e, set: { ...e.set, items } } : e));

  const storeSets = linkedEvents(ev, nextCfg, "store_offer");
  const eventMissions = linkedEvents(ev, nextCfg, "event_missions");
  const eventPopups = popupsFor(ev.id, popups);

  return (
    <EmptyNumbersProvider onChange={setNumberEmpty}>
      <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <Link to="/live-events" className="text-sm text-slate-500 hover:underline">
            Live ops · Events calendar
          </Link>
          <p className="text-xl font-bold">{ev.name.en || (isNew ? `New ${templateLabel(ev.template).toLowerCase()}` : ev.id)}</p>
          <p className="text-sm text-slate-600">{SUBTITLE[ev.template]}</p>
        </div>
        <div className="flex gap-2 items-start">
          <Button variant="outlined" disabled={off || !changed || problems.length > 0 || numberEmpty} onClick={() => void save(false)}>
            Save draft
          </Button>
          <Button
            variant="contained"
            disabled={off || problems.length > 0 || blocked || numberEmpty || (!changed && ev.enabled && status !== "draft")}
            onClick={() => void save(true)}
          >
            Schedule
          </Button>
        </div>
      </div>

      {!canEdit && <Alert severity="info">Your role can view the event but not change it.</Alert>}
      {data.draft && (
        <PassDraftBar
          configKey={LIVE_EVENTS_KEY}
          draft={data.draft.row}
          canEdit={canEdit}
          canApprove={canApprove}
          baseVersion={data.detail?.active.version}
          onDone={() => void data.reload()}
        />
      )}
      {problems.length > 0 && changed && (
        <Alert severity="warning">
          <p className="font-semibold">Fix these before saving:</p>
          <ul className="list-disc pl-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      )}
      {!catalogLoaded && (
        <Alert severity="warning">
          The item catalog did not load, so item names and rarity are not shown. DriftGame still checks every item
          when you save.
        </Alert>
      )}
      {issues.length > 0 && (
        <Alert severity="error">
          <p className="font-semibold">The game would reject this:</p>
          <ul className="list-disc pl-5">
            {issues.map((issue, index) => (
              <li key={`${issue.path}-${index}`}>
                <span className="font-mono">{issue.path || "(whole setting)"}</span>: {issue.message}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-1 min-w-[640px] flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <p className="font-semibold">Basics</p>
              <Chip size="small" label={STATUS_LABEL[status]} />
            </div>
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))" }}>
              <TextField
                size="small"
                label="Name · English"
                value={ev.name.en}
                disabled={off}
                helperText={`${ev.name.en.length}/60`}
                onChange={(event) => patch({ name: { ...ev.name, en: event.target.value } })}
                slotProps={{ htmlInput: { maxLength: 60 }, inputLabel: { shrink: true } }}
              />
              <ArabicField
                label="Name"
                value={ev.name.ar}
                english={ev.name.en}
                disabled={off}
                onChange={(ar) => patch({ name: { ...ev.name, ar } })}
              />
              <TextField
                size="small"
                type="datetime-local"
                label="Start (server clock, Asia/Riyadh)"
                value={toRiyadhInput(ev.starts_at)}
                disabled={off}
                onChange={(event) => patch({ starts_at: fromRiyadhInput(event.target.value) })}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                type="datetime-local"
                label="End (server clock, Asia/Riyadh)"
                value={toRiyadhInput(ev.ends_at)}
                disabled={off}
                onChange={(event) => patch({ ends_at: fromRiyadhInput(event.target.value) })}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                label="Event ID"
                value={ev.id}
                disabled={!isNew || off}
                helperText={isNew ? "Permanent once saved (a–z, 0–9, _ or -)." : "Permanent."}
                onChange={(event) => patch({ id: event.target.value.toLowerCase().trim() })}
                slotProps={{ htmlInput: { maxLength: 40 }, inputLabel: { shrink: true } }}
              />
              <TextField
                size="small"
                select
                label="Template"
                value={ev.template}
                disabled={!isNew || off}
                helperText={isNew ? "Live Events · Event Types" : "Fixed once saved."}
                onChange={(event) => {
                  const t = event.target.value as LiveEventTemplate;
                  const fresh = blankEvent(t, cfg, serverNow().getTime());
                  setEv({ ...fresh, id: ev.id, name: ev.name, theme: ev.theme, starts_at: ev.starts_at, ends_at: ev.ends_at });
                }}
                slotProps={{ inputLabel: { shrink: true } }}
              >
                {LIVE_EVENT_TEMPLATES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {templateLabel(t)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                label="Theme"
                value={ev.theme}
                disabled={off}
                helperText="Art / colour theme key, e.g. ramadan, national_day, eid"
                onChange={(event) => patch({ theme: event.target.value.toLowerCase().trim() })}
                slotProps={{ htmlInput: { maxLength: 32 }, inputLabel: { shrink: true } }}
              />
              <Toggle label="Enabled (Live Ops switch)" checked={ev.enabled} disabled={off} onChange={(enabled) => patch({ enabled })} />
            </div>
            <p className="text-sm text-slate-600">
              Length: {days === null ? "—" : `${days} day${days === 1 ? "" : "s"}`}
              {ev.template === "cultural" ? `, must be ${CULTURAL_DAYS} days, matching the login calendar.` : " (not set in the GDD)."}
              {season ? ` Must end inside the season (by ${riyadhDay(season.to - 1, true)}).` : " Must end inside one season."}
            </p>
          </Paper>

          {ev.template === "cultural" && ev.calendar && (
            <Paper className="p-4 flex flex-col gap-3">
              <p className="font-semibold">Login calendar · 7 days</p>
              <div className="overflow-x-auto">
              <div className="grid gap-2 min-w-[42rem]" style={{ gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
                {CALENDAR_DAYS.map((d) => (
                  <div key={d.n} className="border border-slate-200 rounded-sm p-2 flex flex-col gap-2 min-w-0">
                    <span className="text-sm text-slate-500">Day {d.n}</span>
                    {d.day ? (
                      <ItemInput
                        code={ev.calendar!.items[d.day]}
                        label={d.n === 7 ? "Rare item" : "Common item"}
                        disabled={off}
                        data={data}
                        fullWidth
                        onChange={(code) => setDay(d.day!, code)}
                      />
                    ) : (
                      <b className="text-2xl" style={{ color: "#f0be5a" }}>
                        {CALENDAR_RC[d.n]} RC
                      </b>
                    )}
                    <span className="text-xs text-slate-500">{d.sub}</span>
                  </div>
                ))}
              </div>
              </div>
              <p className="text-xs text-slate-500">
                Day 1 and Day 4 RC are fixed by the GDD and outside the Prosperity Index (Live Events #12–13). A day
                with no item shows and pays nothing until it is set.
              </p>
            </Paper>
          )}

          {ev.template === "lxp_boost" && (
            <Paper className="p-4 flex flex-col gap-2">
              <p className="font-semibold">Boost</p>
              <Kv label="Multiplier">2× LXP (fixed by the GDD)</Kv>
              <Kv label="Never boosts">RXP, RC, BPXP</Kv>
              <Kv label="Daily Reward LXP boost">Does not stack: the higher applies</Kv>
            </Paper>
          )}

          {ev.template === "store_offer" && ev.set && (
            <Paper className="p-4 flex flex-col gap-3">
              <p className="font-semibold">Event Set</p>
              {!cfg.event_sets_enabled && (
                <Alert severity="warning">
                  Event Sets are paused at launch (Discount Engine #5): this set is not offered. The rules are kept for
                  later.
                </Alert>
              )}
              <div className="flex flex-wrap gap-4 items-start">
                <TextField
                  size="small"
                  label="Bundle ID"
                  value={ev.set.bundle_id}
                  disabled={off}
                  helperText="BND-### (permanent, Discount Engine #23)"
                  onChange={(event) => patch({ set: { ...ev.set!, bundle_id: event.target.value.toUpperCase().trim() } })}
                  slotProps={{ htmlInput: { maxLength: 7 }, inputLabel: { shrink: true } }}
                />
                <NumberField
                  label="Depth % off"
                  value={ev.set.depth_pct}
                  min={EVENT_SET_DEPTH_MIN}
                  max={EVENT_SET_DEPTH_MAX}
                  disabled={off}
                  helper={`${EVENT_SET_DEPTH_MIN}–${EVENT_SET_DEPTH_MAX}% (DSC-004)`}
                  onChange={(n) => patch({ set: { ...ev.set!, depth_pct: n ?? EVENT_SET_DEPTH_MIN } })}
                />
              </div>
              <div className="flex flex-wrap gap-4">
                {ev.set.items.map((code, i) => (
                  <div key={i} className="flex items-start gap-1">
                    <ItemInput
                      code={code}
                      label={`Item ${i + 1}`}
                      disabled={off}
                      data={data}
                      onChange={(next) => setItems(ev.set!.items.map((c, j) => (j === i ? (next ?? "") : c)))}
                    />
                    <Button size="small" disabled={off} onClick={() => setItems(ev.set!.items.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
              <div>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={off || ev.set.items.length >= SET_ITEMS_MAX}
                  onClick={() => setItems([...ev.set!.items, ""])}
                >
                  Add item
                </Button>
              </div>
              <p className="text-xs text-slate-500">
                RG-priced store cosmetics; Rare items at their RG price. Turning Event Sets on or changing an enabled set
                needs {ROLE_LABEL.lead} approval (Lobby Config #11).
              </p>
            </Paper>
          )}

          {ev.template === "event_missions" && (
            <Paper className="p-4 flex flex-col gap-3">
              <p className="font-semibold">Event missions</p>
              {ev.missions.map((m, i) => (
                <div key={i} className="border border-slate-200 rounded-sm p-3 flex flex-wrap gap-3 items-start">
                  <TextField
                    size="small"
                    label="ID"
                    value={m.id}
                    disabled={off}
                    sx={{ width: 120 }}
                    onChange={(event) => setMission(i, { id: event.target.value.toLowerCase().trim() })}
                    slotProps={{ htmlInput: { maxLength: 32 }, inputLabel: { shrink: true } }}
                  />
                  <TextField
                    size="small"
                    select
                    label="Task"
                    value={m.task}
                    disabled={off}
                    sx={{ width: 90 }}
                    onChange={(event) => setMission(i, { task: event.target.value as EventMission["task"] })}
                  >
                    {MISSION_TASKS.map((t) => (
                      <MenuItem key={t} value={t}>
                        {t}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    size="small"
                    select
                    label="Mode"
                    value={m.mode}
                    disabled={off}
                    sx={{ width: 140 }}
                    onChange={(event) => setMission(i, { mode: event.target.value as EventMission["mode"] })}
                  >
                    {MISSION_MODES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {t}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    size="small"
                    select
                    label="Counting"
                    value={m.match_type}
                    disabled={off}
                    sx={{ width: 140 }}
                    onChange={(event) => setMission(i, { match_type: event.target.value as EventMission["match_type"] })}
                  >
                    {MATCH_TYPES.map((t) => (
                      <MenuItem key={t} value={t}>
                        {t}
                      </MenuItem>
                    ))}
                  </TextField>
                  <NumberField
                    label={m.task === "SR1" ? "Target (minutes)" : "Target"}
                    value={m.target}
                    min={1}
                    max={10_000_000}
                    width={140}
                    disabled={off}
                    onChange={(n) => setMission(i, { target: n ?? 1 })}
                  />
                  <NumberField
                    label="BPXP"
                    value={m.bpxp}
                    min={0}
                    max={1000}
                    width={110}
                    disabled={off}
                    onChange={(n) => setMission(i, { bpxp: n ?? 0 })}
                  />
                  <ItemInput
                    code={m.item}
                    label="Event cosmetic"
                    disabled={off}
                    data={data}
                    onChange={(item) => setMission(i, { item })}
                  />
                  <TextField
                    size="small"
                    label="Text · English"
                    value={m.text.en}
                    disabled={off}
                    sx={{ flex: 1, minWidth: 260 }}
                    helperText={`${m.text.en.length}/120`}
                    onChange={(event) => setMission(i, { text: { ...m.text, en: event.target.value } })}
                    slotProps={{ htmlInput: { maxLength: 120 }, inputLabel: { shrink: true } }}
                  />
                  <Button
                    size="small"
                    disabled={off}
                    onClick={() => setEv((e) => ({ ...e, missions: e.missions.filter((_, j) => j !== i) }))}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={off || ev.missions.length >= MAX_MISSIONS}
                  onClick={() => setEv((e) => ({ ...e, missions: [...e.missions, blankMission(e.missions.length + 1)] }))}
                >
                  Add mission
                </Button>
              </div>
            </Paper>
          )}

          {(ev.template === "cultural" || ev.template === "event_missions") && (
            <Paper className="p-4 flex flex-col gap-1">
              <p className="font-semibold mb-1">Linked</p>
              <Kv label="Themed store set">
                {!cfg.event_sets_enabled ? (
                  <>
                    Event Set · <Chip size="small" variant="outlined" label="Paused at launch" />
                  </>
                ) : storeSets.length > 0
                  ? storeSets.map((s) => `Event Set ${s.set?.bundle_id ?? s.id}`).join(", ") + " · DSC-004 · 15–35% off"
                  : "None in this window"}
              </Kv>
              <Kv label="Event missions">
                {ev.template === "event_missions"
                  ? `${ev.missions.length} in this event`
                  : eventMissions.length > 0
                    ? eventMissions.map((m) => `${m.name.en || m.id} (${m.missions.length})`).join(", ")
                    : "None in this window"}
              </Kv>
              <Kv label="Lobby popup">
                {eventPopups.length > 0 ? (
                  <Link to="/lobby-popups" className="hover:underline">
                    {eventPopups.some((p) => p.enabled) ? "On" : "Off"} · {eventPopups.map((p) => p.id).join(", ")}
                  </Link>
                ) : (
                  <Link to="/lobby-popups" className="hover:underline">
                    None · add in Lobby popups
                  </Link>
                )}
              </Kv>
            </Paper>
          )}
        </div>

        <div className="w-[380px] flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-2" sx={{ borderTop: "3px solid #f0be5a" }}>
            <p className="font-semibold">Checks</p>
            <ul className="flex flex-col gap-2">
              {checks.map((c) => (
                <li key={c.text} className="flex gap-2 text-sm">
                  <b style={{ color: TONE_COLOR[c.tone], width: 14, flex: "none", textAlign: "center" }}>{TONE_ICON[c.tone]}</b>
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-slate-200 pt-2 text-sm">
              <span className="text-slate-600">Repeat decision</span>
              <p className="font-semibold">Participation and session-length lift vs baseline</p>
            </div>
          </Paper>
          <Paper className="p-4 flex flex-col gap-2">
            <p className="font-semibold">Save</p>
            <TextField
              size="small"
              label="Reason (audit log)"
              value={reason}
              disabled={off}
              multiline
              minRows={2}
              onChange={(event) => setReason(event.target.value)}
              slotProps={{ htmlInput: { maxLength: 300 }, inputLabel: { shrink: true } }}
            />
            <p className="text-xs text-slate-500">
              Save draft keeps it off the game. Schedule switches the event on and makes the saved version live: players
              see it from its start time. A change that needs {ROLE_LABEL.lead} approval waits for it.
            </p>
          </Paper>
        </div>
      </div>
      </div>
    </EmptyNumbersProvider>
  );
};

/**
 * ADM-10b Event editor (DriftGame `live_events` key, M24). The board draws the
 * cultural template; the other three templates use the same page with their
 * own section, since the key carries all four (Live Events · Event Types).
 */
const LiveEventEdit = () => {
  const data = useLiveEventsData();
  const [params] = useSearchParams();
  const id = params.get("id");
  const fresh = params.get("new");

  if (data.failed && !data.loaded) return <p className="p-6">Live events could not be loaded.</p>;
  if (!data.loaded || !data.working) return <RingLoader />;

  if (id) {
    const found = data.working.events.find((e) => e.id === id);
    if (!found) {
      return (
        <div className="p-6 flex flex-col gap-2">
          <p>No event {id}.</p>
          <Link to="/live-events" className="text-blue-700 hover:underline">
            Back to Events calendar
          </Link>
        </div>
      );
    }
    return <EventEditor key={`${id}:${data.draft?.row.version ?? data.detail?.active.version}`} data={data} initial={found} originalId={id} />;
  }
  const template = (LIVE_EVENT_TEMPLATES as readonly string[]).includes(fresh ?? "")
    ? (fresh as LiveEventTemplate)
    : "cultural";
  return (
    <EventEditor
      key={`new:${template}`}
      data={data}
      initial={blankEvent(template, data.working, data.serverNow().getTime())}
      originalId={null}
    />
  );
};

export default LiveEventEdit;
