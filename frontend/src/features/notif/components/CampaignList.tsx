import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Button from "@mui/material/Button";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import MyDialog from "../../../components/ui/MyDialog";
import ReasonDialog from "../../../components/ui/ReasonDialog";
import { canPush } from "../../push-notification/push-access";
import { formatPushDate } from "../../push-notification/push-notification.type";
import { attempt, useLoad, useRole } from "../notifHooks";
import {
  CANCELLABLE,
  RESCHEDULABLE,
  STATUS_LABEL,
  scheduleText,
  type Campaign,
  type CampaignSchedule,
  type CampaignStatus,
} from "../notif.type";
import { cancelCampaign, fetchCampaigns, rescheduleCampaign } from "../services/notif.service";
import { Badge, LoadState, Note, Panel, Table } from "./NotifUi";
import ScheduleFields from "./ScheduleFields";

const VIEWS = {
  open: { label: "Open", status: "draft,in_review,scheduled,running,paused" },
  draft: { label: "Drafts", status: "draft" },
  done: { label: "Finished", status: "completed,cancelled" },
} as const;
type View = keyof typeof VIEWS;

const PAGE_SIZE = 20;

const TONE: Record<CampaignStatus, "ok" | "bad" | "info" | "acc" | "dim"> = {
  draft: "dim",
  in_review: "acc",
  scheduled: "info",
  running: "ok",
  paused: "bad",
  completed: "dim",
  cancelled: "dim",
};

/**
 * ADM-22a campaign list: every campaign by state. Drafts open in the builder (also after "Request changes"),
 * the rest open on Review. Reschedule is LIVE_OPS (a non-draft goes back to review); cancel is LIVE_OPS/MARKETING.
 * `refresh` reloads the list after the builder saves.
 */
const CampaignList = ({ activeId, refresh }: { activeId: string | null; refresh: number }) => {
  const role = useRole();
  const navigate = useNavigate();
  const canEdit = canPush(role, "writeCampaign");
  const canReschedule = canPush(role, "reschedule");
  const [view, setView] = useState<View>("open");
  const [page, setPage] = useState(1);
  const list = useLoad(async () => {
    const res = await fetchCampaigns({ status: VIEWS[view].status, page, limit: PAGE_SIZE });
    return { data: { data: res.data } };
  }, [view, page, refresh]);
  const [cancelling, setCancelling] = useState<Campaign | null>(null);
  const [rescheduling, setRescheduling] = useState<{ c: Campaign; schedule: CampaignSchedule } | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = list.data?.data ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  const run = async (write: () => Promise<unknown>, done: string) => {
    setBusy(true);
    const ok = await attempt(write, done);
    setBusy(false);
    if (ok) void list.reload();
    return ok;
  };

  return (
    <Panel
      label="Campaigns"
      right={
        <ToggleButtonGroup size="small" exclusive value={view}
          onChange={(_, v: View | null) => {
            if (!v) return;
            setView(v);
            setPage(1);
          }}>
          {(Object.keys(VIEWS) as View[]).map((v) => <ToggleButton key={v} value={v}>{VIEWS[v].label}</ToggleButton>)}
        </ToggleButtonGroup>
      }
    >
      <LoadState of={list} what="campaigns" />
      <Table head={["Campaign", "Status", "Segment", "Send window", "Updated", ""]}>
        {rows.map((c) => (
          <tr key={c.id} className={c.id === activeId ? "bg-amber-500/10" : ""}>
            <td>
              <b>{c.nt} · {c.name}</b>
              {c.status === "draft" && c.review_comment && <div className="text-xs text-red-700">Changes requested: {c.review_comment}</div>}
              {c.status === "paused" && c.pause_reason && <div className="text-xs text-slate-500">Paused: {c.pause_reason}</div>}
            </td>
            <td><Badge tone={TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge></td>
            <td>{c.segment_id}</td>
            <td>{scheduleText(c.schedule)}</td>
            <td className="whitespace-nowrap">{formatPushDate(c.updated_at)}</td>
            <td className="text-right whitespace-nowrap">
              {c.status === "draft" ? (
                <Button size="small" onClick={() => navigate(`/push-notifications?id=${c.id}`)}>{canEdit ? "Edit" : "View"}</Button>
              ) : (
                <Button size="small" component={Link} to={`/push-notifications/review?id=${c.id}`}>Open</Button>
              )}
              {canReschedule && RESCHEDULABLE.includes(c.status) && (
                <Button size="small" disabled={busy} onClick={() => setRescheduling({ c, schedule: c.schedule })}>Reschedule</Button>
              )}
              {canEdit && CANCELLABLE.includes(c.status) && (
                <Button size="small" color="error" disabled={busy} onClick={() => setCancelling(c)}>Cancel</Button>
              )}
            </td>
          </tr>
        ))}
        {list.data && rows.length === 0 && <tr><td colSpan={6} className="text-slate-500">No campaigns here.</td></tr>}
      </Table>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm text-slate-600">
          <Button size="small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          Page {page} of {pages}
          <Button size="small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}

      <ReasonDialog
        reasonRequired
        open={!!cancelling}
        title={`Cancel ${cancelling?.name ?? ""}`}
        confirmLabel="Cancel campaign"
        busy={busy}
        onClose={() => setCancelling(null)}
        onConfirm={async (reason: string) => {
          if (cancelling && (await run(() => cancelCampaign(cancelling.id, reason), "Campaign cancelled"))) setCancelling(null);
        }}
      >
        <p className="text-slate-600">A cancelled campaign stops for good; it cannot be resumed.</p>
      </ReasonDialog>

      <MyDialog open={!!rescheduling} onClose={() => !busy && setRescheduling(null)} headerText={`Reschedule ${rescheduling?.c.name ?? ""}`}>
        {rescheduling && (
          <div className="w-[min(640px,92vw)] p-6 flex flex-col gap-4">
            <ScheduleFields schedule={rescheduling.schedule} disabled={busy}
              onChange={(patch) => setRescheduling({ ...rescheduling, schedule: { ...rescheduling.schedule, ...patch } })} />
            {rescheduling.c.status !== "draft" && (
              <Note warn>The new window needs a fresh approval: the campaign goes back to review.</Note>
            )}
            <div className="flex justify-end gap-2">
              <Button disabled={busy} onClick={() => setRescheduling(null)}>Close</Button>
              <Button variant="contained" disabled={busy}
                onClick={async () => {
                  if (await run(() => rescheduleCampaign(rescheduling.c.id, rescheduling.schedule), "Rescheduled")) setRescheduling(null);
                }}>
                Reschedule
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </Panel>
  );
};

export default CampaignList;
