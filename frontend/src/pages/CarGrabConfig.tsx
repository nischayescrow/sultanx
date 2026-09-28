import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import ActionButtons from "../components/ui/ActionButtons";
import MyDialog from "../components/ui/MyDialog";
import { useForm } from "react-hook-form";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import CarGrabConfigFormFields from "../features/car-grab-config/components/CarGrabConfigFormFields";
import {
  CarGrabConfigFormSchema,
  carGrabConfigDefaultValues,
  type CarGrabConfigFormType,
} from "../features/car-grab-config/schemas/car-grab-config.schema";
import type {
  CarGrabConfigDoc,
  CarGrabConfigFullDoc,
} from "../features/car-grab-config/car-grab-config.type";
import {
  addCarGrabConfig,
  deleteCarGrabConfig,
  editCarGrabConfig,
  fetchCarGrabConfigById,
  searchCarGrabConfigs,
} from "../features/car-grab-config/services/car-grab-config.service";
import { fetchAllMode } from "../features/gamemode/services/gameMode.service";

const CarGrabConfig = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingDoc, setFetchingDoc] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<CarGrabConfigDoc[]>([]);
  const [gameModes, setGameModes] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [addDialog, setAddDialog] = useState(false);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({
    status: false,
    actionType: null,
    id: null,
  });
  const [fetchedDoc, setFetchedDoc] = useState<CarGrabConfigFullDoc | null>(
    null,
  );

  const columns: GridColDef[] = [
    {
      field: "id",
      headerName: "Id",
      width: 210,
    },
    {
      field: "gameModeName",
      headerName: "Game Mode",
      width: 160,
    },
    {
      field: "configVersion",
      headerName: "Version",
      width: 90,
    },
    {
      field: "status",
      headerName: "Status",
      width: 110,
      renderCell: ({ value }) => (
        <p
          className={
            value === "active"
              ? "text-green-600 font-semibold"
              : "text-slate-500 font-semibold"
          }
        >
          {value === "active" ? "Active" : "Inactive"}
        </p>
      ),
    },
    {
      field: "minPlayers",
      headerName: "Min Players",
      width: 110,
    },
    {
      field: "everyNthChallenge",
      headerName: "Every Nth",
      width: 100,
    },
    {
      field: "stack",
      headerName: "Stack",
      width: 80,
      valueGetter: (_value, row) =>
        Array.isArray(row.stack) ? row.stack.length : 0,
    },
    {
      field: "announcementText",
      headerName: "Announcement",
      width: 220,
    },
    {
      field: "createdAt",
      headerName: "Created At",
      width: 180,
      renderCell: (params) =>
        params.value ? new Date(params.value).toLocaleString("en-IN") : "-",
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 70,
      sortable: false,
      filterable: false,
      headerAlign: "center",
      align: "center",
      renderCell: (params) => (
        <ActionButtons rowId={params.row.id} method={setEditDialog} />
      ),
    },
  ];

  const searchAll = async (text: string = "") => {
    setLoading(true);
    try {
      const res = await searchCarGrabConfigs(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalRows(res.data.total);
      setRows(res.data.data);
    } catch (error: any) {
      setRows([]);
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => setLoading(false), 300);
    }
  };

  const handleSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(async () => {
      await searchAll(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchAll(searchText);
  };

  const loadGameModes = async () => {
    try {
      const modeRes = await fetchAllMode(100, 0);
      if (modeRes?.data?.data) {
        setGameModes(
          modeRes.data.data.map((mode: { id: string; name: string }) => ({
            id: mode.id,
            name: mode.name,
          })),
        );
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    }
  };

  useEffect(() => {
    loadGameModes();
  }, []);

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText]);

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addError },
  } = useForm<CarGrabConfigFormType>({
    resolver: zodResolver(CarGrabConfigFormSchema),
    defaultValues: carGrabConfigDefaultValues,
  });

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    formState: { errors: editError },
  } = useForm<CarGrabConfigFormType>({
    resolver: zodResolver(CarGrabConfigFormSchema),
    defaultValues: carGrabConfigDefaultValues,
  });

  const openAddDialog = () => {
    addReset(carGrabConfigDefaultValues);
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset(carGrabConfigDefaultValues);
    }
  };

  const handleAdd = async (data: CarGrabConfigFormType) => {
    setAdding(true);
    try {
      const res = await addCarGrabConfig(data);
      if (res.status === 201) {
        toast.success(res.data.message);
        handleSearch(searchText);
        closeAddDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => setAdding(false), 300);
    }
  };

  const openEditDialog = async (configId: string) => {
    setFetchingDoc(true);
    setFetchedDoc(null);
    try {
      const res = await fetchCarGrabConfigById(configId);
      const doc = res?.data?.data as CarGrabConfigFullDoc | undefined;
      if (doc) {
        setFetchedDoc(doc);
        editReset({
          gameMode: doc.gameMode,
          configVersion: doc.configVersion,
          status: doc.status,
          minPlayers: doc.minPlayers,
          everyNthChallenge: doc.everyNthChallenge,
          announcementLeadSeconds: doc.announcementLeadSeconds,
          previousWinnerDelaySeconds: doc.previousWinnerDelaySeconds,
          announcementText:
            typeof doc.announcementText === "string"
              ? doc.announcementText
              : (doc.announcementText?.en ?? ""),
          stack: doc.stack ?? [],
        });
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingDoc(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
      setFetchedDoc(null);
      editReset(carGrabConfigDefaultValues);
    }
  };

  const handleSave = async (data: CarGrabConfigFormType) => {
    if (!editDialog.id) {
      toast.error("Car grab config id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await editCarGrabConfig(editDialog.id, data);
      if (res.status === 200) {
        toast.success(res.data.message);
        handleSearch(searchText);
        closeEditDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async () => {
    if (!editDialog.id) {
      toast.error("Car grab config id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await deleteCarGrabConfig(editDialog.id);
      if (res.status === 200) {
        toast.success(res.data.message);
        handleSearch(searchText);
        closeEditDialog();
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setAdding(false);
    }
  };

  useEffect(() => {
    if (editDialog.status && editDialog.id) {
      if (
        editDialog.actionType === "edit" ||
        editDialog.actionType === "view"
      ) {
        openEditDialog(editDialog.id);
      }
    }
  }, [editDialog]);

  const announcementTranslations =
    fetchedDoc?.announcementText &&
    typeof fetchedDoc.announcementText !== "string"
      ? fetchedDoc.announcementText
      : null;

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Car Grab Config</p>
          <p>Manage Drift Club car grab versions and promo stacks</p>
        </div>
        <button
          type="button"
          className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
          onClick={handleRefresh}
        >
          <LuRefreshCcw />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex-1 flex flex-col px-6 pb-6">
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search by version, status, id, announcement..."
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
            <span>Add Config</span>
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
        headerText="Add Car Grab Config"
      >
        <form onSubmit={addSubmit(handleAdd)}>
          <CarGrabConfigFormFields
            control={addControl}
            errors={addError}
            disabled={adding}
            gameModes={gameModes}
          />
          <div className="flex gap-7 p-7 pt-0">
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
            <Button fullWidth type="submit" variant="contained" disabled={adding}>
              {adding ? <CircularProgress size={22} color="inherit" /> : "Add"}
            </Button>
          </div>
        </form>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={
          editDialog.status &&
          (editDialog.actionType === "edit" || editDialog.actionType === "view")
        }
        headerText={
          editDialog.actionType === "view"
            ? "View Car Grab Config"
            : "Edit Car Grab Config"
        }
      >
        {fetchingDoc ? (
          <div className="w-[760px] max-w-[90vw] p-10 flex justify-center">
            <CircularProgress />
          </div>
        ) : (
          <form
            onSubmit={
              editDialog.actionType === "view"
                ? (event) => event.preventDefault()
                : editSubmit(handleSave)
            }
          >
            <CarGrabConfigFormFields
              control={editControl}
              errors={editError}
              disabled={adding || editDialog.actionType === "view"}
              gameModes={gameModes}
              announcementTranslations={announcementTranslations}
            />
            <div className="flex gap-7 p-7 pt-0">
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
        headerText="Delete Car Grab Config"
      >
        <div className="w-md p-7">
          <p className="mb-6">
            Are you sure you want to delete this car grab config? The user
            backend serves the latest active version for the game mode.
          </p>
          <div className="flex gap-7">
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="inherit"
              onClick={closeEditDialog}
              disabled={adding}
            >
              Cancel
            </Button>
            <Button
              fullWidth
              type="button"
              variant="contained"
              color="error"
              onClick={handleDelete}
              disabled={adding}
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
    </div>
  );
};

export default CarGrabConfig;
