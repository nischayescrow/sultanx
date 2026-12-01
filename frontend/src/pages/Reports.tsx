import { useEffect, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { Link, useSearchParams, type SetURLSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import { captainAuditHref } from "../features/audit/audit.type";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { canOpenPath } from "../lib/navigation/nav.config";
import { canAccess } from "../lib/access/permissions";
import { fmtRiyadh } from "../features/game-config/datetime";
import { fetchCaptainHistory } from "../features/support/services/player-record.service";
import type { CaptainHistoryRow } from "../features/support/player-record.type";
import type { RootState } from "../store/store";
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
  CREW_REASONS,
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

/** Readable action of a Captain history row: the game route without its prefix. */
const historyAction = (row: CaptainHistoryRow) =>
  row.route ? `${row.method ?? ""} ${row.route.replace(/^\/?v1\//, "")}`.trim() : row.module;

/**
 * Maulik §106 (Ashish §66): Support's "Captain's history". This Captain's
 * moderation rows from the game (`support/admin/players/:id/history`), newest
 * first, for roles that read players but can't open the full audit log.
 */
const CaptainHistoryDialog = ({ playerId, onClose }: { playerId: string; onClose: () => void }) => {
  const [rows, setRows] = useState<CaptainHistoryRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = (before?: string) => {
    setLoading(true);
    fetchCaptainHistory(playerId, before)
      .then((res) => {
        setRows((old) => (before ? [...old, ...res.data.data] : res.data.data));
        setNext(res.data.next_before);
        setError(null);
      })
      .catch((err) => setError(apiError(err)))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId]);

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Captain's history · Player ID {playerId}</DialogTitle>
      <DialogContent className="flex flex-col gap-2">
        {error && <Alert severity="error">{error}</Alert>}
        {!error && !loading && rows.length === 0 && (
          <p className="text-sm text-slate-500">No moderation decisions on this Captain yet.</p>
        )}
        {rows.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1 pr-3 font-normal">When</th>
                <th className="py-1 pr-3 font-normal">Action</th>
                <th className="py-1 pr-3 font-normal">By</th>
                <th className="py-1 pr-3 font-normal">Outcome</th>
                <th className="py-1 font-normal">Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 align-top">
                  <td className="py-2 pr-3 whitespace-nowrap">{fmtRiyadh(row.at)}</td>
                  <td className="py-2 pr-3">{historyAction(row)}</td>
                  <td className="py-2 pr-3">{row.role}</td>
                  <td className="py-2 pr-3">{row.outcome}</td>
                  <td className="py-2">{row.reason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
      </DialogContent>
      <DialogActions>
        {next && (
          <Button disabled={loading} onClick={() => load(next)}>Load older</Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};

/**
 * Rows 33 / 44 (Ashish FINAL): "Captain's history" on ADM-18b / 18c. Roles
 * that can open the audit log get ADM-39 filtered to `player:<Player ID>`;
 * Support and other Players roles without it get the game's Captain history
 * (Maulik §106, Ashish §66: the full audit log stays closed to Support).
 * Captain cases only.
 */
const CaptainDecisionsLink = ({ playerId }: { playerId: string | null }) => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [open, setOpen] = useState(false);
  if (!playerId) return null;
  if (!canOpenPath(role, "/audit")) {
    if (!canAccess(role, "players")) return null;
    return (
      <>
        {" · "}
        <button type="button" className="text-blue-700 hover:underline" onClick={() => setOpen(true)}
          title="This Captain's moderation decisions">
          Captain's history
        </button>
        {open && <CaptainHistoryDialog playerId={playerId} onClose={() => setOpen(false)} />}
      </>
    );
  }
  return (
    <>
      {" · "}
      <Link className="text-blue-700 hover:underline" to={captainAuditHref(playerId)}
        title="This Captain's moderation decisions in the audit log">
        Captain's history
      </Link>
    </>
  );
};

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
 * Username (M21, Offensive Username/Profile only: a generated name, no free
 * Rename Card, Customer Support #9).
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
    sub: "For Offensive Username/Profile. The player gets a generated name.",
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

/**
 * ADM-18c name-removal view (Admin canvas, Players). Copy is the board's and the GDD Notifications
 * Catalog / Copy sheet (NT-037, NT-038); `{new_name}` / `{crew_name}` are filled by the game when it sends.
 * "Earlier removals" is the game's count (BF34a #11).
 */
const NAME_COPY = {
  user: {
    tab: "Username",
    nameLabel: "Username",
    shown: "Profile, friend rows, Mini-Card",
    steps: [
      { k: "New name", v: "Generated name (Authentication R21 format)" },
      { k: "Old name", v: "Blocked for everyone" },
      { k: "Rename", v: "With a Rename Card only (no free card)" },
    ],
    nt: "NT-037 · Username changed by moderation",
    to: "The Captain",
    title: "Your Username was changed",
    body: (category: string, _crewName: string) =>
      `Moderation changed your Username to {new_name} (reason: ${category}). You can pick a new one with a Rename Card.`,
  },
  crew: {
    tab: "Crew name",
    nameLabel: "Crew name",
    shown: "Crew card, crew board, Mini-Card",
    steps: [
      { k: "New name", v: "Crew [CREW ID]" },
      { k: "Old name", v: "Blocked for everyone" },
      { k: "Rename", v: "Leader renames once, free (one-time extra; normal rename rules unchanged)" },
      { k: "Until renamed", v: "Gold dot on the leader's Social button" },
    ],
    nt: "NT-038 · Crew name changed by moderation",
    to: "Crew leader only",
    title: "Your crew name was changed",
    body: (category: string, crewName: string) =>
      `Moderation removed your crew name (reason: ${category}). Your crew is now ${crewName}. Rename it once for free in Crew › Settings.`,
  },
} as const;
const NAME_REASONS: Record<"user" | "crew", readonly ReportReason[]> = {
  user: ["offensive_profile"],
  crew: CREW_REASONS,
};
/** BF34a #11 · ADM-18b Evidence · chat and ADM-18c "Earlier removals" (board copy; English only, keyed). */
const EVIDENCE_COPY = {
  chatTitle: "Evidence · chat",
  kept: "Kept 7–14 days",
  empty: "No chat messages on this case (crew chat reports only; snapshots expire).",
  capturedBy: "Captured for",
  original: "Before the filter",
  earlier: "Earlier removals",
  earlierHint: "Earlier cases on this Captain or crew closed with a name removal; this case is not counted.",
};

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
  // ADM-18c: a name case opens in the name-removal view; "Other actions" shows the 18b layout.
  const [fullView, setFullView] = useState(false);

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

  const nameCase =
    kase !== null &&
    (kase.target === "crew"
      ? isCrewReason(kase.reason) && !!kase.crew?.name
      : kase.reason === "offensive_profile");
  const nameView = nameCase && !fullView;
  // In the 18c view the only decision is Remove name.
  const picked: Outcome = nameView ? "rename" : outcome;

  const apply = async () => {
    setSaving(true);
    try {
      if (picked === "rename" && kase?.target === "crew") {
        const res = await removeCrewNameFromCase(caseId, note);
        setReload((n) => n + 1);
        toast.success(`Crew name removed. New name: ${res.data.data.name}`);
      } else if (picked === "rename") {
        const res = await removeUsernameFromCase(caseId, note);
        setReload((n) => n + 1);
        toast.success(`Username removed. New name: ${res.data.data.username}`);
      } else if (picked === "suspend") {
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
  const suspend = picked === "suspend";
  const rename = picked === "rename";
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
  const confirmDialog = (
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
        {playerName(kase.reported)} gets a generated name and a notice; a new name needs a Rename Card.
        The old name is blocked for everyone. The case closes as name removed.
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
  );
  if (nameView) {
    return (
      <NameCaseView kase={kase} open={open} saving={saving} note={note} setNote={setNote}
        onBack={onBack} onOther={() => setFullView(true)} onRemove={() => setConfirming(true)}
        dialog={confirmDialog} />
    );
  }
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
          {!crew && <CaptainDecisionsLink playerId={kase.reported.player_id} />}
        </p>
        {nameCase && (
          <Button size="small" onClick={() => setFullView(false)}>Back to name removal view</Button>
        )}
      </div>
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 flex flex-col gap-4 w-full">
          <Paper className="p-4 flex flex-col gap-2">
            <div className="flex items-center">
              <span className="font-semibold">{EVIDENCE_COPY.chatTitle}</span>
              <span className="ml-auto text-sm text-slate-500">{EVIDENCE_COPY.kept}</span>
            </div>
            {kase.chat_evidence?.length ? (
              kase.chat_evidence.map((ev, i) => (
                <div key={i} className="flex flex-col gap-1">
                  <span className="text-xs text-slate-500">
                    {EVIDENCE_COPY.capturedBy} {playerName(ev.reporter)} · {formatPushDate(ev.captured_at)}
                  </span>
                  {ev.messages.map((m, j) => (
                    <div key={j} className="flex justify-between gap-3 text-sm py-0.5 border-t border-slate-100">
                      <span className="text-slate-500 whitespace-nowrap">
                        {formatPushDate(m.at)} · {playerName(kase.reported)}
                      </span>
                      <b className="text-right whitespace-pre-wrap">
                        {m.text}
                        {m.original !== null && (
                          <span className="block text-xs font-normal text-slate-500">
                            {EVIDENCE_COPY.original}: {m.original}
                          </span>
                        )}
                      </b>
                    </div>
                  ))}
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">{EVIDENCE_COPY.empty}</p>
            )}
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
      {confirmDialog}
    </div>
  );
};

const KV = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm py-1 border-t border-slate-100 first:border-t-0">
    <span className="text-slate-500">{k}</span>
    <b className="text-right">{children}</b>
  </div>
);

/**
 * ADM-18c Name removal (Admin canvas, Players), as drawn: Evidence · name, Reports, What happens, the
 * Decision (Username / Crew name tabs, Reason category chips, Note, Remove name), the NT-037 / NT-038
 * notice preview and the "GDD pending" banner. The case fixes the tab and the reason (the game takes
 * only the note), so the other tab and reasons are shown but not selectable.
 */
const NameCaseView = ({ kase, open, saving, note, setNote, onBack, onOther, onRemove, dialog }: {
  kase: ReportCaseDetail;
  open: boolean;
  saving: boolean;
  note: string;
  setNote: (v: string) => void;
  onBack: () => void;
  onOther: () => void;
  onRemove: () => void;
  dialog: ReactNode;
}) => {
  const crew = kase.target === "crew";
  const tab = crew ? "crew" : "user";
  const copy = NAME_COPY[tab];
  const currentName = crew ? crewName(kase.crew) : playerName(kase.reported);
  const category = REASON_LABELS[kase.reason];
  const newCrewName = `Crew ${kase.crew?.crew_id ?? "{crew ID}"}`;
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <button type="button" className="text-sm text-blue-700 hover:underline" onClick={onBack}>
          Players · Reports
        </button>
        <p className="text-xl font-bold">{caseLabel(kase.case_id)} · {category}</p>
        <p>
          {crew ? (
            <>Reported crew {currentName} · Crew ID {kase.crew?.crew_id ?? "—"} · </>
          ) : (
            <>Reported player {currentName} · Player ID {kase.reported.player_id ?? "—"} · </>
          )}
          {kase.reports.length} reports
          {!crew && <CaptainDecisionsLink playerId={kase.reported.player_id} />}
        </p>
      </div>
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 flex flex-col gap-4 w-full">
          <Paper className="p-4 flex flex-col gap-1">
            <span className="font-semibold mb-1">Evidence · name</span>
            <KV k={copy.nameLabel}>{currentName}</KV>
            <KV k="Shown on">{copy.shown}</KV>
            <KV k={EVIDENCE_COPY.earlier}>
              <span title={EVIDENCE_COPY.earlierHint}>{kase.earlier_removals ?? "—"}</span>
            </KV>
          </Paper>
          <Paper className="p-4 flex flex-col gap-2">
            <span className="font-semibold">Reports</span>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1">Reporter</th><th className="py-1">Reason</th><th className="py-1">When</th>
                </tr>
              </thead>
              <tbody>
                {kase.reports.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="py-1 font-semibold">{playerName(r.reporter)} · {r.reporter.player_id ?? "—"}</td>
                    <td className="py-1">{category}</td>
                    <td className="py-1">{formatPushDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Paper>
          <Paper className="p-4 flex flex-col gap-1">
            <span className="font-semibold mb-1">What happens</span>
            {copy.steps.map((s) => (
              <KV key={s.k} k={s.k}>
                {s.k === "New name" && crew ? newCrewName : s.v}
              </KV>
            ))}
          </Paper>
        </div>
        <div className="w-full lg:w-[380px] flex flex-col gap-4">
          <Paper className="p-4 flex flex-col gap-3" sx={{ borderColor: "primary.main" }} variant="outlined">
            <span className="font-semibold">Decision · Remove Username or Crew name</span>
            <div className="flex gap-2" role="group" aria-label="Name to remove">
              {(["user", "crew"] as const).map((t) => (
                <Button key={t} size="small" variant={t === tab ? "contained" : "outlined"}
                  disabled={t !== tab} aria-pressed={t === tab}>
                  {NAME_COPY[t].tab}
                </Button>
              ))}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-sm text-slate-500">Reason category</span>
              <div className="flex flex-wrap gap-2">
                {NAME_REASONS[tab].map((r) => (
                  <Chip key={r} label={REASON_LABELS[r]} color={r === kase.reason ? "primary" : "default"}
                    variant={r === kase.reason ? "filled" : "outlined"} />
                ))}
              </div>
            </div>
            <TextField label="Note" multiline rows={3} value={open ? note : kase.note ?? ""}
              disabled={!open} inputProps={{ maxLength: 1000 }} onChange={(e) => setNote(e.target.value)} />
            {open ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="contained" disabled={saving} onClick={onRemove}>Remove name</Button>
                <Button size="small" onClick={onOther}>Other actions</Button>
              </div>
            ) : (
              <Alert severity="success">
                {kase.status === "suspended" ? "Suspended" : kase.status === "name_removed" ? "Name removed" : "Dismissed"}{" "}
                {formatPushDate(kase.reviewed_at)}.
              </Alert>
            )}
          </Paper>
          <Paper className="p-4 flex flex-col gap-2">
            <div className="flex items-center">
              <span className="font-semibold">{copy.nt}</span>
              <span className="ml-auto text-sm text-slate-500">Inbox + push</span>
            </div>
            <KV k="Sent to">{copy.to}</KV>
            <div className="rounded-xl bg-slate-100 p-3 flex flex-col gap-1">
              <b className="text-sm">{copy.title}</b>
              <span className="text-sm text-slate-600">{copy.body(category, newCrewName)}</span>
            </div>
          </Paper>
          <Paper className="p-4 flex flex-col gap-1" variant="outlined">
            <span className="font-semibold">GDD pending</span>
            <p className="text-sm text-slate-500">
              Decided by Ashish on 23 Nov: Crew name removal, the crew reason list, NT-037 and NT-038. Not yet
              written in the GDD.
            </p>
          </Paper>
        </div>
      </div>
      {dialog}
    </div>
  );
};

export default Reports;
