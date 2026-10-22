import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import MyDialog from "../components/ui/MyDialog";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import {
  searchAntiCheatFlags,
  type AntiCheatFlagRow,
} from "../features/support/services/support.service";

const LEVEL_COLOR: Record<string, "default" | "info" | "warning" | "error"> = {
  none: "default",
  review: "info",
  hold: "warning",
  void: "error",
};

/**
 * Anti-cheat review queue (Anti_Cheat R11-R14), read-only: release, void and
 * reclaim arrive when the game server adds them.
 */
const AntiCheatQueue = () => {
  const [rows, setRows] = useState<AntiCheatFlagRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("open");
  const [level, setLevel] = useState("");
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 10 });
  const [detail, setDetail] = useState<AntiCheatFlagRow | null>(null);

  const load = async (page = paginationModel.page, pageSize = paginationModel.pageSize) => {
    setLoading(true);
    try {
      const res = await searchAntiCheatFlags({ status, level }, pageSize, page);
      setRows(res.data.data ?? []);
      setTotal(res.data.total ?? 0);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize]);

  const columns: GridColDef<AntiCheatFlagRow>[] = [
    { field: "createdAt", headerName: "When", width: 200, valueFormatter: (v) => formatPushDate(v as string) },
    {
      field: "level", headerName: "Level", width: 110,
      renderCell: (params) => (
        <Chip size="small" label={params.row.level} color={LEVEL_COLOR[params.row.level]} />
      ),
    },
    { field: "status", headerName: "Status", width: 110 },
    { field: "mode", headerName: "Mode", width: 130 },
    {
      field: "playerId", headerName: "Player", flex: 1, minWidth: 180,
      valueGetter: (_v, row) => `${row.playerName ?? ""} ${row.playerId ?? row.userId}`.trim(),
    },
    { field: "reasons", headerName: "Reasons", flex: 1, minWidth: 200, valueGetter: (_v, row) => row.reasons.join(", ") },
    {
      field: "actions", headerName: "", width: 90, sortable: false,
      renderCell: (params) => <Button size="small" onClick={() => setDetail(params.row)}>View</Button>,
    },
  ];

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-xl font-bold">Anti-cheat review</p>
        <p>Matches the server flagged. Reasons are internal: players only see a generic notice.</p>
      </div>
      <Alert severity="info">
        Read-only for now. Releasing or voiding a held match needs the game server's review
        actions, which are not built yet.
      </Alert>
      <div className="flex flex-wrap gap-3">
        <TextField select size="small" label="Status" value={status} sx={{ minWidth: 150 }}
          onChange={(e) => setStatus(e.target.value)}>
          <MenuItem value="">All</MenuItem>
          {["open", "released", "voided", "closed"].map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Level" value={level} sx={{ minWidth: 150 }}
          onChange={(e) => setLevel(e.target.value)}>
          <MenuItem value="">All</MenuItem>
          {["review", "hold", "void", "none"].map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
        </TextField>
        <Button variant="outlined" onClick={() => {
          setPaginationModel((m) => ({ ...m, page: 0 }));
          void load(0, paginationModel.pageSize);
        }}>Filter</Button>
      </div>
      <Paper sx={{ height: 560 }}>
        <DataGrid rows={rows} columns={columns} loading={loading} rowCount={total}
          paginationMode="server" paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel} pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick />
      </Paper>
      <MyDialog open={!!detail} onClose={() => setDetail(null)} headerText="Flag details">
        {detail && (
          <div className="w-[min(760px,92vw)] p-6 flex flex-col gap-2 text-sm">
            <p>Match {detail.matchId} · slot {detail.slot} · physics v{detail.physicsV}</p>
            <pre className="text-xs bg-slate-50 border border-slate-200 rounded-md p-3 overflow-auto max-h-96">
              {JSON.stringify(detail.findings, null, 2)}
            </pre>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default AntiCheatQueue;
