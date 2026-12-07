import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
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
import {
  MissionDifficultyOptions,
  MissionFormSchema,
  MissionModeOptions,
  MissionTaskTypeOptions,
  MissionTypeOptions,
  missionDefaultValues,
  type MissionFormType,
} from "../features/mission/schemas/mission.schema";
import type {
  MissionDoc,
  MissionFullDoc,
  SeasonOption,
} from "../features/mission/mission.type";
import {
  addMission,
  deleteMission,
  editMission,
  fetchMissionById,
  searchMissions,
  searchSeasons,
} from "../features/mission/services/mission.service";
import MissionFormFields from "../features/mission/components/MissionFormFields";

const Mission = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingDoc, setFetchingDoc] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [totalRows, setTotalRows] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<MissionDoc[]>([]);
  const [seasons, setSeasons] = useState<SeasonOption[]>([]);
  const [addDialog, setAddDialog] = useState(false);
  const [fetchedDoc, setFetchedDoc] = useState<MissionFullDoc | null>(null);
  const [editDialog, setEditDialog] = useState<{
    status: boolean;
    actionType: "view" | "edit" | "delete" | null;
    id: string | null;
  }>({
    status: false,
    actionType: null,
    id: null,
  });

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
      field: "missionId",
      headerName: "Mission Id",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 100,
    },
    {
      field: "seasonId",
      headerName: "Season",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 90,
    },
    {
      field: "type",
      headerName: "Type",
      type: "string",
      headerAlign: "center",
      align: "center",
      width: 100,
    },
    {
      field: "day",
      headerName: "Day",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 80,
      valueGetter: (_value, row) => row.day ?? null,
      renderCell: ({ value }) => <>{value ?? "—"}</>,
    },
    {
      field: "missionText",
      headerName: "Mission Text",
      type: "string",
      headerAlign: "left",
      align: "left",
      flex: 1,
      minWidth: 300,
    },
    {
      field: "taskType",
      headerName: "Task",
      type: "string",
      headerAlign: "center",
      align: "center",
      width: 80,
    },
    {
      field: "mode",
      headerName: "Mode",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "target",
      headerName: "Target",
      type: "number",
      headerAlign: "center",
      align: "center",
      width: 80,
    },
    {
      field: "difficulty",
      headerName: "Difficulty",
      type: "string",
      headerAlign: "center",
      align: "center",
      width: 100,
    },
    {
      field: "rewardName",
      headerName: "Reward",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 180,
    },
    {
      field: "isActive",
      headerName: "Status",
      type: "boolean",
      headerAlign: "center",
      align: "center",
      width: 100,
      renderCell: ({ value }) => (
        <p
          className={`font-semibold ${
            value ? "text-green-600" : "text-slate-500"
          }`}
        >
          {value ? "Active" : "Inactive"}
        </p>
      ),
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

  const searchAll = async (txt: string) => {
    setLoading(true);
    try {
      const res = await searchMissions({
        text: txt || undefined,
        limit: paginationModel.pageSize,
        page: paginationModel.page,
        ...filters,
      });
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

  const handleResetFilters = () => {
    setFilters({});
    setSearchText("");
  };

  const loadSeasons = async () => {
    try {
      const seasonRes = await searchSeasons("", 100, 0);
      if (seasonRes?.data?.data) {
        setSeasons(
          seasonRes.data.data.map(
            (s: {
              id: string;
              seasonId: number;
              name: string;
              isActive: boolean;
              totalWeeks: number;
            }) => ({
              id: s.id,
              seasonId: s.seasonId,
              name: s.name,
              isActive: s.isActive,
              totalWeeks: s.totalWeeks,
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
    loadSeasons();
  }, []);

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText, filters]);

  useEffect(() => {
    setPaginationModel((prev) => ({ ...prev, page: 0 }));
  }, [searchText, filters]);

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addError },
  } = useForm<MissionFormType>({
    resolver: zodResolver(MissionFormSchema),
    defaultValues: missionDefaultValues,
  });

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    formState: { errors: editError },
  } = useForm<MissionFormType>({
    resolver: zodResolver(MissionFormSchema),
    defaultValues: missionDefaultValues,
  });

  const openAddDialog = () => {
    const activeSeason = seasons.find((s) => s.isActive) ?? seasons[0];
    addReset({
      ...missionDefaultValues,
      seasonId: activeSeason?.seasonId ?? 1,
    });
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset(missionDefaultValues);
    }
  };

  const handleAdd = async (data: MissionFormType) => {
    setAdding(true);
    try {
      const res = await addMission(data);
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

  const openEditDialog = async (missionId: string) => {
    setFetchingDoc(true);
    setFetchedDoc(null);
    try {
      const res = await fetchMissionById(missionId);
      const doc = res?.data?.data as MissionFullDoc | undefined;
      if (doc) {
        setFetchedDoc(doc);
        editReset({
          missionId: doc.missionId,
          seasonId: doc.seasonId,
          type: doc.type,
          week: doc.week,
          day: doc.day,
          taskType: doc.taskType,
          mode: doc.mode,
          matchType: doc.matchType,
          target: doc.target,
          missionText: doc.missionText?.en ?? "",
          rewardId: doc.rewardId,
          difficulty: doc.difficulty,
          isActive: doc.isActive,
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
      editReset(missionDefaultValues);
    }
  };

  const handleSave = async (data: MissionFormType) => {
    if (!editDialog.id) {
      toast.error("Mission id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await editMission(editDialog.id, data);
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
      toast.error("Mission id not found!");
      return;
    }

    setAdding(true);
    try {
      const res = await deleteMission(editDialog.id);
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

  return (
    <div className="flex-1 flex flex-col">
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <div>
          <p className="text-xl font-bold">Missions</p>
          <p>Manage daily and weekly mission catalog definitions</p>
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
              placeholder="Search by id, season, type, text, mode..."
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
              <span>Add Mission</span>
            </button>
          </div>
        </div>

        <div className="flex justify-between items-center gap-x-5 mb-5">
          <div className="flex gap-x-5 flex-wrap gap-y-3">
            <div className="min-w-36">
              <FormControl fullWidth>
                <InputLabel id="mission-season-filter">Season</InputLabel>
                <Select
                  size="small"
                  labelId="mission-season-filter"
                  label="Season"
                  value={filters.seasonId ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      seasonId: String(event.target.value),
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {seasons.map((season) => (
                    <MenuItem key={season.id} value={String(season.seasonId)}>
                      {season.seasonId} — {season.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-32">
              <FormControl fullWidth>
                <InputLabel id="mission-type-filter">Type</InputLabel>
                <Select
                  size="small"
                  labelId="mission-type-filter"
                  label="Type"
                  value={filters.type ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      type: String(event.target.value),
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {MissionTypeOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-48">
              <FormControl fullWidth>
                <InputLabel id="mission-task-filter">Task</InputLabel>
                <Select
                  size="small"
                  labelId="mission-task-filter"
                  label="Task"
                  value={filters.taskType ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      taskType: String(event.target.value),
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {MissionTaskTypeOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.value} — {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-40">
              <FormControl fullWidth>
                <InputLabel id="mission-mode-filter">Mode</InputLabel>
                <Select
                  size="small"
                  labelId="mission-mode-filter"
                  label="Mode"
                  value={filters.mode ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      mode: String(event.target.value),
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {MissionModeOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-36">
              <FormControl fullWidth>
                <InputLabel id="mission-difficulty-filter">
                  Difficulty
                </InputLabel>
                <Select
                  size="small"
                  labelId="mission-difficulty-filter"
                  label="Difficulty"
                  value={filters.difficulty ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      difficulty: String(event.target.value),
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {MissionDifficultyOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-32">
              <FormControl fullWidth>
                <InputLabel id="mission-status-filter">Status</InputLabel>
                <Select
                  size="small"
                  labelId="mission-status-filter"
                  label="Status"
                  value={filters.isActive ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      isActive: String(event.target.value),
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  <MenuItem value="true">Active</MenuItem>
                  <MenuItem value="false">Inactive</MenuItem>
                </Select>
              </FormControl>
            </div>
          </div>

          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white text-lg shrink-0"
            onClick={handleResetFilters}
          >
            <span>Reset</span>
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

        <MyDialog
          onClose={closeAddDialog}
          open={addDialog}
          headerText="Add Mission"
        >
          <form onSubmit={addSubmit(handleAdd)}>
            <MissionFormFields
              control={addControl}
              errors={addError}
              disabled={adding}
              seasons={seasons}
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
          open={
            editDialog.status &&
            (editDialog.actionType === "edit" ||
              editDialog.actionType === "view")
          }
          headerText={
            editDialog.actionType === "view" ? "View Mission" : "Edit Mission"
          }
        >
          {fetchingDoc ? (
            <div className="w-[720px] max-w-[90vw] p-10 flex justify-center">
              <CircularProgress />
            </div>
          ) : (
            <form
              onSubmit={
                editDialog.actionType === "view"
                  ? (e) => e.preventDefault()
                  : editSubmit(handleSave)
              }
            >
              <MissionFormFields
                control={editControl}
                errors={editError}
                disabled={adding || editDialog.actionType === "view"}
                seasons={seasons}
                rewardName={fetchedDoc?.rewardName}
                missionTextTranslations={fetchedDoc?.missionText ?? null}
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
          headerText="Delete Mission"
        >
          <div className="w-md p-7 bg-white rounded-sm shadow-md">
            <p className="mb-6">
              Are you sure you want to delete this mission? User clients will
              stop seeing it after Redis cache is cleared.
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
    </div>
  );
};

export default Mission;
