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
  ScoreConfigFormSchema,
  getFirstFormErrorMessage,
  scoreConfigDefaultValues,
  scoreConfigEmptyValues,
  type ScoreConfigFormType,
} from "../features/score-config/schemas/score-config.schema";
import type {
  ScoreConfigDeleteCheck,
  ScoreConfigDoc,
} from "../features/score-config/score-config.type";
import { DEFAULT_SCOREBOARD_LABEL_EN } from "../features/score-config/score-config.type";
import {
  addScoreConfig,
  checkScoreConfigDelete,
  deleteScoreConfig,
  editScoreConfig,
  fetchScoreConfigById,
  searchScoreConfig,
} from "../features/score-config/services/score-config.service";
import ScoreConfigFormFields from "../features/score-config/components/ScoreConfigFormFields";
import { fetchAllMode } from "../features/gamemode/services/gameMode.service";
import { fetchAllChallenges } from "../features/challenge/services/challenge.service";

const ScoreConfig = () => {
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
  const [configs, setConfigs] = useState<ScoreConfigDoc[]>([]);
  const [gameModes, setGameModes] = useState<
    { id: string; name: string; identity: string }[]
  >([]);
  const [challengeOptions, setChallengeOptions] = useState<
    { id: string; name: string; code: string }[]
  >([]);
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
  const [deleteCheck, setDeleteCheck] = useState<ScoreConfigDeleteCheck | null>(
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
      width: 210,
    },
    {
      field: "gameModeName",
      headerName: "Game Mode",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 160,
    },
    {
      field: "version",
      headerName: "Version",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 90,
    },
    {
      field: "status",
      headerName: "Status",
      type: "string",
      headerAlign: "center",
      align: "center",
      width: 110,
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
      field: "driftPointsPerExp",
      headerName: "Drift Pts/XP",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 120,
    },
    {
      field: "matchWinExp",
      headerName: "Win XP",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 90,
    },
    {
      field: "softCurrencyRatio",
      headerName: "Coin Ratio",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 100,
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
      const res = await searchScoreConfig(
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

  const loadGameModes = async () => {
    try {
      const modeRes = await fetchAllMode(100, 0);
      if (modeRes?.data?.data) {
        setGameModes(
          modeRes.data.data.map(
            (md: { id: string; name: string; identity: string }) => ({
              id: md.id,
              name: md.name,
              identity: md.identity,
            }),
          ),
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

  const loadChallenges = async () => {
    try {
      const challengeRes = await fetchAllChallenges(100, 0);
      if (challengeRes?.data?.data) {
        setChallengeOptions(
          challengeRes.data.data.map(
            (ch: { id: string; name: string; code: string }) => ({
              id: ch.id,
              name: ch.name,
              code: ch.code,
            }),
          ),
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
    loadChallenges();
  }, []);

  useEffect(() => {
    handleConfigSearch(searchText);
  }, [paginationModel, searchText]);

  const handleFormInvalid = (errors: FieldErrors<ScoreConfigFormType>) => {
    toast.error(
      getFirstFormErrorMessage(errors) ??
        "Please fix the highlighted form errors before saving.",
    );
  };

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    setValue: addSetValue,
    getValues: addGetValues,
    formState: { errors: addError },
  } = useForm<ScoreConfigFormType>({
    resolver: zodResolver(ScoreConfigFormSchema),
    defaultValues: scoreConfigEmptyValues,
  });

  const {
    fields: addTierFields,
    append: addTierAppend,
    remove: addTierRemove,
  } = useFieldArray({
    control: addControl,
    name: "winStreakTiers",
  });

  const {
    fields: addChallengeFields,
    append: addChallengeAppend,
    remove: addChallengeRemove,
  } = useFieldArray({
    control: addControl,
    name: "challenges",
  });

  const openAddDialog = () => {
    addReset({ ...scoreConfigEmptyValues });
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset({ ...scoreConfigEmptyValues });
    }
  };

  const handleAddConfig = async (data: ScoreConfigFormType) => {
    setAdding(true);
    try {
      const res = await addScoreConfig(data);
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
    setValue: editSetValue,
    getValues: editGetValues,
    formState: { errors: editError },
  } = useForm<ScoreConfigFormType>({
    resolver: zodResolver(ScoreConfigFormSchema),
    defaultValues: scoreConfigDefaultValues,
  });

  const {
    fields: editTierFields,
    append: editTierAppend,
    remove: editTierRemove,
    replace: editTierReplace,
  } = useFieldArray({
    control: editControl,
    name: "winStreakTiers",
  });

  const {
    fields: editChallengeFields,
    append: editChallengeAppend,
    remove: editChallengeRemove,
    replace: editChallengeReplace,
  } = useFieldArray({
    control: editControl,
    name: "challenges",
  });

  const openEditDialog = async (configId: string) => {
    setFetchingConfig(true);
    try {
      const res = await fetchScoreConfigById(configId);
      const doc = res?.data?.data as ScoreConfigDoc | undefined;
      if (doc) {
        const linkedChallenges = (doc.challenges ?? []).map((id) => ({
          challengeId: id,
        }));
        editReset({
          gameMode: doc.gameMode,
          version: doc.version,
          status: doc.status,
          driftPointsPerExp: doc.driftPointsPerExp,
          driftPointExpPerUnit: doc.driftPointExpPerUnit,
          longestDriftBaseSeconds: doc.longestDriftBaseSeconds,
          longestDriftExpPerSecond: doc.longestDriftExpPerSecond,
          speedBaseSpeed: doc.speedBaseSpeed,
          speedBaseXp: doc.speedBaseXp,
          speedExponent: doc.speedExponent,
          speedCapSpeed: doc.speedCapSpeed,
          speedCapXp: doc.speedCapXp,
          matchWinExp: doc.matchWinExp,
          matchLossExp: doc.matchLossExp,
          matchDrawExp: doc.matchDrawExp,
          winStreakTiers: doc.winStreakTiers,
          firstMatchOfDayExp: doc.firstMatchOfDayExp,
          playTimeBaseSeconds: doc.playTimeBaseSeconds,
          playTimeExpPerSecond: doc.playTimeExpPerSecond,
          softCurrencyRatio: doc.softCurrencyRatio,
          challenges: linkedChallenges,
          enablePlayTime: doc.enablePlayTime,
          enableMatchResult: doc.enableMatchResult,
          enableWinStreak: doc.enableWinStreak,
          enableFirstMatchOfDay: doc.enableFirstMatchOfDay,
          enableChallengeExp: doc.enableChallengeExp,
          duration: doc.duration,
          intervalTime: doc.intervalTime,
          popUpCountDown: doc.popUpCountDown,
          inputCaps: {
            maxDriftScore: doc.inputCaps?.maxDriftScore ?? 500000,
            maxDriftScoreByRoom: doc.inputCaps?.maxDriftScoreByRoom ?? {
              online: doc.inputCaps?.maxDriftScore ?? 500000,
              customPublic: doc.inputCaps?.maxDriftScore ?? 500000,
              customPrivate: doc.inputCaps?.maxDriftScore ?? 500000,
              training: doc.inputCaps?.maxDriftScore ?? 500000,
            },
            maxPeakSpeed: doc.inputCaps?.maxPeakSpeed ?? 400,
            maxLongestDriftSec: doc.inputCaps?.maxLongestDriftSec ?? 600,
            maxPlayTimeSec: doc.inputCaps?.maxPlayTimeSec ?? 900,
          },
          labels: {
            drift_score:
              doc.labels?.drift_score?.en ?? DEFAULT_SCOREBOARD_LABEL_EN.drift_score,
            longest_drift_sec:
              doc.labels?.longest_drift_sec?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.longest_drift_sec,
            peak_speed:
              doc.labels?.peak_speed?.en ?? DEFAULT_SCOREBOARD_LABEL_EN.peak_speed,
            play_time_sec:
              doc.labels?.play_time_sec?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.play_time_sec,
            match_result:
              doc.labels?.match_result?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.match_result,
            win_streak:
              doc.labels?.win_streak?.en ?? DEFAULT_SCOREBOARD_LABEL_EN.win_streak,
            first_match_of_day:
              doc.labels?.first_match_of_day?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.first_match_of_day,
            challenge_rewards:
              doc.labels?.challenge_rewards?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.challenge_rewards,
            total_xp:
              doc.labels?.total_xp?.en ?? DEFAULT_SCOREBOARD_LABEL_EN.total_xp,
            coins: doc.labels?.coins?.en ?? DEFAULT_SCOREBOARD_LABEL_EN.coins,
            level_progress:
              doc.labels?.level_progress?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.level_progress,
            level: doc.labels?.level?.en ?? DEFAULT_SCOREBOARD_LABEL_EN.level,
            reward_title:
              doc.labels?.reward_title?.en ??
              DEFAULT_SCOREBOARD_LABEL_EN.reward_title,
          },
        });
        editTierReplace(doc.winStreakTiers);
        editChallengeReplace(linkedChallenges);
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
      editReset({ ...scoreConfigDefaultValues });
    }
  };

  const openDeleteDialog = async (configId: string) => {
    setCheckingDelete(true);
    setDeleteCheck(null);
    try {
      const res = await checkScoreConfigDelete(configId);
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

  const handleSaveConfig = async (data: ScoreConfigFormType) => {
    if (!editDialog.id) {
      toast.error("Score config id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await editScoreConfig(editDialog.id, data);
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
      toast.error("Score config id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await deleteScoreConfig(editDialog.id);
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

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Score Config</p>
          <p>Manage XP / coin calculation parameters per game mode</p>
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
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search by id, gameMode, status, version..."
            />
            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1"
              onClick={openAddDialog}
            >
              <FiPlus />
              <span>Add Config</span>
            </button>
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
                rows={configs}
                rowCount={totalConfigs}
                columns={columns}
                paginationMode="server"
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                pageSizeOptions={PaginationOption}
                disableRowSelectionOnClick
                checkboxSelection
                sx={{ border: 0 }}
              />
            </Paper>
          )}
        </div>

        <MyDialog
          onClose={closeAddDialog}
          open={addDialog}
          headerText="Add Score Config"
        >
          <form onSubmit={addSubmit(handleAddConfig, handleFormInvalid)}>
            <ScoreConfigFormFields
              control={addControl}
              errors={addError}
              disabled={adding}
              gameModes={gameModes}
              challenges={challengeOptions}
              setValue={addSetValue}
              getValues={addGetValues}
              tierFields={addTierFields}
              onAppendTier={() => addTierAppend({ minWins: 2, exp: 5 })}
              onRemoveTier={addTierRemove}
              challengeFields={addChallengeFields}
              onAppendChallenge={() =>
                addChallengeAppend({ challengeId: "" })
              }
              onRemoveChallenge={addChallengeRemove}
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
              <Button
                fullWidth
                type="submit"
                variant="contained"
                disabled={adding}
              >
                {adding ? (
                  <CircularProgress size={22} color="inherit" />
                ) : (
                  "Add"
                )}
              </Button>
            </div>
          </form>
        </MyDialog>

        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "edit"}
          headerText="Edit Score Config"
        >
          {fetchingConfig ? (
            <div className="w-[720px] max-w-[90vw] p-10 flex justify-center">
              <CircularProgress />
            </div>
          ) : (
            <form onSubmit={editSubmit(handleSaveConfig, handleFormInvalid)}>
              <ScoreConfigFormFields
                control={editControl}
                errors={editError}
                disabled={adding}
                gameModes={gameModes}
                challenges={challengeOptions}
                setValue={editSetValue}
                getValues={editGetValues}
                tierFields={editTierFields}
                onAppendTier={() => editTierAppend({ minWins: 2, exp: 5 })}
                onRemoveTier={editTierRemove}
                challengeFields={editChallengeFields}
                onAppendChallenge={() =>
                  editChallengeAppend({ challengeId: "" })
                }
                onRemoveChallenge={editChallengeRemove}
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
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "delete"}
          headerText="Delete Score Config"
        >
          <div className="w-md p-7 bg-white rounded-sm shadow-md">
            {checkingDelete ? (
              <div className="py-8 flex justify-center">
                <CircularProgress />
              </div>
            ) : deleteCheck?.canDelete === false ? (
              <>
                <p className="mb-4 text-red-600 font-semibold">
                  This score config cannot be deleted because it is the active
                  config for {deleteCheck.gameModeName}.
                </p>
                <p className="mb-6">
                  Each game mode must keep one active score config (currently
                  version {deleteCheck.version}). Activate another config for
                  this game mode first, then try again.
                </p>
                <Button
                  fullWidth
                  type="button"
                  variant="contained"
                  onClick={closeEditDialog}
                >
                  Close
                </Button>
              </>
            ) : (
              <>
                <p className="mb-6">
                  Are you sure you want to delete this score config?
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
                    onClick={handleDeleteConfig}
                    disabled={adding}
                  >
                    {adding ? (
                      <CircularProgress size={22} color="inherit" />
                    ) : (
                      "Delete"
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>
        </MyDialog>
      </div>
    </div>
  );
};

export default ScoreConfig;
