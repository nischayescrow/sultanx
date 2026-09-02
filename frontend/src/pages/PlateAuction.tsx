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
  seedDemoPlate,
  updateAuction,
} from "../features/plate-auction/services/plate-auction.service";

const PlateAuction = () => {
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 5 });
  const [rows, setRows] = useState<PlateAuctionDoc[]>([]);
  const [addDialog, setAddDialog] = useState(false);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({ status: false, actionType: null, id: null });

  const addForm = useForm<AuctionFormType>({
    resolver: zodResolver(AuctionFormSchema),
    defaultValues: auctionDefaultValues,
  });

  const editForm = useForm<AuctionFormType>({
    resolver: zodResolver(AuctionFormSchema),
  });

  const loadRows = async () => {
    setLoading(true);
    try {
      const res = await fetchAllAuctions(paginationModel.pageSize, paginationModel.page);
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
  }, [paginationModel]);

  useEffect(() => {
    if (!editDialog.status || !editDialog.id || editDialog.actionType !== "edit") return;
    (async () => {
      try {
        const res = await fetchAuctionById(editDialog.id!);
        const doc = res.data.data as PlateAuctionDoc;
        editForm.reset({
          plateAssetId: doc.plateAssetId,
          seasonId: doc.seasonId,
          durationHours: 48,
          reservePrice: doc.reservePrice,
          minBid: doc.minBid,
          bidIncrement: doc.bidIncrement,
        });
      } catch (error: any) {
        toast.error(error.response?.data?.message ?? error.message);
      }
    })();
  }, [editDialog]);

  const runAction = async (id: string, action: "open" | "close" | "cancel") => {
    try {
      if (action === "open") await openAuction(id);
      else if (action === "close") await closeAuction(id);
      else await cancelAuction(id);
      toast.success(`Auction ${action}${action === "open" ? "ed" : action === "close" ? "d" : "led"}`);
      loadRows();
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    }
  };

  const columns: GridColDef[] = [
    { field: "id", headerName: "Id", width: 210 },
    { field: "plateAssetId", headerName: "Plate", width: 80 },
    { field: "seasonId", headerName: "Season", width: 80 },
    {
      field: "status",
      headerName: "Status",
      width: 100,
      renderCell: (p) => CapitalizeIt(String(p.value)),
    },
    {
      field: "currentHighestBid",
      headerName: "High Bid",
      width: 90,
    },
    { field: "bidCount", headerName: "Bids", width: 70 },
    {
      field: "endsAt",
      headerName: "Ends",
      width: 150,
      renderCell: (p) => FormateDate(p.value, "FULL_DATE_STRING"),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 340,
      sortable: false,
      renderCell: (params) => (
        <div className="flex gap-1 items-center h-full flex-wrap">
          <Button size="small" variant="outlined" onClick={() => runAction(String(params.id), "open")}>
            Open
          </Button>
          <Button size="small" variant="outlined" color="warning" onClick={() => runAction(String(params.id), "close")}>
            Close
          </Button>
          <Button size="small" variant="outlined" color="error" onClick={() => runAction(String(params.id), "cancel")}>
            Cancel
          </Button>
          <ActionButtons rowId={String(params.id)} method={setEditDialog} />
        </div>
      ),
    },
  ];

  const renderForm = (form: typeof addForm) => (
    <div className="grid grid-cols-2 gap-4">
      {(["plateAssetId", "seasonId", "durationHours", "reservePrice", "minBid", "bidIncrement"] as const).map(
        (name) => (
          <Controller
            key={name}
            name={name}
            control={form.control}
            render={({ field, fieldState }) => (
              <TextField
                {...field}
                label={name.replace(/([A-Z])/g, " $1")}
                type="number"
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
                onChange={(e) => field.onChange(Number(e.target.value))}
              />
            )}
          />
        ),
      )}
    </div>
  );

  return (
    <div className="p-6 flex flex-col gap-4">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h1 className="text-2xl font-bold">Plate Auctions</h1>
        <div className="flex gap-2 flex-wrap">
          <Button
            variant="outlined"
            disabled={seeding}
            onClick={async () => {
              setSeeding(true);
              try {
                const res = await seedDemoPlate();
                toast.success(res.data.message);
              } catch (error: any) {
                toast.error(error.response?.data?.message ?? error.message);
              } finally {
                setSeeding(false);
              }
            }}
          >
            {seeding ? <CircularProgress size={20} /> : "Seed Demo Plate"}
          </Button>
          <Button startIcon={<LuRefreshCcw />} onClick={loadRows}>
            Refresh
          </Button>
          <Button variant="contained" startIcon={<FiPlus />} onClick={() => setAddDialog(true)}>
            Create Auction
          </Button>
        </div>
      </div>

      <p className="text-sm text-slate-600">
        Demo flow: Seed demo plate (9001) → create auction → Open → users bid via game API → Close (grants lease if reserve met).
      </p>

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

      <MyDialog open={addDialog} onClose={() => setAddDialog(false)} headerText="Create Auction">
        <form
          onSubmit={addForm.handleSubmit(async (data) => {
            setAdding(true);
            try {
              await createAuction(toAuctionPayload(data));
              toast.success("Auction created");
              setAddDialog(false);
              addForm.reset(auctionDefaultValues);
              loadRows();
            } catch (error: any) {
              toast.error(error.response?.data?.message ?? error.message);
            } finally {
              setAdding(false);
            }
          })}
        >
          {renderForm(addForm)}
          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={() => setAddDialog(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={adding}>
              {adding ? <CircularProgress size={22} /> : "Create"}
            </Button>
          </div>
        </form>
      </MyDialog>

      <MyDialog
        open={editDialog.status}
        onClose={() => setEditDialog({ status: false, actionType: null, id: null })}
        headerText={editDialog.actionType === "delete" ? "Delete Auction" : "Edit Auction"}
      >
        {editDialog.actionType === "delete" ? (
          <div>
            <p>Delete this scheduled auction (no bids)?</p>
            <div className="flex justify-end gap-2 mt-4">
              <Button onClick={() => setEditDialog({ status: false, actionType: null, id: null })}>Cancel</Button>
              <Button
                color="error"
                variant="contained"
                onClick={async () => {
                  try {
                    await deleteAuction(editDialog.id!);
                    toast.success("Auction deleted");
                    setEditDialog({ status: false, actionType: null, id: null });
                    loadRows();
                  } catch (error: any) {
                    toast.error(error.response?.data?.message ?? error.message);
                  }
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={editForm.handleSubmit(async (data) => {
              try {
                await updateAuction(editDialog.id!, toAuctionPayload(data));
                toast.success("Auction updated");
                setEditDialog({ status: false, actionType: null, id: null });
                loadRows();
              } catch (error: any) {
                toast.error(error.response?.data?.message ?? error.message);
              }
            })}
          >
            {renderForm(editForm)}
            <div className="flex justify-end gap-2 mt-4">
              <Button onClick={() => setEditDialog({ status: false, actionType: null, id: null })}>Cancel</Button>
              <Button type="submit" variant="contained">
                Save
              </Button>
            </div>
          </form>
        )}
      </MyDialog>
    </div>
  );
};

export default PlateAuction;
