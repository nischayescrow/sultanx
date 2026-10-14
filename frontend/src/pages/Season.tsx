import { FiPlus } from "react-icons/fi";
import { IoSearch } from "react-icons/io5";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Switch from "@mui/material/Switch";
import CircularProgress from "@mui/material/CircularProgress";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import dayjs from "dayjs";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import BlockLoader from "../components/common/loader/BlockLoader";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import { PaginationOption } from "../components/common/Constants";
import { FormateDate } from "../utils/helperFunctions";
import {
  SeasonFormSchema,
  seasonDefaultValues,
  toSeasonPayload,
  type SeasonFormType,
} from "../features/season/schemas/season.schema";
import type {
  SeasonDoc,
  SeasonFullDoc,
} from "../features/season/services/season.service";
import {
  activateSeason,
  createSeason,
  deactivateSeason,
  deleteSeason,
  fetchSeasonById,
  fetchAllSeasons,
  searchSeasons,
  updateSeason,
} from "../features/season/services/season.service";

type SeasonAction = "activate" | "deactivate";

const seasonConfirmText: Record<SeasonAction, string> = {
  activate:
    "Activate this season? The currently active season will be deactivated for all players.",
  deactivate:
    "Deactivate this season? Players will have no active season until another one is activated.",
};

const SeasonPage = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<SeasonDoc[]>([]);
  const [pendingAction, setPendingAction] = useState<{
    id: string;
    action: SeasonAction;
  } | null>(null);
  const [addDialog, setAddDialog] = useState(false);
  const [fetchedDoc, setFetchedDoc] = useState<SeasonFullDoc | null>(null);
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
  } = useForm<SeasonFormType>({
    resolver: zodResolver(SeasonFormSchema),
    defaultValues: seasonDefaultValues,
  });

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    formState: { errors: editError },
  } = useForm<SeasonFormType>({
    resolver: zodResolver(SeasonFormSchema),
    defaultValues: seasonDefaultValues,
  });

  const loadRows = async (text = "") => {
    setLoading(true);
    try {
      const res = text
        ? await searchSeasons(
            text,
            paginationModel.pageSize,
            paginationModel.page,
          )
        : await fetchAllSeasons(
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
    loadRows(searchText);
  }, [paginationModel]);

  useEffect(() => {
    if (!editDialog.status || !editDialog.id) return;
    if (editDialog.actionType === "delete") return;

    (async () => {
      setFetching(true);
      try {
        const res = await fetchSeasonById(editDialog.id!);
        const doc = res.data.data as SeasonFullDoc;
        setFetchedDoc(doc);
        editReset({
          seasonId: doc.seasonId,
          nameEn: doc.name.en,
          nameAr: doc.name.ar ?? "",
          startDate: dayjs(doc.startDate).format("YYYY-MM-DD"),
          endDate: dayjs(doc.endDate).format("YYYY-MM-DD"),
          totalWeeks: doc.totalWeeks,
          isActive: doc.isActive,
        });
      } catch (error: any) {
        toast.error(error.response?.data?.message ?? error.message);
      } finally {
        setFetching(false);
      }
    })();
  }, [editDialog]);

  const openAddDialog = () => {
    addReset(seasonDefaultValues);
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset(seasonDefaultValues);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
      setFetchedDoc(null);
    }
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await loadRows(searchText);
  };

  const handleSearch = (text: string) => {
    setSearchText(text);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(() => {
      setPaginationModel((p) => ({ ...p, page: 0 }));
      loadRows(text);
    }, 500);
  };

  const handleAdd = async (data: SeasonFormType) => {
    setAdding(true);
    try {
      await createSeason(toSeasonPayload(data));
      toast.success("Season created");
      closeAddDialog();
      await loadRows(searchText);
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const handleSave = async (data: SeasonFormType) => {
    if (!editDialog.id) return;
    setAdding(true);
    try {
      await updateSeason(editDialog.id, toSeasonPayload(data));
      toast.success("Season updated");
      closeEditDialog();
      await loadRows(searchText);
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
      await deleteSeason(editDialog.id);
      toast.success("Season deleted");
      closeEditDialog();
      await loadRows(searchText);
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const handleSeasonAction = async (id: string, action: SeasonAction) => {
    setAdding(true);
    try {
      if (action === "activate") await activateSeason(id);
      else await deactivateSeason(id);
      toast.success(`Season ${action}d`);
      setPendingAction(null);
      loadRows(searchText);
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const columns: GridColDef[] = [
    { field: "id", headerName: "Id", width: 210 },
    { field: "seasonId", headerName: "Season #", width: 90 },
    { field: "name", headerName: "Name", width: 180 },
    {
      field: "isActive",
      headerName: "Active",
      width: 90,
      renderCell: ({ value }) => (
        <span
          className={value ? "text-green-600 font-semibold" : "text-red-600"}
        >
          {value ? "Yes" : "No"}
        </span>
      ),
    },
    {
      field: "startDate",
      headerName: "Start",
      width: 110,
      renderCell: (p) => FormateDate(p.value, "DD-MM-YYYY"),
    },
    {
      field: "endDate",
      headerName: "End",
      width: 110,
      renderCell: (p) => FormateDate(p.value, "DD-MM-YYYY"),
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 220,
      sortable: false,
      renderCell: (params) => (
        <div className="flex gap-1 items-center h-full">
          <Button
            size="small"
            variant="outlined"
            onClick={() =>
              setPendingAction({ id: String(params.id), action: "activate" })
            }
          >
            Open
          </Button>
          <Button
            size="small"
            variant="outlined"
            color="warning"
            onClick={() =>
              setPendingAction({ id: String(params.id), action: "deactivate" })
            }
          >
            Close
          </Button>
          <ActionButtons rowId={String(params.id)} method={setEditDialog} />
        </div>
      ),
    },
  ];

  const renderFormFields = (
    control: typeof addControl,
    errors: typeof addError,
    disabled = false,
  ) => (
    <LocalizationProvider dateAdapter={AdapterDayjs}>
      <div className="grid grid-cols-2 gap-x-5">
        <div className="flex flex-col">
          <Controller
            name="seasonId"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <TextField
                type="number"
                fullWidth
                label="Season ID"
                variant="outlined"
                name={name}
                value={value ?? ""}
                onChange={(e) => onChange(Number(e.target.value))}
                disabled={disabled}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors.seasonId?.message ?? ""}
          </p>
        </div>

        <div className="flex flex-col">
          <Controller
            name="nameEn"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <TextField
                type="text"
                fullWidth
                label="Name (EN)"
                variant="outlined"
                name={name}
                value={value ?? ""}
                onChange={onChange}
                disabled={disabled}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors.nameEn?.message ?? ""}
          </p>
        </div>

        <div className="flex flex-col">
          <Controller
            name="nameAr"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <TextField
                type="text"
                fullWidth
                label="Name (AR)"
                variant="outlined"
                name={name}
                value={value ?? ""}
                onChange={onChange}
                disabled={disabled}
                helperText="Leave empty to auto-translate from English"
                slotProps={{ htmlInput: { dir: "rtl" } }}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors.nameAr?.message ?? ""}
          </p>
        </div>

        <div className="flex flex-col">
          <Controller
            name="startDate"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <DatePicker
                label="Start Date"
                format="DD/MM/YYYY"
                name={name}
                value={value ? dayjs(value) : null}
                onChange={(newValue) => {
                  if (newValue) onChange(newValue.format("YYYY-MM-DD"));
                }}
                disabled={disabled}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors.startDate?.message ?? ""}
          </p>
        </div>

        <div className="flex flex-col">
          <Controller
            name="endDate"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <DatePicker
                label="End Date"
                format="DD/MM/YYYY"
                name={name}
                value={value ? dayjs(value) : null}
                onChange={(newValue) => {
                  if (newValue) onChange(newValue.format("YYYY-MM-DD"));
                }}
                disabled={disabled}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors.endDate?.message ?? ""}
          </p>
        </div>

        <div className="flex flex-col">
          <Controller
            name="totalWeeks"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <TextField
                type="number"
                fullWidth
                label="Total Weeks"
                variant="outlined"
                name={name}
                value={value ?? ""}
                onChange={(e) => onChange(Number(e.target.value))}
                disabled={disabled}
              />
            )}
          />
          <p className="min-h-5 text-sm text-red-600">
            {errors.totalWeeks?.message ?? ""}
          </p>
        </div>

        <div className="flex flex-col col-span-2">
          <Controller
            name="isActive"
            control={control}
            render={({ field: { onChange, value, name } }) => (
              <div className="h-14 flex items-center gap-3">
                <p>Is Active:</p>
                <Switch
                  checked={Boolean(value)}
                  name={name}
                  onChange={onChange}
                  disabled={disabled}
                />
              </div>
            )}
          />
        </div>
      </div>
    </LocalizationProvider>
  );

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Seasons</p>
          <p>Manage game seasons for plate auctions</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
            onClick={handleRefresh}
          >
            <LuRefreshCcw />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col px-6 pb-6">
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(e) => handleSearch(e.target.value)}
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search seasons..."
            />
            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>

          <button
            type="button"
            className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1 shrink-0"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Add Season</span>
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
        headerText="Add Season"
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
                "Add Season"
              )}
            </Button>
          </div>
        </form>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={
          editDialog.status &&
          (editDialog.actionType === "edit" ||
            editDialog.actionType === "view")
        }
        headerText={
          editDialog.actionType === "view" ? "View Season" : "Edit Season"
        }
      >
        {fetching ? (
          <div className="w-lg p-10 flex justify-center">
            <CircularProgress />
          </div>
        ) : (
          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={
              editDialog.actionType === "view"
                ? (e) => e.preventDefault()
                : editSubmit(handleSave)
            }
          >
            {renderFormFields(
              editControl,
              editError,
              adding || editDialog.actionType === "view",
            )}
            <div className="flex gap-7 pt-2">
              <Button
                fullWidth
                type="button"
                variant="contained"
                color="error"
                onClick={closeEditDialog}
                disabled={adding}
              >
                {editDialog.actionType === "view" ? "Close" : "Cancel"}
              </Button>
              {editDialog.actionType === "edit" && (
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
              )}
            </div>
          </form>
        )}
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Season"
      >
        <div className="w-md p-7 bg-white rounded-sm shadow-md">
          <p className="mb-6">
            Delete season{" "}
            <span className="font-semibold">
              {fetchedDoc?.name.en ?? editDialog.id}
            </span>
            ?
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
          pendingAction?.action === "activate"
            ? "Activate Season"
            : "Deactivate Season"
        }
      >
        <div className="w-md p-7 bg-white rounded-sm shadow-md">
          <p className="mb-6">
            {pendingAction ? seasonConfirmText[pendingAction.action] : ""}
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
                handleSeasonAction(pendingAction.id, pendingAction.action)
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

export default SeasonPage;
