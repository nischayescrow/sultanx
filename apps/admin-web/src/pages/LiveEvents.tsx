import { ROLE_LABEL } from "../lib/access/role-labels";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import ReasonDialog from "../components/ui/ReasonDialog";
import PassDraftBar from "../features/battle-pass/components/PassDraftBar";
import { httpStatus } from "../features/game-config/datetime";
import { createGameConfigDraft } from "../features/game-config/services/game-config.service";
import { apiError } from "../features/push-notification/push-notification.type";
import {
  barColumn,
  changedEventIds,
  defaultSeason,
  eventStatus,
  overlapClashes,
  rewardsLabel,
  seasonTitle,
  seasonWeeks,
  STATUS_LABEL,
  templateLabel,
  windowLabel,
} from "../features/live-events/live-events.logic";
import { LIVE_EVENT_TEMPLATES, type EventStatus, type LiveEventTemplate } from "../features/live-events/live-events.type";
import { LIVE_EVENTS_KEY, useLiveEventsData } from "../features/live-events/useLiveEventsData";
import RingLoader from "../components/common/loader/RingLoader";
import AuditLogButton from "../features/audit/components/AuditLogButton";

const STATUS_COLOR: Record<EventStatus, "default" | "info" | "success" | "warning"> = {
  draft: "default",
  off: "warning",
  scheduled: "info",
  live: "success",
  ended: "default",
};

/** Lane label per template (board ADM-10a). */
const LANE: Record<LiveEventTemplate, string> = {
  cultural: "Cultural event",
  lxp_boost: "Boost weekend",
  store_offer: "Store offer",
  event_missions: "Event missions",
};

const LABEL_COL = "230px";

type Bar = { key: string; text: string; col: string; tone: "acc" | "info" | "dim" | "bad"; to?: string };

const BAR_STYLE: Record<Bar["tone"], { background: string; color: string; border: string }> = {
  acc: { background: "rgba(240,190,90,0.14)", color: "#fcd85c", border: "rgba(240,190,90,0.8)" },
  info: { background: "rgba(120,220,236,0.12)", color: "#78dcec", border: "rgba(120,220,236,0.7)" },
  dim: { background: "rgba(255,255,255,0.05)", color: "#c8d0d8", border: "rgba(255,255,255,0.14)" },
  bad: { background: "rgba(255,120,104,0.12)", color: "#ff7868", border: "rgba(255,120,104,0.7)" },
};

/**
 * ADM-10a Events calendar (DriftGame `live_events` key, M24): the season's
 * lanes (one per template, plus Store drops, Official Cup and A/B freeze for
 * reference) and every event with its template, window, rewards and status.
 * Events never cross a season boundary and use existing rewards only
 * (Live Events Rules #1–2).
 */
const LiveEvents = () => {
  const data = useLiveEventsData();
  const { loaded, failed, detail, active, draft, working, windows, calendar, canEdit, canApprove, serverNow } = data;
  const [seasonId, setSeasonId] = useState<number | null>(null);
  const [setsDialog, setSetsDialog] = useState(false);
  const [busy, setBusy] = useState(false);

  const now = serverNow().getTime();
  const season = windows.find((s) => s.id === seasonId) ?? defaultSeason(windows, now);
  const weeks = season ? seasonWeeks(season) : [];
  const grid = `${LABEL_COL} repeat(${Math.max(weeks.length, 1)}, minmax(96px, 1fr))`;
  const waiting = useMemo(
    () =>
      draft && !!draft.row.approvalRequired && !draft.row.approvedAt
        ? new Set(changedEventIds(draft.payload, active))
        : new Set<string>(),
    [draft, active],
  );
  const inDraft = useMemo(
    () => (draft ? new Set(changedEventIds(draft.payload, active)) : new Set<string>()),
    [draft, active],
  );

  if (failed && !loaded) return <p className="p-6">Live events could not be loaded.</p>;
  if (!loaded || !working || !detail) return <RingLoader />;

  const clashIds = [...overlapClashes(working.events).keys()];

  const lanes: { name: string; bars: Bar[] }[] = season
    ? [
        ...LIVE_EVENT_TEMPLATES.map((t) => ({
          name: LANE[t],
          bars: working.events
            .filter((e) => e.template === t)
            .flatMap((e): Bar[] => {
              const col = barColumn(Date.parse(e.starts_at), Date.parse(e.ends_at), season, weeks.length);
              if (!col) return [];
              // A5: Event Sets are paused at launch (Discount Engine #5).
              const paused = t === "store_offer" && !working.event_sets_enabled;
              return [
                {
                  key: e.id,
                  text: paused
                    ? "Event Set · paused at launch"
                    : `${e.name.en || e.id} · ${windowLabel(e)}${e.enabled ? "" : " (off)"}`,
                  col,
                  tone: t === "cultural" ? "acc" : e.enabled && !paused ? "info" : "dim",
                  to: `/live-events/edit?id=${encodeURIComponent(e.id)}`,
                },
              ];
            }),
        })),
        {
          // Live Events #11 (A11): weekly, read-only here; plates are set in Plates.
          name: "Plate Drop Day",
          bars: [
            {
              key: "plates",
              text: "Every Sun 20:00 GST (19:00 Riyadh) · 72 h · read-only, set in Plates",
              col: `2 / ${weeks.length + 2}`,
              tone: "dim",
            },
          ],
        },
        {
          name: "Store drops",
          bars: [{ key: "drops", text: "Every Thu 20:00 GST (19:00 Riyadh)", col: `2 / ${weeks.length + 2}`, tone: "dim" }],
        },
        {
          name: "Official Cup",
          bars: [
            {
              key: "cup",
              text: "None this season · Cup #1 in Apr 2027",
              col: `2 / ${weeks.length + 2}`,
              tone: "dim",
            },
          ],
        },
        {
          name: "A/B freeze",
          bars: [
            ...(calendar?.ramadan ? [{ id: "ramadan", label: "Ramadan", ...calendar.ramadan }] : []),
            ...(calendar?.freeze_windows ?? []),
          ].flatMap((w): Bar[] => {
            const col = barColumn(Date.parse(w.from), Date.parse(w.to), season, weeks.length);
            return col ? [{ key: w.id, text: `${w.label} · no economy or pricing tests`, col, tone: "bad" }] : [];
          }),
        },
      ]
    : [];

  const rows = [...working.events].sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  const pauseSets = async (reason: string) => {
    setBusy(true);
    try {
      const res = await createGameConfigDraft(
        LIVE_EVENTS_KEY,
        { ...working, event_sets_enabled: false },
        reason,
        detail?.active.version,
      );
      const { version, approvalRequired } = res.data.data;
      toast.success(
        approvalRequired
          ? `Draft v${version} saved; it needs ${ROLE_LABEL.lead} approval (${approvalRequired})`
          : `Draft v${version} saved. Make it live from the bar above`,
      );
      setSetsDialog(false);
      await data.reload();
    } catch (error) {
      if (httpStatus(error) !== 401) toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div
        className="p-4 rounded-sm flex flex-wrap justify-between gap-3"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-sm text-slate-500">Live ops · Live Events</p>
          <p className="text-xl font-bold">Events calendar</p>
          <p className="text-sm text-slate-600">
            {season ? `${seasonTitle(season)}. ` : ""}Events never cross a season boundary and use existing rewards
            only.
          </p>
        </div>
        <div className="flex gap-2 items-start">
          <AuditLogButton />
          <Button component={Link} to="/live-events/edit?new=cultural" variant="contained" disabled={!canEdit}>
            New event
          </Button>
        </div>
      </div>

      {!canEdit && <Alert severity="info">Your role can view the events but not change them.</Alert>}
      {draft && (
        <PassDraftBar
          configKey={LIVE_EVENTS_KEY}
          draft={draft.row}
          canEdit={canEdit}
          canApprove={canApprove}
          baseVersion={data.detail?.active.version}
          onDone={() => void data.reload()}
        />
      )}
      {data.seasonsLoaded && windows.length === 0 && (
        <Alert severity="warning">
          The Season calendar has no seasons, so the calendar cannot be drawn. Add them in Season calendar.
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {windows.map((s) => (
          <Chip
            key={s.id}
            label={seasonTitle(s)}
            color={season?.id === s.id ? "primary" : "default"}
            variant={season?.id === s.id ? "filled" : "outlined"}
            onClick={() => setSeasonId(s.id)}
          />
        ))}
        <span className="flex-1" />
        {clashIds.length === 0 ? (
          <Chip color="success" variant="outlined" label="✓ Max 1 cultural + 1 boost at once" />
        ) : (
          <Chip color="warning" variant="outlined" label={`! Overlap limit broken: ${clashIds.join(", ")}`} />
        )}
        {/* A5: Event Sets are paused at launch; this page can only pause them, not switch them on. */}
        <Chip
          color={working.event_sets_enabled ? "warning" : "default"}
          variant="outlined"
          label={working.event_sets_enabled ? "Event Sets on · paused at launch per GDD" : "Event Sets · paused at launch"}
          onClick={canEdit && working.event_sets_enabled ? () => setSetsDialog(true) : undefined}
        />
      </div>

      {season && (
        <Paper className="p-4 overflow-x-auto">
          <div className="min-w-[1100px] flex flex-col gap-2" aria-label="Season calendar">
            <div className="grid items-center text-sm" style={{ gridTemplateColumns: grid }}>
              <span className="text-slate-500 font-semibold">Week of</span>
              {weeks.map((w) => (
                <span key={w} className="text-slate-500 text-center">
                  {w}
                </span>
              ))}
            </div>
            <div className="border-t border-slate-200" />
            {lanes.map((lane) => (
              <div
                key={lane.name}
                className="grid items-center text-sm gap-y-1"
                style={{ gridTemplateColumns: grid, minHeight: 34 }}
              >
                <span className="font-semibold" style={{ gridColumn: "1", gridRow: "1" }}>
                  {lane.name}
                </span>
                {lane.bars.map((bar, i) => {
                  const style = {
                    gridColumn: bar.col,
                    gridRow: String(i + 1),
                    ...BAR_STYLE[bar.tone],
                    borderLeft: `3px solid ${BAR_STYLE[bar.tone].border}`,
                  };
                  const cls = "px-2 py-1 rounded-sm truncate";
                  return bar.to ? (
                    <Link key={bar.key} to={bar.to} className={`${cls} hover:underline`} style={style} title={bar.text}>
                      {bar.text}
                    </Link>
                  ) : (
                    <span key={bar.key} className={cls} style={style} title={bar.text}>
                      {bar.text}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </Paper>
      )}

      <Paper className="p-4 overflow-x-auto">
        <table className="w-full text-sm" aria-label="Live events">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-4">Event</th>
              <th className="py-1 pr-4">Template</th>
              <th className="py-1 pr-4">Window</th>
              <th className="py-1 pr-4">Rewards</th>
              <th className="py-1 pr-4">Status</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const status = eventStatus(e, active, now);
              return (
                <tr key={e.id} className="border-t border-slate-100 align-middle">
                  <td className="py-2 pr-4 font-semibold">
                    {e.name.en || <span className="text-slate-400">No name</span>}
                    <span className="block text-xs text-slate-500 font-normal">{e.id}</span>
                  </td>
                  <td className="py-2 pr-4">{templateLabel(e.template)}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">{windowLabel(e)}</td>
                  <td className="py-2 pr-4">{rewardsLabel(e, working)}</td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    {e.template === "store_offer" && !working.event_sets_enabled ? (
                      <Chip size="small" variant="outlined" label="Paused at launch" />
                    ) : (
                      <Chip size="small" label={STATUS_LABEL[status]} color={STATUS_COLOR[status]} />
                    )}
                    {waiting.has(e.id) ? (
                      <Chip size="small" color="warning" variant="outlined" label="Waiting for approval" sx={{ ml: 1 }} />
                    ) : (
                      inDraft.has(e.id) && status !== "draft" && (
                        <Chip size="small" variant="outlined" label="Changed in draft" sx={{ ml: 1 }} />
                      )
                    )}
                  </td>
                  <td className="py-2 text-right">
                    <Button size="small" component={Link} to={`/live-events/edit?id=${encodeURIComponent(e.id)}`}>
                      {canEdit ? "Edit" : "View"}
                    </Button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-slate-500">
                  No events yet. Event names and dates are set by Live Ops.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Paper>

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {LIVE_EVENT_TEMPLATES.map((t) =>
            t === "store_offer" && !working.event_sets_enabled ? (
              <Button key={t} size="small" variant="outlined" disabled>
                Event Set · paused at launch
              </Button>
            ) : (
              <Button key={t} size="small" variant="outlined" component={Link} to={`/live-events/edit?new=${t}`}>
                New {templateLabel(t).toLowerCase()}
              </Button>
            ),
          )}
        </div>
      )}

      <ReasonDialog
        open={setsDialog}
        busy={busy}
        title="Pause Event Sets"
        confirmLabel="Save draft"
        onClose={() => setSetsDialog(false)}
        onConfirm={(reason) => void pauseSets(reason)}
      >
        <p className="text-sm">
          Event Sets (DSC-004) are paused at launch (Discount Engine #5). No Event Set is offered or sold once this draft
          is live.
        </p>
      </ReasonDialog>
    </div>
  );
};

export default LiveEvents;
