import { ROLE_LABEL } from "../../../lib/access/role-labels";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../../../store/store";
import api from "../../../lib/api";
import MyDialog from "../../../components/ui/MyDialog";
import { StaffRole } from "../../../lib/access/permissions";
import { apiError, formatPushDate } from "../../push-notification/push-notification.type";
import RingLoader from "../../../components/common/loader/RingLoader";

/** BF34b NEW-6: one design change request (game `DesignChangeView`). */
export type DesignChangeRequest = {
  id: string;
  request_id: string;
  gdd_doc: string;
  gdd_rule: string;
  change: string;
  reason: string;
  source_page: string | null;
  proposer_role: string;
  created_at: string;
  status: DesignChangeStatus;
  status_reason: string | null;
  status_at: string | null;
};

/** Ashish 2026-12-01 row 12: Submitted → In review → Accepted / Rejected / Parked; row 17: Parked → In review. */
export type DesignChangeStatus = "submitted" | "in_review" | "accepted" | "rejected" | "parked";
const STATUS_LABEL: Record<DesignChangeStatus, string> = {
  submitted: "Submitted",
  in_review: "In review",
  accepted: "Accepted",
  rejected: "Rejected",
  parked: "Parked",
};
const NEXT: Record<DesignChangeStatus, DesignChangeStatus[]> = {
  submitted: ["in_review"],
  in_review: ["accepted", "rejected", "parked"],
  accepted: [],
  rejected: [],
  parked: ["in_review"],
};
const ACTION_LABEL: Partial<Record<DesignChangeStatus, string>> = {
  in_review: "Start review",
  accepted: "Accept",
  rejected: "Reject",
  parked: "Park",
};

const setDesignChangeStatus = (id: string, body: { status: DesignChangeStatus; reason: string | null }) =>
  api.post<{ data: DesignChangeRequest }>(`/admin/design-change/${encodeURIComponent(id)}/status`, body);

const proposeDesignChange = (body: {
  gdd_doc: string;
  gdd_rule: string;
  change: string;
  reason: string;
  source_page?: string;
}) => api.post<{ data: DesignChangeRequest }>("/admin/design-change", body);

const fetchDesignChanges = () =>
  api.get<{ data: DesignChangeRequest[]; total: number }>("/admin/design-change?limit=25");

/** Who may propose and view the list (game: LIVE_OPS, DESIGN, LEAD, ADMIN; Maulik §108 #6). */
const PROPOSERS: number[] = [StaffRole.ADMIN, StaffRole.LIVE_OPS, StaffRole.DESIGN, StaffRole.LEAD];
const READERS: number[] = PROPOSERS;
/** Only Ashish (DESIGN) moves a request on (row 12); the game refuses ADMIN too. */
const CLOSER = StaffRole.DESIGN;

const EMPTY = { gdd_doc: "", gdd_rule: "", change: "", reason: "" };

/**
 * ADM-45 "Propose a design change" (BF34b NEW-6, Ashish 2026-11-30 #5): the
 * request is logged and emailed to Ashish; nothing in the config or the GDD
 * changes until he decides. `sourcePage` is the board id (e.g. "ADM-45").
 */
export const DesignChangeButton = ({
  sourcePage,
  defaultDoc = "",
  onSent,
}: {
  sourcePage: string;
  defaultDoc?: string;
  onSent?: () => void;
}) => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [busy, setBusy] = useState(false);
  if (!PROPOSERS.includes(role ?? -1)) return null;

  const valid =
    form && form.gdd_doc.trim() && form.gdd_rule.trim() && form.change.trim() && form.reason.trim();
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) =>
    setForm((f) => (f ? { ...f, [key]: e.target.value } : f));

  const send = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const res = await proposeDesignChange({
        gdd_doc: form.gdd_doc.trim(),
        gdd_rule: form.gdd_rule.trim(),
        change: form.change.trim(),
        reason: form.reason.trim(),
        source_page: sourcePage,
      });
      toast.success(`Sent to ${ROLE_LABEL.design} as ${res.data.data.request_id}`);
      setForm(null);
      onSent?.();
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="outlined" onClick={() => setForm({ ...EMPTY, gdd_doc: defaultDoc })}>
        Propose a design change
      </Button>
      <MyDialog open={!!form} onClose={() => setForm(null)} headerText="Propose a design change">
        {form && (
          <div className="w-[min(600px,92vw)] p-6 flex flex-col gap-3">
            <p className="text-sm text-slate-600">
              Goes to {ROLE_LABEL.design} for review (logged, with an email). Nothing changes in the game or
              the GDD until {ROLE_LABEL.design} decides.
            </p>
            <TextField size="small" label="GDD document" required value={form.gdd_doc}
              slotProps={{ htmlInput: { maxLength: 120 } }} onChange={set("gdd_doc")} />
            <TextField size="small" label="Rule" required value={form.gdd_rule}
              placeholder="e.g. Speed points, 60–119 km/h" slotProps={{ htmlInput: { maxLength: 200 } }}
              onChange={set("gdd_rule")} />
            <TextField label="Proposed change" required multiline minRows={3} value={form.change}
              slotProps={{ htmlInput: { maxLength: 2000 } }} onChange={set("change")} />
            <TextField label="Reason" required multiline minRows={2} value={form.reason}
              slotProps={{ htmlInput: { maxLength: 1000 } }} onChange={set("reason")} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
              <Button variant="contained" disabled={!valid || busy} onClick={() => void send()}>
                Send to {ROLE_LABEL.design}
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </>
  );
};

/** The request list: every ADM-45 role views it; only Ashish (DESIGN) moves a request. */
export const DesignChangeList = ({ reloadKey = 0 }: { reloadKey?: number }) => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canRead = READERS.includes(role ?? -1);
  const canMove = role === CLOSER;
  const [rows, setRows] = useState<DesignChangeRequest[] | null>(null);
  const [moving, setMoving] = useState<{ row: DesignChangeRequest; to: DesignChangeStatus } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!canRead) return;
    fetchDesignChanges()
      .then((res) => setRows(res.data.data ?? []))
      .catch((error) => toast.error(apiError(error)));
  }, [canRead, reloadKey, tick]);

  const move = async () => {
    if (!moving) return;
    setBusy(true);
    try {
      await setDesignChangeStatus(moving.row.id, { status: moving.to, reason: reason.trim() || null });
      toast.success(`${moving.row.request_id}: ${STATUS_LABEL[moving.to]}`);
      setMoving(null);
      setTick((t) => t + 1);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBusy(false);
    }
  };

  if (!canRead) return null;
  return (
    <Paper className="p-4">
      <p className="font-semibold mb-2">Design change requests</p>
      <p className="text-xs text-slate-500 mb-2">
        Submitted → In review → Accepted (GDD updated) / Rejected (reason required) / Parked (can be reopened). Only {ROLE_LABEL.design} closes a
        request; every change is in the audit log.
      </p>
      {!rows ? (
        <RingLoader size="sm" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No requests yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-3 font-normal">Request</th>
              <th className="py-1 pr-3 font-normal">GDD doc · rule</th>
              <th className="py-1 pr-3 font-normal">Proposed change</th>
              <th className="py-1 pr-3 font-normal">Reason</th>
              <th className="py-1 pr-3 font-normal">From</th>
              <th className="py-1 pr-3 font-normal">When</th>
              <th className="py-1 font-normal">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 align-top">
                <td className="py-2 pr-3 font-medium">{r.request_id}</td>
                <td className="py-2 pr-3">{r.gdd_doc} · {r.gdd_rule}</td>
                <td className="py-2 pr-3 whitespace-pre-wrap">{r.change}</td>
                <td className="py-2 pr-3 whitespace-pre-wrap">{r.reason}</td>
                <td className="py-2 pr-3">{r.proposer_role}{r.source_page ? ` · ${r.source_page}` : ""}</td>
                <td className="py-2 pr-3">{formatPushDate(r.created_at)}</td>
                <td className="py-2">
                  <div className="flex flex-col items-start gap-1">
                    <Chip size="small" variant="outlined" label={STATUS_LABEL[r.status ?? "submitted"]}
                      color={r.status === "accepted" ? "success" : r.status === "rejected" ? "error" : "default"} />
                    {r.status_reason && <span className="text-xs text-slate-500">{r.status_reason}</span>}
                    {canMove && NEXT[r.status ?? "submitted"].map((to) => (
                      <Button key={to} size="small" onClick={() => { setMoving({ row: r, to }); setReason(""); }}>
                        {r.status === "parked" && to === "in_review" ? "Reopen" : ACTION_LABEL[to]}
                      </Button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <MyDialog open={!!moving} onClose={() => !busy && setMoving(null)}
        headerText={moving ? `${moving.row.request_id} → ${STATUS_LABEL[moving.to]}` : "Change status"}>
        {moving && (
          <div className="w-[min(520px,92vw)] p-6 flex flex-col gap-3">
            <TextField label={moving.to === "rejected" ? "Reason" : "Reason (optional)"} required={moving.to === "rejected"}
              multiline minRows={2} value={reason} slotProps={{ htmlInput: { maxLength: 1000 } }}
              onChange={(e) => setReason(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setMoving(null)} disabled={busy}>Cancel</Button>
              <Button variant="contained" disabled={busy || (moving.to === "rejected" && !reason.trim())}
                onClick={() => void move()}>
                {ACTION_LABEL[moving.to]}
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </Paper>
  );
};
