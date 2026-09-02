import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import CircularProgress from "@mui/material/CircularProgress";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import BlockLoader from "../components/common/loader/BlockLoader";
import MyDialog from "../components/ui/MyDialog";
import { PaginationOption } from "../components/common/Constants";
import { FormateDate, CapitalizeIt } from "../utils/helperFunctions";
import type { PlateLeaseDoc } from "../features/plate-lease/services/plate-lease.service";
import {
  creditWallet,
  fetchAllLeases,
  reclaimExpiredLeases,
  revokeLease,
} from "../features/plate-lease/services/plate-lease.service";

const PlateLease = () => {
  const [loading, setLoading] = useState(true);
  const [activeOnly, setActiveOnly] = useState(true);
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 5 });
  const [rows, setRows] = useState<PlateLeaseDoc[]>([]);
  const [reclaiming, setReclaiming] = useState(false);
  const [creditDialog, setCreditDialog] = useState(false);
  const [crediting, setCrediting] = useState(false);
  const [creditForm, setCreditForm] = useState({
    userId: "",
    amount: 10000,
    note: "Demo auction credit",
  });

  const loadRows = async () => {
    setLoading(true);
    try {
      const res = await fetchAllLeases(
        paginationModel.pageSize,
        paginationModel.page,
        activeOnly,
      );
      setTotalRows(res.data.total);
      setRows(res.data.data);
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRows();
  }, [paginationModel, activeOnly]);

  const columns: GridColDef[] = [
    { field: "id", headerName: "Id", width: 210 },
    { field: "plateAssetId", headerName: "Plate", width: 80 },
    { field: "holderPlayerId", headerName: "Player Id", width: 120 },
    { field: "holderName", headerName: "Holder", width: 140 },
    { field: "seasonId", headerName: "Season", width: 80 },
    {
      field: "source",
      headerName: "Source",
      width: 100,
      renderCell: (p) => CapitalizeIt(String(p.value)),
    },
    {
      field: "expiresAt",
      headerName: "Expires",
      width: 160,
      renderCell: (p) => FormateDate(p.value, "FULL_DATE_STRING"),
    },
    {
      field: "isActive",
      headerName: "Active",
      width: 80,
      renderCell: ({ value }) => (
        <span className={value ? "text-green-600 font-semibold" : "text-slate-500"}>
          {value ? "Yes" : "No"}
        </span>
      ),
    },
    {
      field: "isExpired",
      headerName: "Expired",
      width: 80,
      renderCell: ({ value }) => (
        <span className={value ? "text-red-600 font-semibold" : "text-slate-500"}>
          {value ? "Yes" : "No"}
        </span>
      ),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 120,
      sortable: false,
      renderCell: (params) =>
        params.row.isActive ? (
          <Button
            size="small"
            color="error"
            variant="outlined"
            onClick={async () => {
              try {
                await revokeLease(params.row.plateAssetId);
                toast.success("Lease revoked");
                loadRows();
              } catch (error: any) {
                toast.error(error.response?.data?.message ?? error.message);
              }
            }}
          >
            Revoke
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="p-6 flex flex-col gap-4">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h1 className="text-2xl font-bold">Plate Leases</h1>
        <div className="flex gap-2 flex-wrap items-center">
          <FormControlLabel
            control={
              <Switch
                checked={activeOnly}
                onChange={(e) => {
                  setActiveOnly(e.target.checked);
                  setPaginationModel((p) => ({ ...p, page: 0 }));
                }}
              />
            }
            label="Active only"
          />
          <Button
            variant="outlined"
            disabled={reclaiming}
            onClick={async () => {
              setReclaiming(true);
              try {
                const res = await reclaimExpiredLeases();
                toast.success(`Reclaimed ${res.data.data.reclaimed} lease(s)`);
                loadRows();
              } catch (error: any) {
                toast.error(error.response?.data?.message ?? error.message);
              } finally {
                setReclaiming(false);
              }
            }}
          >
            {reclaiming ? <CircularProgress size={20} /> : "Reclaim Expired"}
          </Button>
          <Button variant="outlined" onClick={() => setCreditDialog(true)}>
            Credit RG
          </Button>
          <Button startIcon={<LuRefreshCcw />} onClick={loadRows}>
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <BlockLoader />
      ) : (
        <Paper sx={{ width: "100%" }}>
          <DataGrid
            rows={rows}
            columns={columns}
            getRowId={(r) => r.id}
            rowCount={totalRows}
            paginationMode="server"
            paginationModel={paginationModel}
            onPaginationModelChange={setPaginationModel}
            pageSizeOptions={PaginationOption}
            disableRowSelectionOnClick
            autoHeight
          />
        </Paper>
      )}

      <MyDialog open={creditDialog} onClose={() => setCreditDialog(false)} headerText="Credit RG to User">
        <div className="flex flex-col gap-3">
          <TextField
            label="User Mongo ID"
            value={creditForm.userId}
            onChange={(e) => setCreditForm((f) => ({ ...f, userId: e.target.value }))}
            fullWidth
          />
          <TextField
            label="RG Amount"
            type="number"
            value={creditForm.amount}
            onChange={(e) =>
              setCreditForm((f) => ({ ...f, amount: Number(e.target.value) }))
            }
            fullWidth
          />
          <TextField
            label="Note"
            value={creditForm.note}
            onChange={(e) => setCreditForm((f) => ({ ...f, note: e.target.value }))}
            fullWidth
          />
          <div className="flex justify-end gap-2">
            <Button onClick={() => setCreditDialog(false)}>Cancel</Button>
            <Button
              variant="contained"
              disabled={crediting || !creditForm.userId}
              onClick={async () => {
                setCrediting(true);
                try {
                  const res = await creditWallet({
                    userId: creditForm.userId,
                    currency: "RG",
                    amount: creditForm.amount,
                    note: creditForm.note,
                  });
                  toast.success(
                    `Credited ${res.data.data.amount} RG (balance: ${res.data.data.balanceAfter})`,
                  );
                  setCreditDialog(false);
                } catch (error: any) {
                  toast.error(error.response?.data?.message ?? error.message);
                } finally {
                  setCrediting(false);
                }
              }}
            >
              {crediting ? <CircularProgress size={22} /> : "Credit"}
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default PlateLease;
