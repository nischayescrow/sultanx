import { useEffect, useState } from "react";
import { useSearchParams, type SetURLSearchParams } from "react-router-dom";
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
import {
  dismissReportCase,
  fetchReportCase,
  fetchReportCases,
  removeCrewNameFromCase,
  removeUsernameFromCase,
  suspendReportCase,
} from "../features/report/services/report.service";
import {
  ageOf,
  CASE_STATUS_LABELS,
  caseLabel,
  isCrewReason,
  REASON_LABELS,
  SURFACE_LABELS,
  type ReportCaseDetail,
  type ReportCaseRow,
  type ReportCrewRef,
  type ReportReason,
} from "../features/report/report.type";

const REASON_FILTERS: { value: "" | ReportReason; label: string }[] = [
  { value: "", label: "All" },
  { value: "harassment", label: REASON_LABELS.harassment },
  { value: "offensive_profile", label: REASON_LABELS.offensive_profile },
  { value: "cheating", label: REASON_LABELS.cheating },
  // M21 round 2: crew reports (SOC-14c).
  { value: "offensive_crew_name", label: `Crew · ${REASON_LABELS.offensive_crew_name}` },
  { value: "impersonation", label: `Crew · ${REASON_LABELS.impersonation}` },
  { value: "spam_advertising", label: `Crew · ${REASON_LABELS.spam_advertising}` },
];

const STATUS_FILTERS = ["", "open", "dismissed", "suspended", "name_removed"];

const playerName = (p: { username: string | null; player_id: string | null }) =>
  p.username ?? p.player_id ?? "Deleted account";

/** M21 round 2: a crew case names the crew ("Name [TAG]"); a disbanded crew has no name any more. */
const crewName = (c: ReportCrewRef | null) =>
  c?.name ? `${c.name}${c.tag ? ` [${c.tag}]` : ""}` : "Disbanded crew";

/** Queue "Reported" cell: the Captain, or the crew with its Crew ID. */
const subjectLabel = (row: ReportCaseRow) =>
  row.target === "crew"
    ? `Crew · ${crewName(row.crew)} · ${row.crew?.crew_id ?? "—"}`
    : `${playerName(row.reported)} · ${row.reported.player_id ?? "—"}`;

/** Queue view from the URL; anything unknown falls back to the default (open, page 1, 20). */
const queueOf = (params: URLSearchParams) => {
  const reason = params.get("reason") ?? "";
  const status = params.get("status") ?? "open";
  const page = Number(params.get("page"));
  const size = Number(params.get("size"));
  return {
    reason: (REASON_FILTERS.some((r) => r.value === reason) ? reason : "") as "" | ReportReason,
    status: STATUS_FILTERS.includes(status) ? status : "open",
    page: Number.isInteger(page) && page > 1 ? page - 1 : 0,
    // Must be one of the grid's options, or it hides the page-size select.
    pageSize: PaginationOption.includes(size) ? size : 20,
  };
};

/**
 * ADM-18a Reports and ADM-18b Report case (Admin canvas, Players &
 * Moderation): the three fixed reasons from profiles, chat and Crews, human
 * review only, no auto-ban (Friend System R26–R29). The case opens on the
 * same page (`?case=<id>`); the queue's filters and page stay in the URL too,
 * so going back returns to the same view. Decisions: Dismiss, Suspend
 * (M13: the account is blocked, APP-12 at launch, one appeal) and Remove
 * Username (M21, Offensive Username/Profile only: a generated name and one
 * free Rename Card, Customer Support #9).
 */
const Reports = () => {
  const [params, setParams] = useSearchParams();
  const caseId = params.get("case");
  const setCase = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("case", id);
    else next.delete("case");
    setParams(next);
  };
  return caseId ? (
    <ReportCase caseId={caseId} onBack={() => setCase(null)} />
  ) : (
    <ReportQueue params={params} setParams={setParams} onOpen={setCase} />
  );
};

const ReportQueue = ({ params, setParams, onOpen }: {
  params: URLSearchParams;
  setParams: SetURLSearchParams;
  onOpen: (id: string) => void;
}) => {
  const [rows, setRows] = useState<ReportCaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const { reason, status, page, pageSize } = queueOf(params);
  const paginationModel = { page, pageSize };
  // Filter and page changes replace the history entry; opening a case adds one.
  const setQuery = (patch: Partial<Record<"reason" | "status" | "page" | "size", string>>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };
  const query = `${reason}|${status}|${page}|${pageSize}`;
  const [loadedQuery, setLoadedQuery] = useState("");
  const loading = loadedQuery !== query;

  useEffect(() => {
    let live = true;
    fetchReportCases({
      status: status || undefined,
      reason: reason || undefined,
      page: page + 1,
      limit: pageSize,
    })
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
  }, [query, reason, status, page, pageSize]);

  const columns: GridColDef<ReportCaseRow>[] = [
    {
      field: "case_id", headerName: "Case", width: 140, sortable: false,
      renderCell: (p) => (
        <Button size="small" onClick={() => onOpen(p.row.case_id)}>{caseLabel(p.row.case_id)}</Button>
      ),
    },
    { field: "reason", headerName: "Reason", width: 240, valueGetter: (_v, row) => REASON_LABELS[row.reason] },
    {
      field: "reported", headerName: "Reported", flex: 1, minWidth: 200,
      valueGetter: (_v, row) => subjectLabel(row),
    },
    { field: "reports", headerName: "Reports", width: 100, align: "right", headerAlign: "right" },
    {
      field: "surfaces", headerName: "From", flex: 1, minWidth: 200, sortable: false,
      valueGetter: (_v, row) => row.surfaces.map((s) => SURFACE_LABELS[s] ?? s).join(", "),
    },
    { field: "oldest_at", headerName: "Oldest", width: 110, valueGetter: (_v, row) => ageOf(row.oldest_at) },
    {
      field: "status", headerName: "Status", width: 120,
      renderCell: (p) => (
        <Chip size="small" label={CASE_STATUS_LABELS[p.row.status] ?? p.row.status}
          color={p.row.status === "open" ? "warning" : "default"} />
      ),
    },
  ];

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-sm text-slate-500">Players · Reports</p>
        <p className="text-xl font-bold">Reports</p>
        <p>Three fixed reasons, from profiles, chat and Crews. Human review only; no auto-ban.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Reason">
        {REASON_FILTERS.map((r) => (
          <Chip
            key={r.label}
            label={r.label}
            color={reason === r.value ? "primary" : "default"}
            variant={reason === r.value ? "filled" : "outlined"}
            onClick={() => setQuery({ reason: r.value, page: "1" })}
          />
        ))}
        <TextField select size="small" label="Status" value={status} sx={{ minWidth: 150, ml: "auto" }}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          onChange={(e) => setQuery({ status: e.target.value, page: "1" })}>
          <MenuItem value="">All</MenuItem>
          <MenuItem value="open">open</MenuItem>
          <MenuItem value="dismissed">dismissed</MenuItem>
          <MenuItem value="suspended">suspended</MenuItem>
          <MenuItem value="name_removed">{CASE_STATUS_LABELS.name_removed}</MenuItem>
        </TextField>
      </div>
      <Paper sx={{ height: 560 }}>
        <DataGrid rows={rows} columns={columns} loading={loading} rowCount={total}
          getRowId={(row) => row.case_id}
          paginationMode="server" paginationModel={paginationModel}
          onPaginationModelChange={(m) => setQuery({ page: String(m.page + 1), size: String(m.pageSize) })}
          pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick />
      </Paper>
      <Alert severity="info">
        Chat text is kept 7–14 days server-side for report review only. Voice is not recorded.
        Reports also feed anti-cheat layer 5.
      </Alert>
    </div>
  );
};

type Outcome = "dismiss" | "rename" | "suspend";

const OUTCOMES: { key: Outcome; title: string; sub: string; crewSub?: string; ready: boolean }[] = [
  { key: "dismiss", title: "Dismiss", sub: "No action.", ready: true },
  {
    key: "rename",
    title: "Remove Username or Crew name",
    sub: "For Offensive Username/Profile. The player gets one free Rename Card.",
    crewSub:
      "For crew reports. The crew becomes \"Crew {crew ID}\"; the old name is blocked; the Leader can rename once for free.",
    ready: true,
  },
  {
    key: "suspend",
    title: "Suspend",
    sub: "Suspension Screen at launch with reason and duration; one appeal.",
    ready: true,
  },
];

/** The GDD names no lengths (Customer Support R11: a duration only when temporary): days 1–3650, or permanent. */
const daysOk = (days: string) => /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= 3650;

const ReportCase = ({ caseId, onBack }: { caseId: string; onBack: () => void }) => {
  const [kase, setKase] = useState<ReportCaseDetail | null>(null);
  const [loadedId, setLoadedId] = useState("");
  const loading = loadedId !== caseId;
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState<Outcome>("dismiss");
  const [permanent, setPermanent] = useState(false);
  const [days, setDays] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    fetchReportCase(caseId)
      .then((res) => live && setKase(res.data.data))
      .catch((error) => {
        if (!live) return;
        setKase(null);
        toast.error(apiError(error));
      })
      .finally(() => live && setLoadedId(caseId));
    return () => {
      live = false;
    };
  }, [caseId, reload]);

  const apply = async () => {
    setSaving(true);
    try {
      if (outcome === "rename" && kase?.target === "crew") {
        const res = await removeCrewNameFromCase(caseId, note);
        setReload((n) => n + 1);
        toast.success(`Crew name removed. New name: ${res.data.data.name}`);
      } else if (outcome === "rename") {
        const res = await removeUsernameFromCase(caseId, note);
        setReload((n) => n + 1);
        toast.success(`Username removed. New name: ${res.data.data.username}`);
      } else if (outcome === "suspend") {
        await suspendReportCase(caseId, {
          permanent,
          ...(permanent ? {} : { duration_days: Number(days) }),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        setReload((n) => n + 1);
        toast.success("Account suspended");
      } else {
        const res = await dismissReportCase(caseId, note);
        setKase(res.data.data);
        toast.success("Case dismissed");
      }
    } catch (error) {
      // The game refuses Suspend on an account that is already blocked: banned, deleted or staff.
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code;
      toast.error(
        code === "ACCOUNT_NOT_ACTIVE"
          ? "This account is already blocked (banned, being deleted or staff), so a suspension isn't needed."
          : code === "REASON_NOT_OFFENSIVE"
            ? kase?.target === "crew"
              ? "Remove Crew name is only for crew reports (Offensive Crew name, Impersonation, Spam / advertising)."
              : "Remove Username is only for Offensive Username/Profile reports."
            : code === "CASE_IS_CREW"
              ? "This is a crew report: Dismiss or Remove Crew name."
              : code === "CASE_NOT_CREW"
                ? "This report is about a Captain, not a crew."
                : apiError(error),
      );
      // Closed, removed or already suspended meanwhile (e.g. another reviewer): show where it stands now.
      const status = httpStatus(error);
      if (status === 400 || status === 404 || status === 409) setReload((n) => n + 1);
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  if (loading) return <div className="p-6">Loading…</div>;
  if (!kase) {
    return (
      <div className="p-6 flex flex-col gap-3 items-start">
        <Alert severity="warning">Report case not found.</Alert>
        <Button onClick={onBack}>Back to Reports</Button>
      </div>
    );
  }

  const open = kase.status === "open";
  const suspend = outcome === "suspend";
  const rename = outcome === "rename";
  const crew = kase.target === "crew";
  // Who the decision is about: the Captain, or the crew (M21 round 2).
  const subject = crew ? crewName(kase.crew) : playerName(kase.reported);
  const renameLabel = crew ? "Remove Crew name" : "Remove Username";
  // A disbanded crew has no name left to remove (the game answers 404 "Crew not found"): Dismiss only.
  const disbanded = crew && !kase.crew?.name;
  // The game removes a Username only on an Offensive Username/Profile case and a Crew name on any crew
  // reason (Ashish 2026-11-23); a crew has no account to suspend.
  const allowed = (o: (typeof OUTCOMES)[number]) =>
    o.ready &&
    (o.key !== "rename" ||
      (crew ? isCrewReason(kase.reason) && !disbanded : kase.reason === "offensive_profile")) &&
    (o.key !== "suspend" || !crew);
  const ready = !suspend || permanent || daysOk(days);
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <button type="button" className="text-sm text-blue-700 hover:underline" onClick={onBack}>
          Players · Reports
        </button>
        <p className="text-xl font-bold">
          {caseLabel(kase.case_id)} · {REASON_LABELS[kase.reason]}
        </p>
        <p>
          {crew ? (
            <>Reported crew {crewName(kase.crew)} · Crew ID {kase.crew?.crew_id ?? "—"} · </>
          ) : (
            <>Reported player {playerName(kase.reported)} · Player ID {kase.reported.player_id ?? "—"} · </>
          )}
          {kase.reports.length} reports
        </p>
      </div>
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 flex flex-col gap-4 w-full">
          <Paper className="p-4 flex flex-col gap-2">
            <div className="flex items-center">
              <span className="font-semibold">Evidence · chat</span>
              <span className="ml-auto text-sm text-slate-500">Kept 7–14 days</span>
            </div>
            <p className="text-sm text-slate-500">
              No chat evidence yet: reported messages are attached once chat arrives (M11).
            </p>
          </Paper>
          <Paper className="p-4 flex flex-col gap-2">
            <span className="font-semibold">Reports</span>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1">Reporter</th>
                  <th className="py-1">Where</th>
                  <th className="py-1">When</th>
                </tr>
              </thead>
              <tbody>
                {kase.reports.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="py-1 font-semibold">
                      {playerName(r.reporter)} · {r.reporter.player_id ?? "—"}
                    </td>
                    <td className="py-1">{SURFACE_LABELS[r.surface] ?? r.surface}</td>
                    <td className="py-1">{formatPushDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Paper>
        </div>
        <div className="w-full lg:w-[380px] flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-3">
            <span className="font-semibold">Decision</span>
            {disbanded && open && (
              <Alert severity="info">This crew has been disbanded, so there is no name to remove. Dismiss the case.</Alert>
            )}
            {OUTCOMES.map((o) => (
              <button
                key={o.key}
                type="button"
                disabled={!allowed(o) || !open}
                aria-pressed={o.key === outcome && open}
                onClick={() => setOutcome(o.key)}
                className={`text-left rounded-md border p-3 flex flex-col gap-1 ${
                  o.key === outcome && open ? "border-blue-600 bg-blue-50" : "border-slate-200"
                } ${!allowed(o) ? "opacity-50 cursor-not-allowed" : ""}`}
              >
                <span className="font-semibold">{o.title}</span>
                <span className="text-sm text-slate-500">{crew && o.crewSub ? o.crewSub : o.sub}</span>
              </button>
            ))}
            <div className="flex gap-2">
              <TextField select size="small" label="Suspension length" sx={{ flex: 1 }}
                value={permanent ? "permanent" : "temporary"} disabled={!open || !suspend}
                onChange={(e) => setPermanent(e.target.value === "permanent")}>
                <MenuItem value="temporary">Temporary</MenuItem>
                <MenuItem value="permanent">Permanent</MenuItem>
              </TextField>
              {!permanent && (
                <TextField size="small" label="Days" type="number" sx={{ width: 110 }} value={days}
                  disabled={!open || !suspend} error={suspend && open && days !== "" && !daysOk(days)}
                  slotProps={{ htmlInput: { min: 1, max: 3650, step: 1 } }}
                  onChange={(e) => setDays(e.target.value)} />
              )}
            </div>
            <TextField label="Note" multiline rows={3} value={open ? note : kase.note ?? ""}
              disabled={!open} inputProps={{ maxLength: 1000 }}
              onChange={(e) => setNote(e.target.value)} />
            {open ? (
              <Button variant="contained" sx={{ alignSelf: "flex-start" }} disabled={saving || !ready}
                onClick={() => setConfirming(true)}>
                Apply decision
              </Button>
            ) : (
              <Alert severity="success">
                {kase.status === "suspended"
                  ? "Suspended"
                  : kase.status === "name_removed"
                    ? "Name removed"
                    : "Dismissed"}{" "}
                {formatPushDate(kase.reviewed_at)}.
              </Alert>
            )}
          </Paper>
          <Paper className="p-4 flex flex-col gap-1" variant="outlined">
            <span className="font-semibold">Not in the GDD</span>
            <p className="text-sm text-slate-500">
              Suspension lengths, a warning action, case states, and whether reporters hear the
              outcome.
            </p>
          </Paper>
        </div>
      </div>
      <ConfirmDialog open={confirming} busy={saving}
        confirmLabel={rename ? renameLabel : suspend ? "Suspend" : "Dismiss"}
        title={`${rename ? renameLabel : suspend ? "Suspend" : "Dismiss"} ${caseLabel(kase.case_id)}`}
        onClose={() => setConfirming(false)} onConfirm={() => void apply()}>
        {rename && crew ? (
          <>
            {subject} becomes "Crew {kase.crew?.crew_id ?? "{crew ID}"}". The old name is blocked for everyone,
            this crew included. The Leader gets a notice and can rename the crew once for free. The case closes
            as name removed.
          </>
        ) : rename ? (
          <>
            {playerName(kase.reported)} gets a generated name, a notice and one free Rename Card to choose a
            new one. The old name is blocked for everyone. The case closes as name removed.
          </>
        ) : suspend ? (
          <>
            {playerName(kase.reported)} is signed out and sees the Suspension Screen at launch
            ({permanent ? "permanent" : `${days} day${days === "1" ? "" : "s"}`}), with one appeal. The case
            closes as suspended.
          </>
        ) : (
          <>
            The case closes with no action against {subject}. A dismissed case can't be
            reopened here.
          </>
        )}
      </ConfirmDialog>
    </div>
  );
};

export default Reports;
