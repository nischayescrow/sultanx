import { useEffect, useRef, useState } from "react";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { PaginationOption } from "../../../components/common/Constants";
import MyDialog from "../../../components/ui/MyDialog";
import {
  cancelCampaign,
  copyCampaign,
  fetchCampaign,
  searchCampaigns,
} from "../services/push-notification.service";
import {
  apiError,
  statusLabel,
  type PushCampaign,
} from "../push-notification.type";

type Props = {
  refreshKey: number;
  onEditDraft: (campaign: PushCampaign) => void;
};

const CampaignHistory = ({ refreshKey, onEditDraft }: Props) => {
  const [rows, setRows] = useState<PushCampaign[]>([]);
  const rowsRef = useRef<PushCampaign[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [status, setStatus] = useState("");
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 10,
  });
  const [detail, setDetail] = useState<PushCampaign | null>(null);

  const load = async (text = searchText, statusFilter = status) => {
    setLoading(true);
    try {
      const res = await searchCampaigns(
        text,
        statusFilter,
        paginationModel.pageSize,
        paginationModel.page,
      );
      const data = res.data.data ?? [];
      rowsRef.current = data;
      setRows(data);
      setTotal(res.data.total ?? 0);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize, refreshKey]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const active = rowsRef.current.some(
        (row) => row.status === 1 || row.status === 2,
      );
      if (active) void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [paginationModel.page, paginationModel.pageSize, searchText, status]);

  const openDetail = async (id: string) => {
    try {
      const res = await fetchCampaign(id);
      setDetail(res.data.data);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onCopy = async (id: string) => {
    try {
      const res = await copyCampaign(id);
      toast.success(res.data.message);
      onEditDraft(res.data.data);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onCancel = async (id: string) => {
    try {
      const res = await cancelCampaign(id);
      toast.success(res.data.message);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const columns: GridColDef[] = [
    {
      field: "createdAt",
      headerName: "When",
      width: 170,
      valueGetter: (value) =>
        value ? new Date(value as string).toLocaleString() : "",
    },
    { field: "createdByName", headerName: "Admin", width: 140 },
    { field: "audienceLabel", headerName: "Audience", flex: 1, minWidth: 140 },
    { field: "titleEn", headerName: "Title", flex: 1, minWidth: 160 },
    {
      field: "status",
      headerName: "Status",
      width: 120,
      renderCell: (params) => (
        <span>
          {statusLabel(params.row.status)}
          {params.row.isTest ? " · Test" : ""}
        </span>
      ),
    },
    { field: "targetedCount", headerName: "Targeted", width: 100 },
    { field: "successCount", headerName: "Success", width: 100 },
    { field: "failureCount", headerName: "Failed", width: 90 },
    {
      field: "actions",
      headerName: "Actions",
      width: 280,
      sortable: false,
      renderCell: (params) => (
        <div className="flex gap-1 items-center h-full">
          <Button size="small" onClick={() => void openDetail(params.row.id)}>
            View
          </Button>
          {params.row.status === 0 && (
            <Button size="small" onClick={() => onEditDraft(params.row)}>
              Edit
            </Button>
          )}
          <Button size="small" onClick={() => void onCopy(params.row.id)}>
            Copy
          </Button>
          {[0, 1, 2].includes(params.row.status) && (
            <Button
              size="small"
              color="error"
              onClick={() => void onCancel(params.row.id)}
            >
              Cancel
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        <TextField
          label="Search title or audience"
          value={searchText}
          onChange={(event) => {
            const value = event.target.value;
            setSearchText(value);
            setPaginationModel((current) => ({ ...current, page: 0 }));
            void load(value, status);
          }}
        />
        <TextField
          select
          label="Status"
          value={status}
          sx={{ minWidth: 160 }}
          onChange={(event) => {
            const value = event.target.value;
            setStatus(value);
            setPaginationModel((current) => ({ ...current, page: 0 }));
            void load(searchText, value);
          }}
        >
          <MenuItem value="">All</MenuItem>
          <MenuItem value="0">Draft</MenuItem>
          <MenuItem value="1">Scheduled</MenuItem>
          <MenuItem value="2">Sending</MenuItem>
          <MenuItem value="3">Sent</MenuItem>
          <MenuItem value="4">Failed</MenuItem>
          <MenuItem value="5">Cancelled</MenuItem>
        </TextField>
      </div>

      <Paper sx={{ width: "100%" }}>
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
        headerText={detail?.titleEn ?? "Notification"}
      >
        {detail && (
          <div className="p-4 w-[min(720px,90vw)] flex flex-col gap-3 text-sm">
            <p>
              <span className="font-semibold">Status: </span>
              {statusLabel(detail.status)}
              {detail.isTest ? " · Test" : ""}
            </p>
            <p>
              <span className="font-semibold">Audience: </span>
              {detail.audienceLabel}
            </p>
            <p>
              <span className="font-semibold">English: </span>
              {detail.bodyEn}
            </p>
            <p>
              <span className="font-semibold">Arabic: </span>
              {detail.bodyAr}
            </p>
            <p>
              <span className="font-semibold">Deep link: </span>
              {detail.deepLink || "—"}
            </p>
            <p>
              Targeted {detail.targetedCount}, success {detail.successCount},
              failed {detail.failureCount}
            </p>
            {detail.errorMessage && (
              <p className="text-red-600">{detail.errorMessage}</p>
            )}
            {!!detail.data?.length && (
              <div>
                <p className="font-semibold">Data</p>
                {detail.data.map((pair) => (
                  <p key={pair.key}>
                    {pair.key}: {pair.value}
                  </p>
                ))}
              </div>
            )}
            {!!detail.failures?.length && (
              <div>
                <p className="font-semibold">Failures</p>
                {detail.failures.map((failure) => (
                  <p key={`${failure.userId}-${failure.reason}`}>
                    {failure.playerId}: {failure.reason}
                  </p>
                ))}
              </div>
            )}
            <div>
              <Button onClick={() => void onCopy(detail.id)}>
                Copy to draft
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default CampaignHistory;
