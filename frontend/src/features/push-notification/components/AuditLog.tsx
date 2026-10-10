import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import { PaginationOption } from "../../../components/common/Constants";
import MyDialog from "../../../components/ui/MyDialog";
import { exportAudit, searchAudit } from "../services/push-notification.service";
import { apiError, formatPushDate } from "../push-notification.type";

const ACTIONS = [
  "template.create",
  "template.version",
  "template.submit",
  "template.archive",
  "campaign.draft",
  "campaign.submit",
  "campaign.approve",
  "campaign.return",
  "campaign.test",
  "testphone.add",
  "testphone.remove",
  "killswitch",
  "guardrails.update",
];

type AuditRow = {
  id: string;
  actorName: string;
  action: string;
  objectType: string;
  objectId: string;
  before: unknown;
  after: unknown;
  createdAt: string | null;
};

const formatWhen = (value?: string | null) => formatPushDate(value);

const csvCell = (value: unknown) => {
  const text =
    value === null || value === undefined
      ? ""
      : typeof value === "string"
        ? value
        : JSON.stringify(value);
  return `"${text.replace(/"/g, '""')}"`;
};

const AuditLog = () => {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 10 });
  const [detail, setDetail] = useState<AuditRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = async (
    nextActor = actor,
    nextAction = action,
    page = paginationModel.page,
    pageSize = paginationModel.pageSize,
  ) => {
    setLoading(true);
    try {
      const res = await searchAudit(nextActor, nextAction, pageSize, page);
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

  const onExport = async () => {
    setExporting(true);
    try {
      const res = await exportAudit(actor, action);
      const data = (res.data.data ?? []) as AuditRow[];
      const header = ["time", "actor", "action", "object", "before", "after"];
      const lines = [
        header.join(","),
        ...data.map((row) =>
          [
            formatWhen(row.createdAt),
            row.actorName,
            row.action,
            `${row.objectType} ${row.objectId}`,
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
      link.download = "notification-audit.csv";
      link.click();
      URL.revokeObjectURL(url);
      if (res.data.truncated) {
        toast.success("Exported the latest 5000 matching rows");
      }
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setExporting(false);
    }
  };

  const columns: GridColDef<AuditRow>[] = [
    {
      field: "createdAt",
      headerName: "Time",
      width: 230,
      valueFormatter: (value) => formatWhen(value as string | null),
    },
    { field: "actorName", headerName: "Actor", width: 160 },
    { field: "action", headerName: "Action", width: 170 },
    {
      field: "objectType",
      headerName: "Object",
      flex: 1,
      minWidth: 180,
      valueGetter: (_value, row) => `${row.objectType} ${row.objectId}`,
    },
    {
      field: "actions",
      headerName: "",
      width: 110,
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
      <div className="flex flex-wrap gap-3">
        <TextField
          label="Actor"
          value={actor}
          onChange={(event) => setActor(event.target.value)}
          placeholder="Name or admin id"
          sx={{ minWidth: 220 }}
        />
        <TextField
          select
          label="Action"
          value={action}
          onChange={(event) => setAction(event.target.value)}
          sx={{ minWidth: 220 }}
        >
          <MenuItem value="">All actions</MenuItem>
          {ACTIONS.map((item) => (
            <MenuItem key={item} value={item}>
              {item}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="outlined"
          onClick={() => {
            setPaginationModel((current) => ({ ...current, page: 0 }));
            void load(actor, action, 0, paginationModel.pageSize);
          }}
        >
          Filter
        </Button>
        <Button variant="contained" disabled={exporting} onClick={() => void onExport()}>
          Export
        </Button>
      </div>
      <Paper className="w-full" sx={{ height: 560 }}>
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
        headerText={detail?.action ?? "Audit"}
      >
        {detail && (
          <div className="w-[min(760px,92vw)] p-6 flex flex-col gap-4">
            <p className="text-sm text-slate-600">
              {detail.actorName} · {formatWhen(detail.createdAt)} · {detail.objectType}{" "}
              {detail.objectId}
            </p>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Before
              </p>
              <pre className="mt-1 text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto">
                {JSON.stringify(detail.before, null, 2)}
              </pre>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                After
              </p>
              <pre className="mt-1 text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-x-auto">
                {JSON.stringify(detail.after, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default AuditLog;
