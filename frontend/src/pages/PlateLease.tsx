import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import Switch from "@mui/material/Switch";
import CircularProgress from "@mui/material/CircularProgress";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import BlockLoader from "../components/common/loader/BlockLoader";
import { PaginationOption } from "../components/common/Constants";
import { FormateDate, CapitalizeIt } from "../utils/helperFunctions";
import type { PlateLeaseDoc } from "../features/plate-lease/services/plate-lease.service";
import {
  fetchAllLeases,
  reclaimExpiredLeases,
  revokeLease,
} from "../features/plate-lease/services/plate-lease.service";

const PlateLease = () => {
  const [loading, setLoading] = useState(true);
  const [activeOnly, setActiveOnly] = useState(true);
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<PlateLeaseDoc[]>([]);
  const [reclaiming, setReclaiming] = useState(false);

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
      setTimeout(() => setLoading(false), 300);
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
        <span
          className={value ? "text-green-600 font-semibold" : "text-slate-500"}
        >
          {value ? "Yes" : "No"}
        </span>
      ),
    },
    {
      field: "isExpired",
      headerName: "Expired",
      width: 80,
      renderCell: ({ value }) => (
        <span
          className={value ? "text-red-600 font-semibold" : "text-slate-500"}
        >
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
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Plate Leases</p>
          <p>View holders and revoke leases</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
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
            {reclaiming ? (
              <CircularProgress size={18} color="inherit" />
            ) : (
              <span>Reclaim Expired</span>
            )}
          </button>
          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
            onClick={loadRows}
          >
            <LuRefreshCcw />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col px-6 pb-6">
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="flex items-center gap-3 h-10">
            <p>Active only:</p>
            <Switch
              checked={activeOnly}
              onChange={(e) => {
                setActiveOnly(e.target.checked);
                setPaginationModel((p) => ({ ...p, page: 0 }));
              }}
            />
          </div>
        </div>

        <div className="relative flex flex-1 border border-slate-200 rounded-sm">
          {loading ? (
            <BlockLoader />
          ) : (
            <Paper
              sx={{
                "&.MuiPaper-root": {
                  flex: 1,
                  boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
                  maxWidth: "100%",
                  overflowX: "auto",
                },
              }}
            >
              <DataGrid
                rows={rows}
                rowCount={totalRows}
                columns={columns}
                getRowId={(r) => r.id}
                paginationMode="server"
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                pageSizeOptions={PaginationOption}
                disableRowSelectionOnClick
                sx={{ border: 0 }}
              />
            </Paper>
          )}
        </div>
      </div>
    </div>
  );
};

export default PlateLease;
