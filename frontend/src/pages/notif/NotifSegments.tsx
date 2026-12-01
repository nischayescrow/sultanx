import { useState } from "react";
import { useSelector } from "react-redux";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MyDialog from "../../components/ui/MyDialog";
import { STAFF_ROLE_LABELS, StaffRole } from "../../lib/access/permissions";
import type { RootState } from "../../store/store";
import { formatPushDate } from "../../features/push-notification/push-notification.type";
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
import { attempt, status, useLoad } from "../../features/notif/notifHooks";
import {
  createSegmentRequest,
  fetchSegmentPreview,
  fetchSegmentRequests,
  fetchSegments,
  moveSegmentRequest,
} from "../../features/notif/services/notif.service";
import { gameError, type Segment, type SegmentPreview, type SegmentRequest } from "../../features/notif/notif.type";

const COPY = {
  preview: "Preview",
  sampleNote: "Up to 20 sample players. Ids are pseudonymised (a one-way hash).",
};

const time = (iso: string | null) => (iso ? ` · ${formatPushDate(iso)}` : "");

/**
 * Maulik §108 #7 + §109 (Ashish §68 final): only ADMIN moves a segment
 * request (In build, Live, Rejected). The game checks the same rule
 * (`SEGMENT_REQUEST_MOVERS`).
 */
const SEGMENT_REQUEST_MOVERS: number[] = [StaffRole.ADMIN];

const REQUEST_STATUS = {
  requested: { label: "Requested", tone: "info" },
  in_build: { label: "In build", tone: "acc" },
  live: { label: "Live", tone: "ok" },
  rejected: { label: "Rejected", tone: "bad" },
} as const;

type MoveTo = "in_build" | "live" | "rejected";
const MOVE_TITLE: Record<MoveTo, string> = { in_build: "Move to In build", live: "Mark Live", rejected: "Reject" };

/** Refresh status cell: Live · time, Warehouse · time, or a muted "Not connected". */
const RefreshStatus = ({ s }: { s: Segment }) => {
  const r = s.refresh_status;
  if (!r) return <span className="text-slate-400">—</span>;
  if (r.state === "not_connected") return <span className="text-slate-400">Not connected</span>;
  return <span>{r.state === "live" ? "Live" : "Warehouse"}{time(r.refreshed_at)}</span>;
};

/** ADM-27 Segments: read-only segment logic from the GDD, resolved in DriftGame (no Firebase Audiences). */
const NotifSegments = () => {
  const segs = useLoad(fetchSegments);
  const requests = useLoad(fetchSegmentRequests);
  const [forbidden, setForbidden] = useState(false);
  const [asking, setAsking] = useState(false);
  const [form, setForm] = useState({ name: "", logic: "", use: "", reason: "" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filed, setFiled] = useState<string | null>(null);
  // Maulik §103 #5: every admin role may file a request (a ticket and an audit row only).
  const canAsk = !forbidden;
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canMove = SEGMENT_REQUEST_MOVERS.includes(role ?? -1);
  const [moving, setMoving] = useState<{ row: SegmentRequest; to: MoveTo } | null>(null);
  const [moveForm, setMoveForm] = useState({ segment_id: "", reason: "" });
  const [moveError, setMoveError] = useState<string | null>(null);
  const [movingBusy, setMovingBusy] = useState(false);
  const segIdOk = !moveForm.segment_id.trim() || /^SG-\d{2,3}$/.test(moveForm.segment_id.trim());
  // Maulik §109: Rejected needs a reason (the game refuses it without one).
  const reasonOk = moving?.to !== "rejected" || !!moveForm.reason.trim();
  // Maulik §110 #3: In build → In build changes the library id, so the id is required.
  const changingId = moving?.to === "in_build" && moving.row.status === "in_build";
  const idOk = !changingId || !!moveForm.segment_id.trim();
  const startMove = (row: SegmentRequest, to: MoveTo) => {
    setMoveForm({ segment_id: "", reason: "" });
    setMoveError(null);
    setMoving({ row, to });
  };

  const move = async () => {
    if (!moving) return;
    setMovingBusy(true);
    setMoveError(null);
    try {
      await moveSegmentRequest(moving.row.id, {
        status: moving.to,
        segment_id: moving.to === "in_build" ? moveForm.segment_id.trim() || null : undefined,
        reason: moveForm.reason.trim() || null,
      });
      setMoving(null);
      void requests.reload();
    } catch (e) {
      setMoveError(gameError(e));
    }
    setMovingBusy(false);
  };
  const valid = !!form.name.trim() && !!form.logic.trim() && !!form.reason.trim();

  const submit = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await createSegmentRequest({
        name: form.name.trim(),
        logic: form.logic.trim(),
        use: form.use.trim() || null,
        reason: form.reason.trim(),
      });
      setFiled(res.data.data.request_id);
      setAsking(false);
      setForm({ name: "", logic: "", use: "", reason: "" });
      void requests.reload();
    } catch (e) {
      if (status(e) === 403) {
        setForbidden(true);
        setAsking(false);
      } else setError(gameError(e));
    }
    setSending(false);
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [shown, setShown] = useState<SegmentPreview | null>(null);

  const open = async (id: string) => {
    setBusy(id);
    await attempt(async () => setShown((await fetchSegmentPreview(id)).data.data));
    setBusy(null);
  };

  return (
    <NotifPage>
      <PageHeader
        crumb="Notifications · Segments"
        title="Segments"
        sub="Read-only segment logic from the GDD."
        actions={canAsk && <Button variant="contained" onClick={() => { setError(null); setAsking(true); }}>Request new segment</Button>}
      />
      {filed && <Note>Request filed as <b>{filed}</b>. Analytics will review it.</Note>}
      <LoadState of={segs} what="segments" />
      <Table head={["ID", "Segment", "Logic", "Source", "Refresh", "Refresh status", "Players", ""]}>
        {(segs.data ?? []).map((s) => (
          <tr key={s.id}>
            <td className="font-bold whitespace-nowrap">{s.id}</td>
            <td>{s.name}</td>
            <td className="text-slate-600">{s.logic}</td>
            <td>{s.source}</td>
            <td>{s.refresh}</td>
            <td><RefreshStatus s={s} /></td>
            <td className="text-right">
              {s.available ? (s.players == null ? "—" : s.players.toLocaleString()) : <span title={s.missing ?? ""}><Tbd>[N]</Tbd> <Badge>Not yet</Badge></span>}
            </td>
            <td className="text-right">
              <Button size="small" variant="outlined" disabled={!s.available || busy === s.id} onClick={() => void open(s.id)}>{COPY.preview}</Button>
            </td>
          </tr>
        ))}
      </Table>
      {shown && (
        <Panel label={`Preview · ${shown.id} ${shown.name}`} right={<Button size="small" onClick={() => setShown(null)}>Close</Button>}>
          <p>
            Players in segment: <b>{shown.count == null ? "—" : shown.count.toLocaleString()}</b>
          </p>
          <div className="flex flex-wrap gap-2">
            {shown.sample.length === 0 && <span className="text-slate-500">No sample available.</span>}
            {shown.sample.map((id) => (
              <span key={id} className="rounded-sm border border-slate-300 px-2 py-0.5 font-mono text-xs">{id}</span>
            ))}
          </div>
          <p className="text-sm text-slate-500">{COPY.sampleNote}</p>
        </Panel>
      )}
      <Panel label="Segment requests">
        <LoadState of={requests} what="segment requests" />
        <Table head={["Request", "Logic asked for", "Requested by", "When", "Status", ...(canMove ? [""] : [])]}>
          {(requests.data ?? []).map((r) => (
            <tr key={r.id}>
              <td><span className="font-bold whitespace-nowrap">{r.request_id}</span> · {r.name}</td>
              <td>{r.logic}</td>
              <td>{typeof r.requester_role === "number" ? STAFF_ROLE_LABELS[r.requester_role] ?? r.requester_role : r.requester_role}</td>
              <td>{formatPushDate(r.created_at)}</td>
              {/* Board: Requested / In build / Live / Rejected (Maulik §108 #7, §109). */}
              <td>
                <Badge tone={REQUEST_STATUS[r.status ?? "requested"].tone}>{REQUEST_STATUS[r.status ?? "requested"].label}</Badge>
                {r.segment_id && <span className="text-sm text-slate-500"> · {r.segment_id}</span>}
                {r.status === "rejected" && r.reject_reason && (
                  <span className="block text-sm text-slate-500">{r.reject_reason}</span>
                )}
              </td>
              {canMove && (
                <td className="whitespace-nowrap">
                  {(r.status ?? "requested") === "requested" && (
                    <Button size="small" onClick={() => startMove(r, "in_build")}>Move to In build</Button>
                  )}
                  {r.status === "in_build" && (
                    <Button size="small" onClick={() => startMove(r, "live")}>Mark Live</Button>
                  )}
                  {/* Maulik §110 #3: ADMIN may change the library id while In build (audited). */}
                  {r.status === "in_build" && (
                    <Button size="small" onClick={() => startMove(r, "in_build")}>Change id</Button>
                  )}
                  {/* Maulik §109: Reject from Requested or In build, reason required. */}
                  {((r.status ?? "requested") === "requested" || r.status === "in_build") && (
                    <Button size="small" color="error" onClick={() => startMove(r, "rejected")}>Reject</Button>
                  )}
                </td>
              )}
            </tr>
          ))}
          {requests.data?.length === 0 && <tr><td colSpan={canMove ? 6 : 5} className="text-slate-500">No segment requests yet.</td></tr>}
        </Table>
        <p className="text-sm text-slate-500">
          An In build request turns Live by itself once its segment id shows in the segment library (at once if it is already
          there). Only ADMIN moves requests; Rejected needs a reason. Every move is in the audit log.
        </p>
        <p className="text-sm text-slate-500">A requested segment shows in the table above once it is live.</p>
        <p className="text-sm text-slate-500">Segment logic changes go through analytics review, not panel edits.</p>
      </Panel>
      <MyDialog
        open={!!moving}
        onClose={() => !movingBusy && setMoving(null)}
        headerText={moving ? `${moving.row.request_id}: ${changingId ? "Change segment id" : MOVE_TITLE[moving.to]}` : ""}
      >
        <div className="w-[min(480px,92vw)] p-6 flex flex-col gap-4">
          {moving?.to === "in_build" && (
            <TextField size="small" label={changingId ? "New library segment id" : "Library segment id (optional)"} placeholder="SG-17"
              value={moveForm.segment_id} required={changingId}
              onChange={(e) => setMoveForm({ ...moveForm, segment_id: e.target.value })}
              error={!segIdOk}
              helperText="Format SG-17, not linked to another open request. The request turns Live when this id shows in the segment library (at once if it is already there)." />
          )}
          <TextField size="small" label={moving?.to === "rejected" ? "Reason" : "Reason (optional)"} value={moveForm.reason}
            required={moving?.to === "rejected"}
            onChange={(e) => setMoveForm({ ...moveForm, reason: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 500 } }}
            helperText={`${moving?.to === "rejected" ? "Required. Kept in the audit log and shown on the request. " : ""}${moveForm.reason.length}/500`} />
          {moveError && <Note warn>{moveError}</Note>}
          <div className="flex justify-end gap-2">
            <Button disabled={movingBusy} onClick={() => setMoving(null)}>Cancel</Button>
            <Button variant="contained" color={moving?.to === "rejected" ? "error" : "primary"}
              disabled={movingBusy || !segIdOk || !reasonOk || !idOk} onClick={() => void move()}>Confirm</Button>
          </div>
        </div>
      </MyDialog>
      <MyDialog open={asking} onClose={() => !sending && setAsking(false)} headerText="Request new segment">
        <div className="w-[min(560px,92vw)] p-6 flex flex-col gap-4">
          <TextField size="small" label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 80 } }} helperText={`${form.name.length}/80`} />
          <TextField size="small" label="Logic" multiline minRows={3} value={form.logic} onChange={(e) => setForm({ ...form, logic: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 500 } }} helperText={`${form.logic.length}/500`} />
          <TextField size="small" label="Use (optional)" value={form.use} onChange={(e) => setForm({ ...form, use: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 200 } }} helperText={`${form.use.length}/200`} />
          <TextField size="small" label="Reason" multiline minRows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}
            slotProps={{ htmlInput: { maxLength: 500 } }} helperText={`${form.reason.length}/500`} />
          {error && <Note warn>{error}</Note>}
          <div className="flex justify-end gap-2">
            <Button disabled={sending} onClick={() => setAsking(false)}>Cancel</Button>
            <Button variant="contained" disabled={sending || !valid} onClick={() => void submit()}>Send request</Button>
          </div>
        </div>
      </MyDialog>
      <p className="text-sm text-slate-500">
        &quot;Not yet&quot; segments need data the game does not store yet (hover for what is missing); campaigns cannot target them.
      </p>
    </NotifPage>
  );
};

export default NotifSegments;
