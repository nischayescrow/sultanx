import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import { httpStatus } from "../features/game-config/datetime";
import { ConfirmDialog } from "../features/notif/components/NotifUi";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import { caseLabel } from "../features/report/report.type";
import {
  decideAppeal,
  fetchAppeal,
  fetchAppeals,
} from "../features/support/services/support.service";
import {
  DECISION_LABELS,
  lengthOf,
  STATUS_COLOR,
  STATUS_LABELS,
  SUSPENSION_LABELS,
  SUSPENSION_REASON_LABELS,
  type AppealDecision,
  type AppealDetail,
  type AppealRow,
  type TicketStatus,
} from "../features/support/support.type";
import RingLoader from "../components/common/loader/RingLoader";

/** ADM-20 "Linked flags": the anti-cheat flags behind the suspension (BF34a #12). */
const LINKED_FLAGS = "Linked flags";

const playerName = (p: { username: string | null; player_id: string | null }) =>
  p.username ?? p.player_id ?? "Deleted account";

/** "7 days · until [DATE]" or "Permanent". */
const rangeOf = (s: { ends_at: string | null; duration_days: number | null }) =>
  s.ends_at === null ? "Permanent" : `${lengthOf(s)} · until ${formatPushDate(s.ends_at)}`;

/**
 * ADM-20 Ban appeals (Admin canvas, Players & Moderation; Customer Support
 * R12–R15): one appeal per suspension, reviewed by a person. Uphold keeps the
 * suspension, Reverse reinstates the account; the reply reaches the player by
 * Inbox and NT-029. New evidence comes in as a normal ticket (ADM-21). The
 * selected appeal stays in the URL (`?appeal=<case no>`).
 */
const BanAppeals = () => {
  const [params, setParams] = useSearchParams();
  const selected = params.get("appeal");
  const [rows, setRows] = useState<AppealRow[]>([]);
  const [total, setTotal] = useState(0);
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 20 });
  const [status, setStatus] = useState<"" | TicketStatus>("");
  const [reload, setReload] = useState(0);
  const query = `${status}|${paginationModel.page}|${paginationModel.pageSize}|${reload}`;
  const [loadedQuery, setLoadedQuery] = useState("");
  const loading = loadedQuery !== query;

  useEffect(() => {
    let live = true;
    fetchAppeals({ status: status || undefined, page: paginationModel.page + 1, limit: paginationModel.pageSize })
      .then((res) => {
        if (!live) return;
        setRows(res.data.data ?? []);
        setTotal(res.data.total ?? 0);
      })
      .catch((error) => live && toast.error(apiError(error)))
      .finally(() => live && setLoadedQuery(query));
    return () => {
      live = false;
    };
  }, [query, status, paginationModel.page, paginationModel.pageSize]);

  const select = (ticketNo: string) => {
    const next = new URLSearchParams(params);
    next.set("appeal", ticketNo);
    setParams(next);
  };

  const columns: GridColDef<AppealRow>[] = [
    {
      field: "ticket_no", headerName: "Appeal", width: 160, sortable: false,
      renderCell: (p) => <Button size="small" onClick={() => select(p.row.ticket_no)}>{p.row.ticket_no}</Button>,
    },
    {
      field: "player", headerName: "Player", flex: 1, minWidth: 200,
      valueGetter: (_v, row) => `${playerName(row.player)} · ${row.player.player_id ?? "—"}`,
    },
    { field: "suspension", headerName: "Suspension", flex: 1, minWidth: 220, valueGetter: (_v, row) => rangeOf(row.suspension) },
    { field: "reason", headerName: "Reason", width: 220, valueGetter: (_v, row) => SUSPENSION_REASON_LABELS[row.reason] },
    { field: "filed_at", headerName: "Filed", width: 190, valueGetter: (_v, row) => formatPushDate(row.filed_at) },
    {
      field: "status", headerName: "Status", width: 150,
      renderCell: (p) => (
        <Chip size="small" color={STATUS_COLOR[p.row.status]}
          label={p.row.decision ? DECISION_LABELS[p.row.decision] : STATUS_LABELS[p.row.status]} />
      ),
    },
  ];

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-sm text-slate-500">Players · Customer Support</p>
        <p className="text-xl font-bold">Ban appeals</p>
        <p>One appeal per suspension, reviewed by a person. New evidence comes in as a normal ticket.</p>
      </div>
      <TextField select size="small" label="Status" value={status} sx={{ width: 180 }}
        onChange={(e) => {
          setStatus(e.target.value as "" | TicketStatus);
          setPaginationModel((m) => ({ ...m, page: 0 }));
        }}>
        <MenuItem value="">All</MenuItem>
        {(Object.keys(STATUS_LABELS) as TicketStatus[]).map((s) => (
          <MenuItem key={s} value={s}>{STATUS_LABELS[s]}</MenuItem>
        ))}
      </TextField>
      <Paper sx={{ height: 420 }}>
        <DataGrid rows={rows} columns={columns} loading={loading} rowCount={total}
          getRowId={(row) => row.ticket_no}
          getRowClassName={(p) => (p.row.ticket_no === selected ? "bg-blue-50" : "")}
          paginationMode="server" paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel} pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick />
      </Paper>
      {selected && <Appeal key={selected} ticketNo={selected} onDecided={() => setReload((n) => n + 1)} />}
    </div>
  );
};

const Appeal = ({ ticketNo, onDecided }: { ticketNo: string; onDecided: () => void }) => {
  const [appeal, setAppeal] = useState<AppealDetail | null>(null);
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState<AppealDecision | null>(null);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const key = `${ticketNo}|${reload}`;
  const [loadedKey, setLoadedKey] = useState("");
  const loading = loadedKey !== key;

  useEffect(() => {
    let live = true;
    fetchAppeal(ticketNo)
      .then((res) => live && setAppeal(res.data.data))
      .catch((error) => {
        if (!live) return;
        setAppeal(null);
        toast.error(apiError(error));
      })
      .finally(() => live && setLoadedKey(key));
    return () => {
      live = false;
    };
  }, [key, ticketNo]);

  const decide = async (decision: AppealDecision) => {
    setSaving(true);
    try {
      const res = await decideAppeal(ticketNo, { decision, text: text.trim() });
      setAppeal(res.data.data);
      setText("");
      toast.success(decision === "reverse" ? "Suspension reversed" : "Suspension upheld");
      onDecided();
    } catch (error) {
      toast.error(apiError(error));
      // Decided meanwhile (e.g. another reviewer): show where it stands now.
      if (httpStatus(error) === 400) setReload((n) => n + 1);
    } finally {
      setSaving(false);
      setConfirming(null);
    }
  };

  if (loading) return <RingLoader />;
  if (!appeal) return <Alert severity="warning">Appeal not found.</Alert>;

  const s = appeal.suspension_view;
  const open = appeal.status !== "resolved";
  const replies = appeal.messages.filter((m) => m.from === "support");
  return (
    <Paper className="p-4 flex flex-col gap-4" sx={{ border: "1px solid", borderColor: "primary.main" }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{appeal.ticket_no} · {playerName(appeal.player)}</span>
        <span className="ml-auto text-sm text-slate-500">First reply 48 h · 24 h for Sultan's VIP Circle</span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Suspension</span>
            <b className="text-right">{SUSPENSION_REASON_LABELS[s.reason]} · {lengthOf(s)} · {SUSPENSION_LABELS[s.status]}</b>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Since</span>
            <b>{formatPushDate(s.starts_at)}{s.ends_at ? ` · until ${formatPushDate(s.ends_at)}` : ""}</b>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Linked report case</span>
            {appeal.linked_case ? (
              <Link className="font-bold text-blue-700 hover:underline"
                to={`/reports?case=${encodeURIComponent(appeal.linked_case.case_id)}`}>
                {caseLabel(appeal.linked_case.case_id)} · {appeal.linked_case.reports} reports · {appeal.linked_case.status}
              </Link>
            ) : (
              <b>—</b>
            )}
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">{LINKED_FLAGS}</span>
            {appeal.linked_flag_ids?.length ? (
              <span className="flex flex-wrap justify-end gap-2">
                {appeal.linked_flag_ids.map((id) => (
                  <Link key={id} className="font-bold text-blue-700 hover:underline"
                    to={`/anti-cheat?flag=${encodeURIComponent(id)}`}>
                    {id.slice(-8).toUpperCase()}
                  </Link>
                ))}
              </span>
            ) : (
              <b>—</b>
            )}
          </div>
          <span className="text-slate-500">Appeal</span>
          <p className="whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
            {appeal.appeal_text}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          {open ? (
            <>
              <TextField label="Reply to the player" multiline rows={3} value={text}
                inputProps={{ maxLength: 2000 }} onChange={(e) => setText(e.target.value)} />
              <div className="flex gap-2">
                <Button variant="outlined" disabled={saving || !text.trim()} onClick={() => setConfirming("uphold")}>
                  Uphold
                </Button>
                <Button variant="contained" disabled={saving || !text.trim()} onClick={() => setConfirming("reverse")}>
                  Reverse
                </Button>
              </div>
            </>
          ) : (
            <Alert severity="success">
              {appeal.decision ? DECISION_LABELS[appeal.decision] : STATUS_LABELS[appeal.status]}
              {replies.length > 0 && ` ${formatPushDate(replies[replies.length - 1].at)}`}.
            </Alert>
          )}
          {replies.map((m, i) => (
            <p key={i} className="whitespace-pre-wrap text-sm rounded-md border border-slate-200 px-3 py-2">
              <span className="text-slate-500">{formatPushDate(m.at)} · Support</span>
              <br />
              {m.text}
            </p>
          ))}
          <p className="text-sm text-slate-500">The reply arrives by notification and Inbox (NT-029).</p>
        </div>
      </div>
      <ConfirmDialog open={!!confirming} busy={saving}
        confirmLabel={confirming === "reverse" ? "Reverse" : "Uphold"}
        title={`${confirming === "reverse" ? "Reverse" : "Uphold"} ${appeal.ticket_no}`}
        onClose={() => setConfirming(null)} onConfirm={() => confirming && void decide(confirming)}>
        {confirming === "reverse"
          ? `The suspension ends now and ${playerName(appeal.player)} can sign in again. `
          : "The suspension stays as it is. "}
        Your reply is sent to the player. This is the only appeal for this suspension.
      </ConfirmDialog>
    </Paper>
  );
};

export default BanAppeals;
