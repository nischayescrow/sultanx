import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Button from "@mui/material/Button";
import ReasonDialog from "../../components/ui/ReasonDialog";
import { canPush } from "../../features/push-notification/push-access";
import {
  Badge,
  LoadState,
  NotifPage,
  PageHeader,
  Panel,
  Table,
  Tbd,
} from "../../features/notif/components/NotifUi";
import { attempt, useLoad, useRole } from "../../features/notif/notifHooks";
import { fetchMonitor, pauseCampaign, resumeCampaign } from "../../features/notif/services/notif.service";
import { STATUS_LABEL, ratio, type MonitorRow } from "../../features/notif/notif.type";
import { canOpenPath } from "../../lib/navigation/nav.config";

/**
 * ADM-25 Campaign live monitor: live counters, errors, opt-outs and the uninstall guard (over 0.1%
 * within 24 h auto-pauses a campaign). Refreshes every 30 s.
 */
const NotifMonitor = () => {
  const role = useRole();
  const canPause = canPush(role, "pause");
  const mon = useLoad(fetchMonitor);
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
  useEffect(() => {
    const t = setInterval(() => void reload(), 30_000);
    return () => clearInterval(t);
  }, [reload]);

  const rows = mon.data?.campaigns ?? [];
  const perMinute = mon.data?.per_minute ?? [];
  const peak = Math.max(1, ...perMinute.map((p) => p.sent));

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Live monitor"
        title="Running campaigns"
        sub="Live counters, errors, opt-outs and the uninstall guard (over 0.1% within 24 h auto-pauses a campaign)."
        actions={canOpenPath(role, "/push-notifications/kill-switch") && <Button component={Link} to="/push-notifications/kill-switch" color="error" variant="outlined">Kill switch</Button>}
      />
      <LoadState of={mon} what="the live monitor" />
      <Table head={["Campaign", "Sent", "Delivered", "Opened", "Errors", "Opt-outs", "Uninstall guard", ""]}>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="font-bold">{r.nt} · {r.name} <Badge tone={r.status === "paused" ? "bad" : r.status === "running" ? "ok" : "info"}>{STATUS_LABEL[r.status]}</Badge></td>
            <td className="text-right">{r.sent.toLocaleString()}</td>
            <td className="text-right">{ratio(r.delivered, r.sent)}</td>
            <td className="text-right">{ratio(r.opened, r.sent)}</td>
            <td className="text-right">{ratio(r.errors, r.sent + r.errors)}</td>
            <td className="text-right">{ratio(r.opt_outs, r.sent + r.opt_outs)}</td>
            <td>{r.uninstall_guard == null ? <Tbd>[%] needs analytics</Tbd> : `${(r.uninstall_guard * 100).toFixed(2)}%`}</td>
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
        {mon.data && rows.length === 0 && <tr><td colSpan={8} className="text-slate-500">No scheduled, running or paused campaigns.</td></tr>}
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
