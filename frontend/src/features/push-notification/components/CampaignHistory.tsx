import { useEffect, useRef, useState } from "react";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import { HiDotsVertical } from "react-icons/hi";
import { IoSearch } from "react-icons/io5";
import { PaginationOption } from "../../../components/common/Constants";
import MyDialog from "../../../components/ui/MyDialog";
import {
  cancelCampaign,
  copyCampaign,
  deleteCampaign,
  fetchCampaign,
  searchCampaigns,
} from "../services/push-notification.service";
import {
  apiError,
  formatPushDate,
  statusLabel,
  type PushCampaign,
} from "../push-notification.type";

type Props = {
  refreshKey: number;
  onEditDraft: (campaign: PushCampaign) => void;
};

const formatWhen = (value?: string | null) => formatPushDate(value);

const statusTone = (status: number) => {
  if (status === 1) return "bg-amber-100 text-amber-800";
  if (status === 2) return "bg-blue-100 text-blue-800";
  if (status === 3) return "bg-emerald-100 text-emerald-800";
  if (status === 4) return "bg-red-100 text-red-800";
  if (status === 5) return "bg-slate-200 text-slate-600";
  if (status === 6) return "bg-amber-100 text-amber-800";
  return "bg-slate-100 text-slate-700";
};

const canCancel = (status: number) =>
  status === 0 || status === 1 || status === 2 || status === 6;

const HistoryActions = ({
  row,
  onView,
  onEdit,
  onCopy,
  onCancel,
  onDelete,
}: {
  row: PushCampaign;
  onView: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) => {
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const open = Boolean(anchor);
  const close = () => setAnchor(null);
  const run = (action: () => void) => {
    close();
    action();
  };

  return (
    <div className="w-full h-full flex justify-center items-center">
      <button
        type="button"
        aria-label="Notification actions"
        aria-haspopup="true"
        aria-expanded={open ? "true" : undefined}
        onClick={(event) => {
          event.preventDefault();
          setAnchor(event.currentTarget);
        }}
        className="w-full h-full flex justify-center items-center cursor-pointer text-xl p-2"
      >
        <HiDotsVertical />
      </button>
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={close}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
      >
        <MenuItem onClick={() => run(onView)}>View</MenuItem>
        {row.status === 0 && <MenuItem onClick={() => run(onEdit)}>Edit</MenuItem>}
        <MenuItem onClick={() => run(onCopy)}>Copy</MenuItem>
        {canCancel(row.status) && (
          <MenuItem onClick={() => run(onCancel)} sx={{ color: "error.main" }}>
            Cancel
          </MenuItem>
        )}
        <MenuItem onClick={() => run(onDelete)} sx={{ color: "error.main" }}>
          Delete
        </MenuItem>
      </Menu>
    </div>
  );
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
  const [pendingDelete, setPendingDelete] = useState<PushCampaign | null>(null);
  const [deleting, setDeleting] = useState(false);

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
      setDetail(null);
      onEditDraft(res.data.data);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onCancel = async (id: string) => {
    try {
      const res = await cancelCampaign(id);
      toast.success(res.data.message);
      if (detail?.id === id) setDetail(null);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await deleteCampaign(pendingDelete.id);
      toast.success(res.data.message);
      if (detail?.id === pendingDelete.id) setDetail(null);
      setPendingDelete(null);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setDeleting(false);
    }
  };

  const columns: GridColDef[] = [
    {
      field: "createdAt",
      headerName: "When",
      width: 230,
      valueFormatter: (value) => formatPushDate(value as string | null, ""),
    },
    { field: "createdByName", headerName: "Admin", width: 140 },
    { field: "audienceLabel", headerName: "Audience", flex: 1, minWidth: 140 },
    { field: "titleEn", headerName: "Title", flex: 1, minWidth: 160 },
    {
      field: "status",
      headerName: "Status",
      width: 130,
      renderCell: (params) => (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${statusTone(params.row.status)}`}
        >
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
      width: 70,
      headerAlign: "center",
      align: "center",
      sortable: false,
      filterable: false,
      renderCell: (params) => (
        <HistoryActions
          row={params.row}
          onView={() => void openDetail(params.row.id)}
          onEdit={() => onEditDraft(params.row)}
          onCopy={() => void onCopy(params.row.id)}
          onCancel={() => void onCancel(params.row.id)}
          onDelete={() => setPendingDelete(params.row)}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="relative w-full min-w-[280px] max-w-[480px]">
          <input
            type="text"
            value={searchText}
            placeholder="Search title or audience"
            className="border border-slate-200 rounded-sm h-10 px-10 w-full bg-white text-sm placeholder:font-semibold placeholder:text-sm"
            onChange={(event) => {
              const value = event.target.value;
              setSearchText(value);
              setPaginationModel((current) => ({ ...current, page: 0 }));
              void load(value, status);
            }}
          />
          <span className="h-10 px-2.5 absolute left-0 top-0 flex items-center">
            <IoSearch className="text-lg" />
          </span>
        </div>
        <select
          value={status}
          aria-label="Status"
          className="border border-slate-200 rounded-sm h-10 px-3 min-w-[160px] bg-white text-sm font-semibold"
          onChange={(event) => {
            const value = event.target.value;
            setStatus(value);
            setPaginationModel((current) => ({ ...current, page: 0 }));
            void load(searchText, value);
          }}
        >
          <option value="">All statuses</option>
          <option value="0">Draft</option>
          <option value="1">Scheduled</option>
          <option value="2">Sending</option>
          <option value="3">Sent</option>
          <option value="4">Failed</option>
          <option value="5">Cancelled</option>
          <option value="6">In review</option>
        </select>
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
          <div className="w-[min(760px,92vw)]">
            <div className="px-6 pt-5 pb-4 border-b border-slate-200 flex flex-wrap items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${statusTone(detail.status)}`}
              >
                {statusLabel(detail.status)}
              </span>
              {detail.isTest && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                  Test
                </span>
              )}
              {detail.paused && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
                  Paused
                </span>
              )}
              <span className="text-sm text-slate-500 sm:ml-auto">
                {detail.createdByName} · {formatWhen(detail.createdAt)}
              </span>
            </div>

            <div className="p-6 flex flex-col gap-5">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-md border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Targeted
                  </p>
                  <p className="text-2xl font-bold mt-1">{detail.targetedCount}</p>
                </div>
                <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                    Delivered
                  </p>
                  <p className="text-2xl font-bold mt-1 text-emerald-800">
                    {detail.successCount}
                  </p>
                </div>
                <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-red-700">
                    Failed
                  </p>
                  <p className="text-2xl font-bold mt-1 text-red-800">
                    {detail.failureCount}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-md border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Audience
                  </p>
                  <p className="mt-1 font-semibold">{detail.audienceLabel}</p>
                  {detail.ntId && (
                    <p className="mt-1 text-sm text-slate-600">
                      {detail.ntId} variant {detail.templateVariant || "A"}
                      {detail.scheduleMode === 1 ? " · Recurring" : " · One time"}
                      {detail.localTime ? " · Local time" : ""}
                      {detail.holdoutPercent != null
                        ? ` · Holdout ${detail.holdoutPercent}%`
                        : ""}
                    </p>
                  )}
                </div>
                {detail.imageUrl && (
                  <div className="rounded-md border border-slate-200 px-4 py-3 sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Image
                    </p>
                    <img
                      src={detail.imageUrl}
                      alt=""
                      className="mt-2 max-h-40 rounded-md object-contain"
                    />
                    <p className="mt-2 text-sm break-all">{detail.imageUrl}</p>
                  </div>
                )}
                <div className="rounded-md border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Deep link
                  </p>
                  <p className="mt-1 font-semibold break-all">
                    {detail.deepLink || "None"}
                  </p>
                </div>
                {detail.scheduledAt && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                      Scheduled for
                    </p>
                    <p className="mt-1 font-semibold text-amber-900">
                      {formatWhen(detail.scheduledAt)}
                    </p>
                  </div>
                )}
                {detail.sentAt && (
                  <div className="rounded-md border border-slate-200 px-4 py-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Sent at
                    </p>
                    <p className="mt-1 font-semibold">{formatWhen(detail.sentAt)}</p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-md border border-slate-200 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    English
                  </p>
                  <p className="mt-2 font-semibold">{detail.titleEn}</p>
                  <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap">
                    {detail.bodyEn}
                  </p>
                  {detail.ctaEn && (
                    <p className="mt-2 text-sm font-semibold text-primary">{detail.ctaEn}</p>
                  )}
                </div>
                <div className="rounded-md border border-slate-200 p-4" dir="rtl">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Arabic
                  </p>
                  <p className="mt-2 font-semibold font-noto-naskh">{detail.titleAr}</p>
                  <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap font-noto-naskh">
                    {detail.bodyAr}
                  </p>
                  {detail.ctaAr && (
                    <p className="mt-2 text-sm font-semibold text-primary">{detail.ctaAr}</p>
                  )}
                </div>
              </div>

              {!!detail.data?.length && (
                <div className="rounded-md border border-slate-200 overflow-hidden">
                  <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 bg-slate-50 border-b border-slate-200">
                    Extra data
                  </p>
                  {detail.data.map((pair) => (
                    <div
                      key={pair.key}
                      className="px-4 py-2 flex gap-4 text-sm border-b border-slate-100 last:border-b-0"
                    >
                      <span className="font-semibold min-w-28">{pair.key}</span>
                      <span className="text-slate-700 break-all">{pair.value}</span>
                    </div>
                  ))}
                </div>
              )}

              {detail.errorMessage && (
                <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {detail.errorMessage}
                </div>
              )}
              {detail.usedFallbackZone && (
                <p className="text-sm text-slate-600">
                  Quiet hours used the fallback timezone. Players do not have a timezone stored.
                </p>
              )}

              {!!detail.failures?.length && (
                <div className="rounded-md border border-slate-200 overflow-hidden">
                  <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 bg-slate-50 border-b border-slate-200">
                    Delivery failures
                  </p>
                  <div className="max-h-40 overflow-y-auto">
                    {detail.failures.map((failure) => (
                      <div
                        key={`${failure.userId}-${failure.reason}`}
                        className="px-4 py-2 text-sm border-b border-slate-100 last:border-b-0"
                      >
                        <span className="font-semibold">{failure.playerId}</span>
                        <span className="text-slate-600"> · {failure.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-4 flex gap-4">
              <Button fullWidth variant="outlined" onClick={() => setDetail(null)}>
                Close
              </Button>
              <Button
                fullWidth
                variant="contained"
                onClick={() => void onCopy(detail.id)}
              >
                Copy to draft
              </Button>
            </div>
          </div>
        )}
      </MyDialog>

      <MyDialog
        open={!!pendingDelete}
        onClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
        headerText="Delete notification"
      >
        {pendingDelete && (
          <div className="w-lg p-7">
            <p className="mb-4 text-lg font-semibold">Are you sure?</p>
            <p className="mb-2 text-sm">
              This permanently removes{" "}
              <span className="font-semibold">{pendingDelete.titleEn}</span> from
              history.
            </p>
            {pendingDelete.status === 1 && (
              <p className="mb-2 text-sm font-semibold text-amber-800">
                It is scheduled for {formatWhen(pendingDelete.scheduledAt)} and
                will not be sent.
              </p>
            )}
            {pendingDelete.status === 2 && (
              <p className="mb-2 text-sm font-semibold text-red-700">
                This notification is still sending. Cancel it first, then delete
                the record.
              </p>
            )}
            <p className="mb-7 text-sm font-semibold text-red-700">
              This cannot be undone.
            </p>
            <div className="flex gap-7">
              <Button
                fullWidth
                variant="contained"
                color="error"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                fullWidth
                variant="contained"
                onClick={() => void onDelete()}
                disabled={deleting || pendingDelete.status === 2}
              >
                {deleting ? (
                  <CircularProgress size={18} color="inherit" />
                ) : (
                  "Delete"
                )}
              </Button>
            </div>
          </div>
        )}
      </MyDialog>
    </div>
  );
};

export default CampaignHistory;
