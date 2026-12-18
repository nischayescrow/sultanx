import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Paper from "@mui/material/Paper";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import toast from "react-hot-toast";
import { PaginationOption } from "../../../components/common/Constants";
import MyDialog from "../../../components/ui/MyDialog";
import { apiError } from "../../push-notification/push-notification.type";
import { exportAudit, searchAudit } from "../services/audit.service";
import type { AuditFilters, AuditRow } from "../audit.type";
import { AUDIT_MODULE_KEY, AUDIT_MODULES, auditModule, type AuditModule } from "../audit.type";
import { diffPayloads } from "../../game-config/config-diff";

/** First changed setting of a row and the old → new text; "+N more" when several changed. */
const oldNew = (row: AuditRow) => {
  // SX-81: a staff change names the staff member, not their id.
  const target = row.targetName ? `Staff: ${row.targetName}` : (row.target ?? "");
  if (row.before === null && row.after === null) return { setting: target, text: "" };
  if (row.before === undefined && row.after === undefined) return { setting: target, text: "" };
  const changes = diffPayloads(row.before, row.after);
  if (changes.length === 0) return { setting: target, text: "" };
  const first = changes[0];
  const more = changes.length > 1 ? `  (+${changes.length - 1} more)` : "";
  return { setting: `${target} · ${first.path}`, text: `${first.before} → ${first.after}${more}` };
};

const csvCell = (value: unknown) => {
  const text =
    value === null || value === undefined
      ? ""
      : typeof value === "string"
        ? value
        : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
};

/**
 * SX-85: audit times are on the server clock (Asia/Riyadh, UTC+3, no daylight saving),
 * like the top bar, not the browser's time zone. Seconds kept for ordering.
 */
const RIYADH_AUDIT_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Riyadh",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** "18 Dec 2026, 13:46:05 Riyadh"; "—" when missing. */
const auditTime = (value?: string | null) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? `${RIYADH_AUDIT_FMT.format(date)} Riyadh` : "—";
};

/** Start of day → ISO, end of day → ISO, for the date filters (Riyadh days, SX-85). */
const dayBound = (day: string, end: boolean) =>
  day ? new Date(`${day}T${end ? "23:59:59.999" : "00:00:00"}+03:00`).toISOString() : "";

const JsonBlock = ({ label, value }: { label: string; value: unknown }) => (
  <div>
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
      {label}
    </p>
    <pre className="mt-1 text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto max-h-80">
      {JSON.stringify(value, null, 2)}
    </pre>
  </div>
);

/**
 * The permanent audit log shared with DriftGame: every staff write, who made
 * it, the reason, and old → new values (Lobby_Config R9–R11).
 */
const AdminAuditLog = () => {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actor, setActor] = useState("");
  // `/audit?target=…` (rows 33 / 44: ADM-18 "Captain's history" opens one Captain's rows).
  const [params] = useSearchParams();
  const urlTarget = params.get("target")?.trim() ?? "";
  const [target, setTarget] = useState(urlTarget);
  const [outcome, setOutcome] = useState<AuditFilters["outcome"]>("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 10 });
  const [detail, setDetail] = useState<AuditRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const [module, setModule] = useState<AuditModule | "All">("All");

  const filters = (targetText = target, mod = module): AuditFilters => ({
    actor: actor.trim(),
    target: targetText.trim(),
    outcome,
    module: mod === "All" ? "" : AUDIT_MODULE_KEY[mod],
    from: dayBound(fromDay, false),
    to: dayBound(toDay, true),
  });

  const load = async (
    page = paginationModel.page,
    pageSize = paginationModel.pageSize,
    targetText = target,
    mod = module,
  ) => {
    setLoading(true);
    try {
      const res = await searchAudit(filters(targetText, mod), pageSize, page);
      setRows(res.data.data ?? []);
      setTotal(res.data.total ?? 0);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize]);

  // A new `?target=` while the page is open (e.g. another Captain's link) replaces the filter.
  const firstUrlTarget = useRef(true);
  useEffect(() => {
    if (firstUrlTarget.current) {
      firstUrlTarget.current = false;
      return;
    }
    setTarget(urlTarget);
    if (paginationModel.page === 0) void load(0, paginationModel.pageSize, urlTarget);
    else setPaginationModel((m) => ({ ...m, page: 0 }));
  }, [urlTarget]);

  const onExport = async () => {
    setExporting(true);
    try {
      const res = await exportAudit(filters());
      const data = (res.data.data ?? []) as AuditRow[];
      const header = ["time", "actor", "role", "method", "route", "target", "reason", "outcome", "before", "after"];
      const lines = [
        header.join(","),
        ...data.map((row) =>
          [
            auditTime(row.at),
            row.actorName,
            row.role,
            row.method,
            row.route,
            row.target,
            row.reason,
            row.outcome,
            row.before,
            row.after,
          ]
            .map(csvCell)
            .join(","),
        ),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "admin-audit.csv";
      link.click();
      URL.revokeObjectURL(url);
      if (res.data.truncated) toast.success("Exported the latest 5000 matching rows");
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setExporting(false);
    }
  };

  // BF34b #6: the chips filter on the server (every page, export too).
  const pickModule = (name: AuditModule | "All") => {
    setModule(name);
    if (paginationModel.page === 0) void load(0, paginationModel.pageSize, target, name);
    else setPaginationModel((m) => ({ ...m, page: 0 }));
  };

  const columns: GridColDef<AuditRow>[] = [
    {
      field: "at",
      headerName: "When (Riyadh)",
      width: 230,
      valueFormatter: (value) => auditTime(value as string),
    },
    { field: "actorName", headerName: "Who", width: 160 },
    { field: "role", headerName: "Role", width: 110 },
    {
      field: "module",
      headerName: "Module",
      width: 130,
      valueGetter: (_value, row) => auditModule(row),
    },
    {
      field: "target",
      headerName: "Setting",
      flex: 1,
      minWidth: 220,
      valueGetter: (_value, row) => oldNew(row).setting,
    },
    {
      field: "oldNew",
      headerName: "Old → new",
      flex: 1,
      minWidth: 240,
      sortable: false,
      valueGetter: (_value, row) => oldNew(row).text || "—",
    },
    { field: "reason", headerName: "Reason", flex: 1, minWidth: 160 },
    {
      field: "outcome",
      headerName: "Result",
      width: 100,
      renderCell: (params) => (
        <Chip
          size="small"
          label={params.row.outcome === "ok" ? "OK" : "Failed"}
          color={params.row.outcome === "ok" ? "success" : "error"}
          variant="outlined"
        />
      ),
    },
    {
      field: "actions",
      headerName: "",
      width: 90,
      sortable: false,
      renderCell: (params) => (
        <Button size="small" onClick={() => setDetail(params.row)}>
          View
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {(["All", ...AUDIT_MODULES] as const).map((name) => (
          <Chip key={name} label={name} clickable onClick={() => pickModule(name)}
            color={module === name ? "primary" : "default"}
            variant={module === name ? "filled" : "outlined"} />
        ))}
      </div>
      <p className="text-sm text-slate-500">
        Module chips and the filters below run on the server over all rows, not just this page.
        {" "}Showing {rows.length.toLocaleString("en-US")} of {total.toLocaleString("en-US")} matching rows.
      </p>
      <div className="flex flex-wrap gap-3">
        <TextField
          label="Who"
          value={actor}
          onChange={(event) => setActor(event.target.value)}
          placeholder="Name or staff id"
          sx={{ minWidth: 200 }}
        />
        <TextField
          label="Setting or ID"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          placeholder="config:lobby or config:*"
          sx={{ minWidth: 220 }}
        />
        <TextField
          select
          label="Result"
          value={outcome}
          onChange={(event) => setOutcome(event.target.value as AuditFilters["outcome"])}
          sx={{ minWidth: 140 }}
        >
          <MenuItem value="">All</MenuItem>
          <MenuItem value="ok">OK</MenuItem>
          <MenuItem value="error">Failed</MenuItem>
        </TextField>
        <TextField
          type="date"
          label="From (Riyadh)"
          value={fromDay}
          onChange={(event) => setFromDay(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="date"
          label="To (Riyadh)"
          value={toDay}
          onChange={(event) => setToDay(event.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Button
          variant="outlined"
          onClick={() => {
            setPaginationModel((current) => ({ ...current, page: 0 }));
            void load(0, paginationModel.pageSize);
          }}
        >
          Filter
        </Button>
        <Button variant="contained" disabled={exporting} onClick={() => void onExport()}>
          Export
        </Button>
      </div>
      <Paper className="w-full" sx={{ height: 600 }}>
        <DataGrid
          rows={rows}
          columns={columns}
          loading={loading}
          rowCount={total}
          paginationMode="server"
          paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel}
          pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick
        />
      </Paper>
      <MyDialog
        open={!!detail}
        onClose={() => setDetail(null)}
        headerText={detail?.target ?? "Audit entry"}
      >
        {detail && (
          <div className="w-[min(760px,92vw)] p-6 flex flex-col gap-4">
            <p className="text-sm text-slate-600">
              {detail.actorName} ({detail.role}) · {auditTime(detail.at)}
              {detail.route ? ` · ${detail.method} ${detail.route}` : ""}
            </p>
            {detail.reason && (
              <p className="text-sm">
                <span className="font-semibold">Reason:</span> {detail.reason}
              </p>
            )}
            {detail.error && (
              <p className="text-sm text-red-600">
                <span className="font-semibold">Error:</span> {detail.error}
              </p>
            )}
            <JsonBlock label="Before" value={detail.before} />
            <JsonBlock label="After" value={detail.after} />
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default AdminAuditLog;
