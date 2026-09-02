import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import CircularProgress from "@mui/material/CircularProgress";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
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
import type { SeasonDoc, SeasonFullDoc } from "../features/season/services/season.service";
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

const SeasonPage = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({ page: 0, pageSize: 5 });
  const [rows, setRows] = useState<SeasonDoc[]>([]);
  const [addDialog, setAddDialog] = useState(false);
  const [fetchedDoc, setFetchedDoc] = useState<SeasonFullDoc | null>(null);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({ status: false, actionType: null, id: null });

  const addForm = useForm<SeasonFormType>({
    resolver: zodResolver(SeasonFormSchema),
    defaultValues: seasonDefaultValues,
  });

  const editForm = useForm<SeasonFormType>({
    resolver: zodResolver(SeasonFormSchema),
  });

  const loadRows = async (text = "") => {
    setLoading(true);
    try {
      const res = text
        ? await searchSeasons(text, paginationModel.pageSize, paginationModel.page)
        : await fetchAllSeasons(paginationModel.pageSize, paginationModel.page);
      setTotalRows(res.data.total);
      setRows(res.data.data);
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
    } finally {
      setLoading(false);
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
        editForm.reset({
          seasonId: doc.seasonId,
          nameEn: doc.name.en,
          nameAr: doc.name.ar ?? "",
          startDate: doc.startDate.slice(0, 10),
          endDate: doc.endDate.slice(0, 10),
          timezone: doc.timezone,
          weekDurationDays: doc.weekDurationDays,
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

  const handleSeasonAction = async (
    id: string,
    action: "activate" | "deactivate",
  ) => {
    try {
      if (action === "activate") await activateSeason(id);
      else await deactivateSeason(id);
      toast.success(`Season ${action}d`);
      loadRows(searchText);
    } catch (error: any) {
      toast.error(error.response?.data?.message ?? error.message);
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
        <span className={value ? "text-green-600 font-semibold" : "text-red-600"}>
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
            onClick={() => handleSeasonAction(String(params.id), "activate")}
          >
            Open
          </Button>
          <Button
            size="small"
            variant="outlined"
            color="warning"
            onClick={() => handleSeasonAction(String(params.id), "deactivate")}
          >
            Close
          </Button>
          <ActionButtons rowId={String(params.id)} method={setEditDialog} />
        </div>
      ),
    },
  ];

  const renderFormFields = (form: typeof addForm, readOnly = false) => (
    <div className="grid grid-cols-2 gap-4">
      <Controller
        name="seasonId"
        control={form.control}
        render={({ field, fieldState }) => (
          <TextField
            {...field}
            label="Season ID"
            type="number"
            disabled={readOnly}
            onChange={(e) => field.onChange(Number(e.target.value))}
            error={!!fieldState.error}
            helperText={fieldState.error?.message}
          />
        )}
      />
      <Controller
        name="nameEn"
        control={form.control}
        render={({ field, fieldState }) => (
          <TextField
            {...field}
            label="Name (EN)"
            disabled={readOnly}
            error={!!fieldState.error}
            helperText={fieldState.error?.message}
          />
        )}
      />
      <Controller
        name="startDate"
        control={form.control}
        render={({ field }) => (
          <TextField {...field} label="Start Date" type="date" disabled={readOnly} InputLabelProps={{ shrink: true }} />
        )}
      />
      <Controller
        name="endDate"
        control={form.control}
        render={({ field }) => (
          <TextField {...field} label="End Date" type="date" disabled={readOnly} InputLabelProps={{ shrink: true }} />
        )}
      />
      <Controller
        name="weekDurationDays"
        control={form.control}
        render={({ field }) => (
          <TextField
            {...field}
            label="Week Days"
            type="number"
            disabled={readOnly}
            onChange={(e) => field.onChange(Number(e.target.value))}
          />
        )}
      />
      <Controller
        name="totalWeeks"
        control={form.control}
        render={({ field }) => (
          <TextField
            {...field}
            label="Total Weeks"
            type="number"
            disabled={readOnly}
            onChange={(e) => field.onChange(Number(e.target.value))}
          />
        )}
      />
      <Controller
        name="isActive"
        control={form.control}
        render={({ field }) => (
          <FormControlLabel
            control={<Switch checked={field.value} onChange={field.onChange} disabled={readOnly} />}
            label="Active"
          />
        )}
      />
    </div>
  );

  return (
    <div className="p-6 flex flex-col gap-4">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold">Seasons</h1>
        <div className="flex gap-2">
          <Button startIcon={<LuRefreshCcw />} onClick={() => loadRows(searchText)}>
            Refresh
          </Button>
          <Button variant="contained" startIcon={<FiPlus />} onClick={() => setAddDialog(true)}>
            Add Season
          </Button>
        </div>
      </div>

      <TextField
        placeholder="Search seasons..."
        size="small"
        value={searchText}
        onChange={(e) => {
          setSearchText(e.target.value);
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = window.setTimeout(() => {
            setPaginationModel((p) => ({ ...p, page: 0 }));
            loadRows(e.target.value);
          }, 400);
        }}
        sx={{ maxWidth: 320 }}
      />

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

      <MyDialog open={addDialog} onClose={() => setAddDialog(false)} headerText="Add Season">
        <form
          onSubmit={addForm.handleSubmit(async (data) => {
            setAdding(true);
            try {
              await createSeason(toSeasonPayload(data));
              toast.success("Season created");
              setAddDialog(false);
              addForm.reset(seasonDefaultValues);
              loadRows(searchText);
            } catch (error: any) {
              toast.error(error.response?.data?.message ?? error.message);
            } finally {
              setAdding(false);
            }
          })}
        >
          {renderFormFields(addForm)}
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
        headerText={
          editDialog.actionType === "delete"
            ? "Delete Season"
            : editDialog.actionType === "edit"
              ? "Edit Season"
              : "Season"
        }
      >
        {fetching ? (
          <BlockLoader />
        ) : editDialog.actionType === "delete" ? (
          <div>
            <p>Delete season {fetchedDoc?.name.en ?? editDialog.id}?</p>
            <div className="flex justify-end gap-2 mt-4">
              <Button onClick={() => setEditDialog({ status: false, actionType: null, id: null })}>
                Cancel
              </Button>
              <Button
                color="error"
                variant="contained"
                onClick={async () => {
                  try {
                    await deleteSeason(editDialog.id!);
                    toast.success("Season deleted");
                    setEditDialog({ status: false, actionType: null, id: null });
                    loadRows(searchText);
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
                await updateSeason(editDialog.id!, toSeasonPayload(data));
                toast.success("Season updated");
                setEditDialog({ status: false, actionType: null, id: null });
                loadRows(searchText);
              } catch (error: any) {
                toast.error(error.response?.data?.message ?? error.message);
              }
            })}
          >
            {renderFormFields(editForm)}
            <div className="flex justify-end gap-2 mt-4">
              <Button onClick={() => setEditDialog({ status: false, actionType: null, id: null })}>
                Cancel
              </Button>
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

export default SeasonPage;
