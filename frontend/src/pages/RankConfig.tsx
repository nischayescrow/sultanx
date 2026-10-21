import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import ActionButtons from "../components/ui/ActionButtons";
import MyDialog from "../components/ui/MyDialog";
import { useFieldArray, useForm, type FieldErrors } from "react-hook-form";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import { PaginationOption } from "../components/common/Constants";
import {
  RankConfigFormSchema,
  getFirstFormErrorMessage,
  rankConfigDefaultValues,
  type RankConfigFormType,
} from "../features/rank-config/schemas/rank-config.schema";
import type {
  RankConfigDeleteCheck,
  RankConfigDoc,
} from "../features/rank-config/rank-config.type";
import { PlayerRankNo } from "../features/rank-config/rank-config.type";
import {
  addRankConfig,
  checkRankConfigDelete,
  deleteRankConfig,
  editRankConfig,
  fetchRankConfigById,
  searchRankConfig,
} from "../features/rank-config/services/rank-config.service";
import RankConfigFormFields from "../features/rank-config/components/RankConfigFormFields";

const RankConfig = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingConfig, setFetchingConfig] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalConfigs, setTotalConfigs] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [configs, setConfigs] = useState<RankConfigDoc[]>([]);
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
  const [deleteCheck, setDeleteCheck] = useState<RankConfigDeleteCheck | null>(
    null,
  );
  const [checkingDelete, setCheckingDelete] = useState(false);

  const columns: GridColDef[] = [
    {
      field: "id",
      headerName: "Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 220,
    },
    {
      field: "version",
      headerName: "Version",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 100,
    },
    {
      field: "status",
      headerName: "Status",
      type: "string",
      headerAlign: "center",
      align: "center",
      width: 120,
      renderCell: ({ value }) => (
        <p
          className={`font-semibold ${
            value === "active" ? "text-green-600" : "text-slate-500"
          }`}
        >
          {value === "active" ? "Active" : "Inactive"}
        </p>
      ),
    },
    {
      field: "ladderCount",
      headerName: "Ladder Tiers",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 120,
      valueGetter: (_value, row) => row.ladder?.length ?? 0,
    },
    {
      field: "decayGraceDays",
      headerName: "Decay Grace",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 120,
      valueGetter: (_value, row) => row.decay?.graceDays ?? 0,
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 70,
      headerAlign: "center",
      align: "center",
      sortable: false,
      filterable: false,
      renderCell: (params) => (
        <ActionButtons rowId={params.row.id} method={setEditDialog} />
      ),
    },
  ];

  const searchAllConfigs = async (txt: string) => {
    setLoading(true);
    try {
      const res = await searchRankConfig(
        txt,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalConfigs(res.data.total);
      setConfigs(res.data.data);
    } catch (error: any) {
      setConfigs([]);
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => setLoading(false), 300);
    }
  };

  const handleConfigSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(async () => {
      await searchAllConfigs(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchAllConfigs(searchText);
  };

  useEffect(() => {
    handleConfigSearch(searchText);
  }, [paginationModel, searchText]);

  const handleFormInvalid = (errors: FieldErrors<RankConfigFormType>) => {
    toast.error(
      getFirstFormErrorMessage(errors) ??
        "Please fix the highlighted form errors before saving.",
    );
  };

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addError },
  } = useForm<RankConfigFormType>({
    resolver: zodResolver(RankConfigFormSchema),
    defaultValues: rankConfigDefaultValues,
  });

  const addLadder = useFieldArray({ control: addControl, name: "ladder" });
  const addDuelElite = useFieldArray({
    control: addControl,
    name: "driftDuel.eliteSingleDriftTiers",
  });
  const addDuelSpeed = useFieldArray({
    control: addControl,
    name: "driftDuel.speedBonusTiers",
  });
  const addDuelStreak = useFieldArray({
    control: addControl,
    name: "driftDuel.winStreakTiers",
  });
  const addElimPlacement = useFieldArray({
    control: addControl,
    name: "elimination.placementXp",
  });
  const addElimElite = useFieldArray({
    control: addControl,
    name: "elimination.eliteSingleDriftTiers",
  });
  const addElimSpeed = useFieldArray({
    control: addControl,
    name: "elimination.speedBonusTiers",
  });

  const openAddDialog = () => {
    addReset({ ...rankConfigDefaultValues });
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset({ ...rankConfigDefaultValues });
    }
  };

  const handleAddConfig = async (data: RankConfigFormType) => {
    setAdding(true);
    try {
      const res = await addRankConfig(data);
      if (res.status === 201) {
        toast.success(res.data.message);
        handleConfigSearch(searchText);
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

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    formState: { errors: editError },
  } = useForm<RankConfigFormType>({
    resolver: zodResolver(RankConfigFormSchema),
    defaultValues: rankConfigDefaultValues,
  });

  const editLadder = useFieldArray({ control: editControl, name: "ladder" });
  const editDuelElite = useFieldArray({
    control: editControl,
    name: "driftDuel.eliteSingleDriftTiers",
  });
  const editDuelSpeed = useFieldArray({
    control: editControl,
    name: "driftDuel.speedBonusTiers",
  });
  const editDuelStreak = useFieldArray({
    control: editControl,
    name: "driftDuel.winStreakTiers",
  });
  const editElimPlacement = useFieldArray({
    control: editControl,
    name: "elimination.placementXp",
  });
  const editElimElite = useFieldArray({
    control: editControl,
    name: "elimination.eliteSingleDriftTiers",
  });
  const editElimSpeed = useFieldArray({
    control: editControl,
    name: "elimination.speedBonusTiers",
  });

  const openEditDialog = async (configId: string) => {
    setFetchingConfig(true);
    try {
      const res = await fetchRankConfigById(configId);
      const doc = res?.data?.data as RankConfigDoc | undefined;
      if (doc) {
        editReset({
          version: doc.version,
          status: doc.status,
          ladder: doc.ladder,
          demotion: doc.demotion,
          decay: doc.decay,
          driftDuel: doc.driftDuel,
          elimination: doc.elimination,
          inputCaps: doc.inputCaps,
          lowRankCushion: doc.lowRankCushion,
        });
        editLadder.replace(doc.ladder);
        editDuelElite.replace(doc.driftDuel.eliteSingleDriftTiers);
        editDuelSpeed.replace(doc.driftDuel.speedBonusTiers);
        editDuelStreak.replace(doc.driftDuel.winStreakTiers);
        editElimPlacement.replace(doc.elimination.placementXp);
        editElimElite.replace(doc.elimination.eliteSingleDriftTiers);
        editElimSpeed.replace(doc.elimination.speedBonusTiers);
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingConfig(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
      setDeleteCheck(null);
      editReset({ ...rankConfigDefaultValues });
    }
  };

  const openDeleteDialog = async (configId: string) => {
    setCheckingDelete(true);
    setDeleteCheck(null);
    try {
      const res = await checkRankConfigDelete(configId);
      setDeleteCheck(res.data);
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
      setEditDialog({ status: false, actionType: null, id: null });
    } finally {
      setCheckingDelete(false);
    }
  };

  const handleSaveConfig = async (data: RankConfigFormType) => {
    if (!editDialog.id) {
      toast.error("Rank config id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await editRankConfig(editDialog.id, data);
      if (res.status === 200) {
        toast.success(res.data.message);
        handleConfigSearch(searchText);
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

  const handleDeleteConfig = async () => {
    if (!editDialog.id) {
      toast.error("Rank config id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await deleteRankConfig(editDialog.id);
      if (res.status === 200) {
        toast.success(res.data.message);
        handleConfigSearch(searchText);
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
      if (editDialog.actionType === "edit") {
        openEditDialog(editDialog.id);
      }
      if (editDialog.actionType === "delete") {
        openDeleteDialog(editDialog.id);
      }
    }
  }, [editDialog]);

  const formFieldProps = (
    control: typeof addControl,
    errors: FieldErrors<RankConfigFormType>,
    arrays: {
      ladder: typeof addLadder;
      duelElite: typeof addDuelElite;
      duelSpeed: typeof addDuelSpeed;
      duelStreak: typeof addDuelStreak;
      elimPlacement: typeof addElimPlacement;
      elimElite: typeof addElimElite;
      elimSpeed: typeof addElimSpeed;
    },
  ) => ({
    control,
    errors,
    disabled: adding,
    ladderFields: arrays.ladder.fields,
    onAppendLadder: () =>
      arrays.ladder.append({
        rank: PlayerRankNo.SALIK,
        subTierCount: 0,
        xpPerSubTier: 0,
      }),
    onRemoveLadder: arrays.ladder.remove,
    duelEliteFields: arrays.duelElite.fields,
    onAppendDuelElite: () =>
      arrays.duelElite.append({ minScore: 0, xp: 0 }),
    onRemoveDuelElite: arrays.duelElite.remove,
    duelSpeedFields: arrays.duelSpeed.fields,
    onAppendDuelSpeed: () =>
      arrays.duelSpeed.append({ minKmh: 0, xp: 0 }),
    onRemoveDuelSpeed: arrays.duelSpeed.remove,
    duelStreakFields: arrays.duelStreak.fields,
    onAppendDuelStreak: () =>
      arrays.duelStreak.append({ minWins: 1, xp: 0 }),
    onRemoveDuelStreak: arrays.duelStreak.remove,
    elimPlacementFields: arrays.elimPlacement.fields,
    onAppendElimPlacement: () =>
      arrays.elimPlacement.append({ place: 1, xp: 0 }),
    onRemoveElimPlacement: arrays.elimPlacement.remove,
    elimEliteFields: arrays.elimElite.fields,
    onAppendElimElite: () =>
      arrays.elimElite.append({ minScore: 0, xp: 0 }),
    onRemoveElimElite: arrays.elimElite.remove,
    elimSpeedFields: arrays.elimSpeed.fields,
    onAppendElimSpeed: () =>
      arrays.elimSpeed.append({ minKmh: 0, xp: 0 }),
    onRemoveElimSpeed: arrays.elimSpeed.remove,
  });

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Rank Config</p>
          <p>Manage RankXP ladder, demotion, decay, and mode formulas</p>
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
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              placeholder="Search by id, version, or status..."
              className="w-full border border-slate-300 rounded-sm ps-9 pe-3 py-2 outline-none focus:border-primary"
            />
            <IoSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          </div>

          <button
            type="button"
            className="bg-primary text-white px-3 py-2 rounded-sm flex items-center gap-1 whitespace-nowrap"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Add Rank Config</span>
          </button>
        </div>

        <Paper sx={{ height: "100%", width: "100%" }}>
          <DataGrid
            rows={configs}
            columns={columns}
            getRowId={(row) => row.id}
            loading={loading}
            paginationMode="server"
            rowCount={totalConfigs}
            pageSizeOptions={PaginationOption}
            paginationModel={paginationModel}
            onPaginationModelChange={setPaginationModel}
            disableRowSelectionOnClick
            sx={{ border: 0 }}
          />
        </Paper>
      </div>

      <MyDialog
        open={addDialog}
        onClose={closeAddDialog}
        headerText="Add Rank Config"
      >
        <form onSubmit={addSubmit(handleAddConfig, handleFormInvalid)}>
          <RankConfigFormFields
            {...formFieldProps(addControl, addError, {
              ladder: addLadder,
              duelElite: addDuelElite,
              duelSpeed: addDuelSpeed,
              duelStreak: addDuelStreak,
              elimPlacement: addElimPlacement,
              elimElite: addElimElite,
              elimSpeed: addElimSpeed,
            })}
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
        open={editDialog.status && editDialog.actionType === "edit"}
        onClose={closeEditDialog}
        headerText="Edit Rank Config"
      >
        {fetchingConfig ? (
          <BlockLoader />
        ) : (
          <form onSubmit={editSubmit(handleSaveConfig, handleFormInvalid)}>
            <RankConfigFormFields
              {...formFieldProps(editControl, editError, {
                ladder: editLadder,
                duelElite: editDuelElite,
                duelSpeed: editDuelSpeed,
                duelStreak: editDuelStreak,
                elimPlacement: editElimPlacement,
                elimElite: editElimElite,
                elimSpeed: editElimSpeed,
              })}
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
        open={editDialog.status && editDialog.actionType === "delete"}
        onClose={closeEditDialog}
        headerText="Delete Rank Config"
      >
        {checkingDelete ? (
          <BlockLoader />
        ) : deleteCheck ? (
          <div className="space-y-4">
            {deleteCheck.canDelete ? (
              <p>
                Delete rank config version <b>{deleteCheck.version}</b>? This
                cannot be undone.
              </p>
            ) : (
              <p className="text-red-600">
                Cannot delete the active rank config (version{" "}
                {deleteCheck.version}). Activate another config first.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={closeEditDialog} disabled={adding}>
                Cancel
              </Button>
              {deleteCheck.canDelete && (
                <Button
                  color="error"
                  variant="contained"
                  disabled={adding}
                  onClick={handleDeleteConfig}
                >
                  {adding ? <CircularProgress size={22} /> : "Delete"}
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </MyDialog>
    </div>
  );
};

export default RankConfig;
