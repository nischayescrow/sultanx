import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import CircularProgress from "@mui/material/CircularProgress";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import BlockLoader from "../components/common/loader/BlockLoader";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import { PaginationOption } from "../components/common/Constants";
import { FormateDate, CapitalizeIt } from "../utils/helperFunctions";
import {
  AuctionFormSchema,
  auctionDefaultValues,
  toAuctionPayload,
  toLocalDateTimeInput,
  type AuctionFormType,
} from "../features/plate-auction/schemas/plate-auction.schema";
import type { PlateAuctionDoc } from "../features/plate-auction/services/plate-auction.service";
import {
  cancelAuction,
  closeAuction,
  createAuction,
  deleteAuction,
  fetchAllAuctions,
  fetchAuctionById,
  openAuction,
  updateAuction,
} from "../features/plate-auction/services/plate-auction.service";

type AuctionAction = "open" | "close" | "cancel";

const actionConfirmText: Record<AuctionAction, string> = {
  open: "Open this auction now? Players can start bidding immediately.",
  close:
    "Close this auction now? If the reserve is met the leading bidder wins the plate lease; otherwise the leading bid is refunded.",
  cancel:
    "Cancel this auction? The leading bid is refunded and the auction cannot be reopened.",
};

const PlateAuction = () => {
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<PlateAuctionDoc[]>([]);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    action: AuctionAction;
  } | null>(null);
  const [addDialog, setAddDialog] = useState(false);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({ status: false, actionType: null, id: null });

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addError },
  } = useForm<AuctionFormType>({
    resolver: zodResolver(AuctionFormSchema),
    defaultValues: auctionDefaultValues,
  });

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    formState: { errors: editError },
  } = useForm<AuctionFormType>({
    resolver: zodResolver(AuctionFormSchema),
  });

  const loadRows = async () => {
    setLoading(true);
    try {
      const res = await fetchAllAuctions(
        paginationModel.pageSize,
        paginationModel.page,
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
  }, [paginationModel]);

  useEffect(() => {
    if (
      !editDialog.status ||
      !editDialog.id ||
      editDialog.actionType !== "edit"
    )
      return;

    (async () => {
      setFetching(true);
      try {
        const res = await fetchAuctionById(editDialog.id!);
        const doc = res.data.data as PlateAuctionDoc;
        editReset({
          plateAssetId: doc.plateAssetId,
          seasonId: doc.seasonId,
          startsAt: toLocalDateTimeInput(doc.startsAt),
          // Keep the auction's real length; the backend resets endsAt from it.
          durationHours: Math.max(
            1,
            Math.round(
              (new Date(doc.endsAt).getTime() -
                new Date(doc.startsAt).getTime()) /
                3_600_000,
            ),
          ),
          reservePrice: doc.reservePrice,
          minBid: doc.minBid,
          bidIncrement: doc.bidIncrement,
        });
      } catch (error: any) {
        toast.error(error.response?.data?.message ?? error.message);
      } finally {
        setFetching(false);
      }
    })();
  }, [editDialog]);

  const openAddDialog = () => {
    addReset();
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset();
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
    }
  };

  const runAction = async (id: string, action: AuctionAction) => {
    setAdding(true);
    try {
      if (action === "open") await openAuction(id);
      else if (action === "close") await closeAuction(id);
      else await cancelAuction(id);
      toast.success(
        `Auction ${action}${action === "open" ? "ed" : action === "close" ? "d" : "led"}`,
      );
      setPendingAction(null);
      loadRows();
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const handleAdd = async (data: AuctionFormType) => {
    setAdding(true);
    try {
      await createAuction(toAuctionPayload(data));
      toast.success("Auction created");
      closeAddDialog();
      await loadRows();
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const handleSave = async (data: AuctionFormType) => {
    if (!editDialog.id) return;
    setAdding(true);
    try {
      await updateAuction(editDialog.id, toAuctionPayload(data));
      toast.success("Auction updated");
      closeEditDialog();
      await loadRows();
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const handleDelete = async () => {
    if (!editDialog.id) return;
    setAdding(true);
    try {
      await deleteAuction(editDialog.id);
      toast.success("Auction deleted");
      closeEditDialog();
      await loadRows();
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const columns: GridColDef[] = [
    { field: "id", headerName: "Id", width: 210 },
    { field: "plateAssetId", headerName: "Plate", width: 80 },
    { field: "seasonId", headerName: "Season", width: 80 },
    {
      field: "status",
      headerName: "Status",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: (p) => {
        const status = String(p.value ?? "").toLowerCase();
        const styles: Record<
          string,
          { wrap: string; dot: string; label: string }
        > = {
          live: {
            wrap: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
            dot: "bg-emerald-500 animate-pulse",
            label: "Live",
          },
          scheduled: {
            wrap: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
            dot: "bg-sky-500",
            label: "Scheduled",
          },
          closed: {
            wrap: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
            dot: "bg-slate-400",
            label: "Closed",
          },
          cancelled: {
            wrap: "bg-red-50 text-red-700 ring-1 ring-red-200",
            dot: "bg-red-500",
            label: "Cancelled",
          },
        };
        const style = styles[status] ?? {
          wrap: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
          dot: "bg-slate-400",
          label: CapitalizeIt(status),
        };

        return (
          <div className="w-full h-full flex items-center justify-center">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.wrap}`}
            >
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${style.dot}`}
              />
              {style.label}
            </span>
          </div>
        );
      },
    },
    { field: "currentHighestBid", headerName: "High Bid", width: 90 },
    { field: "bidCount", headerName: "Bids", width: 70 },
    {
      field: "endsAt",
      headerName: "Ends",
      width: 180,
      renderCell: (p) => FormateDate(p.value, "FULL_DATE_STRING"),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 280,
      minWidth: 200,
      sortable: false,
      filterable: false,
      headerAlign: "center",
      align: "center",
      renderCell: (params) => {
        const status = String(params.row.status ?? "").toLowerCase();
        const canOpen = status === "scheduled";
        const canClose = status === "live";
        const canCancel = status === "scheduled" || status === "live";

        return (
          <div className="flex gap-1 items-center justify-center h-full flex-nowrap">
            {canOpen && (
              <Button
                size="small"
                variant="outlined"
                sx={{ textTransform: "none", minWidth: 0, px: 1 }}
                onClick={() =>
                  setPendingAction({ id: String(params.id), action: "open" })
                }
              >
                Open
              </Button>
            )}
            {canClose && (
              <Button
                size="small"
                variant="outlined"
                color="warning"
                sx={{ textTransform: "none", minWidth: 0, px: 1 }}
                onClick={() =>
                  setPendingAction({ id: String(params.id), action: "close" })
                }
              >
                Close
              </Button>
            )}
            {canCancel && (
              <Button
                size="small"
                variant="outlined"
                color="error"
                sx={{ textTransform: "none", minWidth: 0, px: 1 }}
                onClick={() =>
                  setPendingAction({ id: String(params.id), action: "cancel" })
                }
              >
                Cancel
              </Button>
            )}
            <ActionButtons
              rowId={String(params.id)}
              method={setEditDialog}
              fullSize={false}
            />
          </div>
        );
      },
    },
  ];

  const fieldLabels: Record<string, string> = {
    plateAssetId: "Plate Asset Id",
    seasonId: "Season Id",
    durationHours: "Duration Hours",
    reservePrice: "Reserve Price",
    minBid: "Min Bid",
    bidIncrement: "Bid Increment",
  };

  const renderFormFields = (
    control: typeof addControl,
    errors: typeof addError,
    disabled = false,
  ) => (
    <div className="grid grid-cols-2 gap-x-5">
      {(
        [
          "plateAssetId",
          "seasonId",
          "durationHours",
          "reservePrice",
          "minBid",
          "bidIncrement",
        ] as const
      ).map((name) => (
        <div key={name} className="flex flex-col">
          <Controller
            name={name}
            control={control}
            render={({ field: { onChange, value, name: fieldName } }) => (
              <TextField
                type="number"
                fullWidth
                label={fieldLabels[name]}
                variant="outlined"
                name={fieldName}
                value={value ?? ""}
                onChange={(e) =>
                  onChange(
                    e.target.value === "" ? undefined : Number(e.target.value),
                  )
                }
                disabled={disabled}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors[name]?.message ?? ""}
          </p>
        </div>
      ))}
      <div className="flex flex-col col-span-2">
        <Controller
          name="startsAt"
          control={control}
          render={({ field: { onChange, value, name: fieldName } }) => (
            <TextField
              type="datetime-local"
              fullWidth
              label="Starts At"
              variant="outlined"
              name={fieldName}
              value={value ?? ""}
              onChange={(e) => onChange(e.target.value || undefined)}
              disabled={disabled}
              helperText="Leave empty to start now"
              slotProps={{ inputLabel: { shrink: true } }}
            />
          )}
        />
        <p className="min-h-5 text-sm text-red-600">
          {errors.startsAt?.message ?? ""}
        </p>
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Plate Auctions</p>
          <p>Manage plate auctions</p>
        </div>
        <div className="flex items-center gap-3">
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
        <div className="flex items-center justify-end gap-3 m-4 ms-0">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1 shrink-0"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Create Auction</span>
          </button>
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

      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Create Auction"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addSubmit(handleAdd)}
        >
          {renderFormFields(addControl, addError, adding)}
          <div className="flex gap-7 pt-2">
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="error"
              onClick={closeAddDialog}
              disabled={adding}
            >
              Cancel
            </Button>
            <Button
              fullWidth
              type="submit"
              variant="contained"
              disabled={adding}
            >
              {adding ? (
                <CircularProgress size={22} color="inherit" />
              ) : (
                "Create"
              )}
            </Button>
          </div>
        </form>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Auction"
      >
        {fetching ? (
          <div className="w-lg p-10 flex justify-center">
            <CircularProgress />
          </div>
        ) : (
          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editSubmit(handleSave)}
          >
            {renderFormFields(editControl, editError, adding)}
            <div className="flex gap-7 pt-2">
              <Button
                fullWidth
                type="button"
                variant="contained"
                color="error"
                onClick={closeEditDialog}
                disabled={adding}
              >
                Cancel
              </Button>
              <Button
                fullWidth
                type="submit"
                variant="contained"
                disabled={adding}
              >
                {adding ? (
                  <CircularProgress size={22} color="inherit" />
                ) : (
                  "Save"
                )}
              </Button>
            </div>
          </form>
        )}
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Auction"
      >
        <div className="w-md p-7 bg-white rounded-sm shadow-md">
          <p className="mb-6">
            Delete this auction? Only scheduled, closed, or cancelled auctions
            with no bids can be deleted.
          </p>
          <div className="flex gap-7">
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="error"
              onClick={closeEditDialog}
              disabled={adding}
            >
              Cancel
            </Button>
            <Button
              fullWidth
              type="button"
              variant="contained"
              disabled={adding}
              onClick={handleDelete}
            >
              {adding ? (
                <CircularProgress size={22} color="inherit" />
              ) : (
                "Delete"
              )}
            </Button>
          </div>
        </div>
      </MyDialog>

      <MyDialog
        onClose={() => !adding && setPendingAction(null)}
        open={pendingAction !== null}
        headerText={
          pendingAction
            ? `${CapitalizeIt(pendingAction.action)} Auction`
            : ""
        }
      >
        <div className="w-md p-7 bg-white rounded-sm shadow-md">
          <p className="mb-6">
            {pendingAction ? actionConfirmText[pendingAction.action] : ""}
          </p>
          <div className="flex gap-7">
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="error"
              onClick={() => setPendingAction(null)}
              disabled={adding}
            >
              Back
            </Button>
            <Button
              fullWidth
              type="button"
              variant="contained"
              disabled={adding}
              onClick={() =>
                pendingAction &&
                runAction(pendingAction.id, pendingAction.action)
              }
            >
              {adding ? (
                <CircularProgress size={22} color="inherit" />
              ) : (
                "Confirm"
              )}
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default PlateAuction;
