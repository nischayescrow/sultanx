import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import ReasonDialog from "../../components/ui/ReasonDialog";
import { canPush } from "../../features/push-notification/push-access";
import {
  Badge,
  LoadState,
  Note,
  NotifPage,
  PageHeader,
  Panel,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import { fetchMonitor, fetchOptoutTicker, pauseCampaign, resumeCampaign } from "../../features/notif/services/notif.service";
import { CATEGORY_LABEL, STATUS_LABEL, pct, ratio, type MonitorRow } from "../../features/notif/notif.type";
import { canOpenPath } from "../../lib/navigation/nav.config";

/** ADM-25 board KPI tile. */
const Tile = ({ label, value, sub }: { label: string; value: ReactNode; sub: string }) => (
  <div className="flex flex-col gap-1 rounded-md border border-slate-200 p-3">
    <span className="text-xs uppercase tracking-wider text-slate-500">{label}</span>
    <b className="text-xl">{value}</b>
    <span className="text-xs text-slate-500">{sub}</span>
  </div>
);

/**
 * ADM-25 Campaign live monitor: live counters, errors, opt-outs and the uninstall guard (over 0.1%
 * within 24 h auto-pauses a campaign). Refreshes every 30 s.
 */
const NotifMonitor = () => {
  const role = useRole();
  const canPause = canPush(role, "pause");
  const mon = useLoad(fetchMonitor);
  const ticker = useLoad(fetchOptoutTicker);
  const [pausing, setPausing] = useState<MonitorRow | null>(null);
  // One pause/resume at a time: a second click would only get the game's 409.
  const [busy, setBusy] = useState(false);

  const write = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    const ok = await attempt(work, done);
    setBusy(false);
    if (ok) void mon.reload();
    return ok;
  };

  const { reload } = mon;
  const reloadTicker = ticker.reload;
  useEffect(() => {
    const t = setInterval(() => {
      void reload();
      void reloadTicker();
    }, 30_000);
    return () => clearInterval(t);
  }, [reload, reloadTicker]);

  const rows = mon.data?.campaigns ?? [];
  /** Maulik §103 #4: the opt-out window is a config value (24 h), shown as the window. */
  const windowH = mon.data?.opt_out_window_h ?? 24;
  const perMinute = mon.data?.per_minute ?? [];
  // Ashish row 13: the warning shows from the first failure; the scheduler pauses over the threshold.
  const spikes = rows.filter((r) => r.status !== "paused" && (r.error_spike?.errors ?? 0) > 0);
  const guardWaiting = rows.length > 0 && rows.some((r) => r.uninstall_guard == null);
  const tk = ticker.data;
  const scopes = [...new Set([...Object.keys(tk?.last_60m ?? {}), ...Object.keys(tk?.last_24h ?? {})])].sort();
  const scopeName = (k: string) => CATEGORY_LABEL[k] ?? (k === "global" ? "Global" : k);
  const peak = Math.max(1, ...perMinute.map((p) => p.sent));
  // Board KPI tiles: last-hour opt-outs, worst campaign opt-out rate, worst uninstall guard.
  const optOutsHour = Object.values(tk?.last_60m ?? {}).reduce((n, v) => n + v, 0);
  const optRates = rows.map((r) => r.opt_out_events_window).filter((v): v is number => v != null);
  const worstOpt = optRates.length ? Math.max(...optRates) : null;
  const guards = rows.map((r) => r.uninstall_guard).filter((v): v is number => v != null);
  const worstGuard = guards.length ? Math.max(...guards) : null;
  const paused = rows.filter((r) => r.status === "paused");

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Live monitor"
        title="Running campaigns"
        sub="Live counters, errors, opt-outs and the uninstall guard (over 0.1% within 24 h auto-pauses a campaign)."
        actions={canOpenPath(role, "/push-notifications/kill-switch") && <Button component={Link} to="/push-notifications/kill-switch" color="error" variant="outlined">Kill switch</Button>}
      />
      <LoadState of={mon} what="the live monitor" />
      {paused.map((r) => (
        <Note key={`paused-${r.id}`} warn>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <b>{r.pause_reason?.startsWith("Auto-paused") ? "Auto-paused" : "Paused"} · {r.nt} · {r.name}</b> ·{" "}
              {r.pause_reason?.replace(/^Auto-paused · /, "") ?? "No reason recorded"}
            </span>
            <Button size="small" variant="outlined" disabled={!canPause || busy}
              onClick={() => void write(() => resumeCampaign(r.id), "Resumed")}>Resume</Button>
          </div>
        </Note>
      ))}
      {mon.data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Tile label="Opt-outs · last hour" value={tk ? optOutsHour.toLocaleString() : <Tbd>[N]</Tbd>} sub="Every opt-out in the last 60 min" />
          <Tile label="Opt-out · worst campaign" value={pct(worstOpt)} sub="Must stay under 0.5%" />
          <Tile label="Uninstall guard · worst" value={worstGuard == null ? <Tbd>Waiting for analytics</Tbd> : `${(worstGuard * 100).toFixed(2)}%`}
            sub="Over 0.1% in 24 h auto-pauses" />
        </div>
      )}
      <Note>
        Uninstall guard: over 0.1% within 24 h auto-pauses a campaign.
        {guardWaiting ? " Waiting for the analytics uninstall signal; no campaign is checked against it yet." : ""}
      </Note>
      {spikes.map((r) => {
        const e = r.error_spike!;
        return (
          <Note key={r.id} warn>
            <b>{r.nt} · {r.name}</b> · Error spike: {e.errors.toLocaleString()} of {(e.sent + e.errors).toLocaleString()} sends failed in the last {e.window_min} min ({(e.error_rate * 100).toFixed(1)}%).{" "}
            {e.threshold != null
              ? `Auto-pauses over ${(e.threshold * 100).toFixed(1)}% once ${(e.min_sends ?? 500).toLocaleString()} sends went out in ${e.window_min} min.`
              : ""}
          </Note>
        );
      })}
      <Table head={["Campaign", "State", "Sent", "Delivered", "Opened", "Errors", `Opt-outs (window ${windowH} h)`, "Uninstall guard", ""]}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="font-bold">{r.nt} · {r.name}</td>
            <td><Badge tone={r.status === "paused" ? "bad" : r.status === "running" ? "ok" : "info"}>{STATUS_LABEL[r.status]}</Badge></td>
            <td className="text-right">{r.sent.toLocaleString()}</td>
            <td className="text-right">{ratio(r.delivered, r.sent)}</td>
            <td className="text-right">{ratio(r.opened, r.sent)}</td>
            <td className="text-right">{ratio(r.errors, r.sent + r.errors)}</td>
            <td className="text-right">
              {r.opt_outs.toLocaleString()}
              {r.opt_out_events_window != null && <span className="text-slate-500"> · {pct(r.opt_out_events_window)} within {windowH} h</span>}
            </td>
            <td>{r.uninstall_guard == null ? <Tbd>Waiting for analytics</Tbd> : `${(r.uninstall_guard * 100).toFixed(2)}%`}</td>
            <td className="text-right">
              {r.status === "paused" ? (
                <Button size="small" variant="outlined" disabled={!canPause || busy}
                  onClick={() => void write(() => resumeCampaign(r.id), "Resumed")}>Resume</Button>
              ) : (
                <Button size="small" variant="outlined" disabled={!canPause || busy} onClick={() => setPausing(r)}>Pause</Button>
              )}
            </td>
          </tr>
        ))}
        {mon.data && rows.length === 0 && <tr><td colSpan={9} className="text-slate-500">No scheduled, running or paused campaigns.</td></tr>}
      </Table>
      <Panel label="Sends per minute" right={<span className="text-sm text-slate-500">Batches of {mon.data?.batch_size ?? 500} · last hour</span>}>
        {perMinute.length === 0 ? (
          <div className="flex min-h-[120px] items-center justify-center rounded-sm border border-dashed border-slate-300 text-slate-400">No sends in the last hour</div>
        ) : (
          <div className="flex h-[120px] items-end gap-px">
            {perMinute.map((p) => (
              <div key={p.minute} title={`${p.minute} UTC · ${p.sent}`} className="flex-1 bg-amber-500" style={{ height: `${(p.sent / peak) * 100}%` }} />
            ))}
          </div>
        )}
        {mon.data && (
          <span className="text-sm text-slate-500">
            Queue: {mon.data.queue.waiting} waiting · {mon.data.queue.delayed} deferred · {mon.data.queue.dead} dead-lettered
            {mon.data.transport_live ? "" : " · FCM is off on this server (stub transport)"}
          </span>
        )}
      </Panel>
      <Panel label="Opt-out ticker" right={<span className="text-sm text-slate-500">No player data shown</span>}>
        <LoadState of={ticker} what="the opt-out ticker" />
        {tk && (
          <>
            <Table head={["Scope", "Last 60 min", "Last 24 h"]}>
              {scopes.map((k) => (
                <tr key={k}>
                  <td className="font-bold">{scopeName(k)}</td>
                  <td className="text-right">{(tk.last_60m[k] ?? 0).toLocaleString()}</td>
                  <td className="text-right">{(tk.last_24h[k] ?? 0).toLocaleString()}</td>
                </tr>
              ))}
              {scopes.length === 0 && <tr><td colSpan={3} className="text-slate-500">No opt-outs in the last 24 h.</td></tr>}
            </Table>
            <Table head={["Scope", "Time", "NT", "After push"]}>
              {tk.events.map((ev, i) => (
                <tr key={`${ev.at}-${i}`}>
                  <td>{scopeName(ev.scope)}</td>
                  <td>{new Date(ev.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                  <td>{ev.nt ?? "—"}</td>
                  <td>{ev.since_push_s == null ? "—" : `${ev.since_push_s.toLocaleString()} s after push`}</td>
                </tr>
              ))}
              {tk.events.length === 0 && <tr><td colSpan={4} className="text-slate-500">No recent opt-out events.</td></tr>}
            </Table>
          </>
        )}
      </Panel>
      <ReasonDialog
        reasonRequired
        open={!!pausing}
        title={`Pause ${pausing?.name ?? ""}`}
        confirmLabel="Pause"
        busy={busy}
        onClose={() => setPausing(null)}
        onConfirm={async (reason: string) => {
          if (!pausing) return;
          if (await write(() => pauseCampaign(pausing.id, reason), "Paused")) setPausing(null);
        }}
      />
    </NotifPage>
  );
};

export default NotifMonitor;
