import toast from "react-hot-toast";
import { FiPlus, FiTrash2 } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import CircularProgress from "@mui/material/CircularProgress";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import { PaginationOption } from "../components/common/Constants";
import {
  addAchm,
  deleteAchm,
  editAchm,
  fetchAchmById,
  searchAchms,
} from "../features/achievement/services/achievement.service";
import {
  AddAchmSchema,
  AchievementTaskKeyOptions,
  EditAchmSchema,
  emptyTier,
  type AddAchmSchemaType,
  type EditAchmSchemaType,
} from "../features/achievement/schemas/achievement.schema";
import { searchModes } from "../features/gamemode/services/gameMode.service";
import { searchGameDataDocs } from "../features/game-data/services/game-data.service";
import type {
  AchmDoc,
  AchmFullDoc,
} from "../features/achievement/achievement.type";
import TranslationsBox from "../components/ui/TranslationsBox";

const Achievement = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingAchm, setFetchingAchm] = useState(false);
  const [gameMode, setGameMode] = useState<string | null>();
  const [tierRewardNames, setTierRewardNames] = useState<
    Record<number, string | null>
  >({});
  const [searchText, setSearchText] = useState("");

  const [totalAchms, setTotalAchms] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [achms, setAchms] = useState<AchmDoc[]>([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<AchmFullDoc | null>(null);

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
      field: "taskKey",
      headerName: "Task Key",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 220,
    },
    {
      field: "name",
      headerName: "Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 180,
    },
    {
      field: "gameModeName",
      headerName: "Game Mode",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 150,
    },
    {
      field: "requiredTask",
      headerName: "Required Task",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 250,
    },
    {
      field: "tierCount",
      headerName: "Tiers",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 90,
    },
    {
      field: "createdAt",
      headerName: "Created At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        `${new Date(params.value).toLocaleString("en-IN")}`,
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        `${new Date(params.value).toLocaleString("en-IN")}`,
    },
    {
      field: "actions",
      headerName: "Actions",
      width: 70,
      headerAlign: "center",
      align: "center",
      sortable: false,
      filterable: false,
      renderCell: (params) => {
        return <ActionButtons rowId={params.row.id} method={setEditDialog} />;
      },
    },
  ];

  const searchAchievement = async (text: string = "") => {
    setLoading(true);
    try {
      const getAllRes = await searchAchms(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      setTotalAchms(getAllRes.data.total);
      setAchms(getAllRes.data.data);
    } catch (error: any) {
      setAchms([]);
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setTimeout(() => {
        setLoading(false);
      }, 300);
    }
  };

  const handleSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchAchievement(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchAchievement(searchText);
  };

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText]);

  const fetchRewardName = async (rewardId: string): Promise<string | null> => {
    if (!rewardId) return null;
    try {
      const fetchRewardRes = await searchGameDataDocs({
        text: rewardId,
        limit: 10,
        page: 0,
      });
      return fetchRewardRes?.data.data[0]?.assetName ?? null;
    } catch {
      return null;
    }
  };

  const refreshTierRewardNames = async (
    tiers: { rewardId?: string }[] | undefined,
  ) => {
    if (!tiers?.length) {
      setTierRewardNames({});
      return;
    }
    const entries = await Promise.all(
      tiers.map(async (tier, index) => {
        const name = await fetchRewardName(tier.rewardId ?? "");
        return [index, name] as const;
      }),
    );
    setTierRewardNames(Object.fromEntries(entries));
  };

  const fetchGameMode = async (modeId: string) => {
    if (modeId) {
      try {
        const fetchMode = await searchModes(modeId, 10, 0);

        if (fetchMode?.data.data[0]) {
          setGameMode(fetchMode.data.data[0].name);
        } else {
          setGameMode(null);
        }
      } catch {
        setGameMode(null);
      }
    } else {
      setGameMode(null);
    }
  };

  // <==================== Add Achievement ====================>
  let {
    control: addAchmControl,
    handleSubmit: addAchmSubmit,
    watch: addAchmWatch,
    reset: addAchmReset,
    formState: { errors: addAchmError },
  } = useForm({
    resolver: zodResolver(AddAchmSchema),
    defaultValues: {
      taskKey: "" as AddAchmSchemaType["taskKey"],
      name: "",
      requiredTask: "",
      gameMode: "",
      tiers: [emptyTier()],
    },
  });

  const {
    fields: addTierFields,
    append: addTierAppend,
    remove: addTierRemove,
  } = useFieldArray({
    control: addAchmControl,
    name: "tiers",
  });

  const watchGmInAddForm = addAchmWatch("gameMode");
  const watchTiersInAddForm = addAchmWatch("tiers");

  useEffect(() => {
    if (typeof watchGmInAddForm === "string" && watchGmInAddForm) {
      fetchGameMode(watchGmInAddForm);
    } else {
      setGameMode(null);
    }
  }, [watchGmInAddForm]);

  useEffect(() => {
    if (addDialog) {
      void refreshTierRewardNames(watchTiersInAddForm);
    }
  }, [watchTiersInAddForm, addDialog]);

  const openAddDialog = () => {
    addAchmReset({
      taskKey: "" as AddAchmSchemaType["taskKey"],
      name: "",
      requiredTask: "",
      gameMode: "",
      tiers: [emptyTier()],
    });
    setTierRewardNames({});
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addAchmReset();
      setGameMode(null);
      setTierRewardNames({});
    }
  };

  const handleAddAchm = async (data: AddAchmSchemaType) => {
    setAdding(true);
    try {
      const addRes = await addAchm(data);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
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
      setTimeout(() => {
        setAdding(false);
      }, 300);
    }
  };

  // <==================== Edit Mode ====================>
  let {
    control: editAchmControl,
    handleSubmit: editAchmSubmit,
    reset: editAchmReset,
    watch: editAchmWatch,
    formState: { errors: editAchmError },
  } = useForm({
    resolver: zodResolver(EditAchmSchema),
    defaultValues: {
      taskKey: "" as EditAchmSchemaType["taskKey"],
      name: "",
      requiredTask: "",
      gameMode: "",
      tiers: [emptyTier()],
    },
  });

  const {
    fields: editTierFields,
    append: editTierAppend,
    remove: editTierRemove,
    replace: editTierReplace,
  } = useFieldArray({
    control: editAchmControl,
    name: "tiers",
  });

  const watchGmInEditForm = editAchmWatch("gameMode");
  const watchTiersInEditForm = editAchmWatch("tiers");

  const openEditDialog = async (achmId: string) => {
    setFetchingAchm(true);
    try {
      if (achmId) {
        const fetchAchm = await fetchAchmById(achmId);

        if (fetchAchm && fetchAchm.data.data) {
          const doc: AchmFullDoc = fetchAchm.data.data;
          setFetchedDoc(doc);
          const tiers = (doc.tiers ?? []).map((tier) => ({
            tier: tier.tier,
            requiredAmount: tier.requiredAmount,
            requiredTask:
              typeof tier.requiredTask === "string"
                ? tier.requiredTask
                : (tier.requiredTask?.en ?? ""),
            rewardId: String(tier.rewardId),
          }));
          editAchmReset({
            taskKey: doc.taskKey,
            name: typeof doc.name === "string" ? doc.name : doc.name.en,
            requiredTask:
              typeof doc.requiredTask === "string"
                ? doc.requiredTask
                : doc.requiredTask.en,
            gameMode: doc.gameMode ? String(doc.gameMode) : "",
            tiers: tiers.length ? tiers : [emptyTier()],
          });
          editTierReplace(tiers.length ? tiers : [emptyTier()]);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingAchm(false);
    }
  };

  useEffect(() => {
    if (typeof watchGmInEditForm === "string" && watchGmInEditForm) {
      fetchGameMode(watchGmInEditForm);
    } else if (editDialog.status) {
      setGameMode(null);
    }
  }, [watchGmInEditForm]);

  useEffect(() => {
    if (editDialog.status && editDialog.actionType === "edit") {
      void refreshTierRewardNames(watchTiersInEditForm);
    }
  }, [watchTiersInEditForm, editDialog.status, editDialog.actionType]);

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editAchmReset();
      setGameMode(null);
      setTierRewardNames({});
      setFetchedDoc(null);
    }
  };

  const handleSaveAchm = async (data: EditAchmSchemaType) => {
    if (!editDialog.id) {
      toast.error("Achievement id not found!");
      return;
    }

    setAdding(true);
    try {
      const editRes = await editAchm(editDialog.id, data);

      if (editRes && editRes.status === 200) {
        toast.success(editRes.data.message);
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

  const handleDeleteAchm = async () => {
    if (!editDialog.id) {
      toast.error("Achievement id not found!");
      return;
    }

    setAdding(true);
    try {
      const delRes = await deleteAchm(editDialog.id);

      if (delRes && delRes.status === 200) {
        toast.success(delRes.data.message);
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
    if (editDialog && editDialog.status && editDialog.id) {
      switch (editDialog.actionType) {
        case "edit": {
          openEditDialog(editDialog.id);
          break;
        }
        case "delete": {
          break;
        }
      }
    }
  }, [editDialog]);

  const renderTierFields = (
    fields: { id: string }[],
    control: typeof addAchmControl,
    errors: typeof addAchmError,
    append: (value: ReturnType<typeof emptyTier>) => void,
    remove: (index: number) => void,
    disabled: boolean,
  ) => (
    <div className="mb-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold">Tiers</p>
        <button
          type="button"
          className="text-sm text-primary font-semibold flex items-center gap-1 cursor-pointer border border-slate-200 rounded-sm p-1 
          hover:bg-slate-100"
          onClick={() =>
            append({
              ...emptyTier(),
              tier: fields.length + 1,
            })
          }
          disabled={disabled}
        >
          <FiPlus />
          Add Tier
        </button>
      </div>
      {typeof errors.tiers?.message === "string" && (
        <p className="min-h-5 text-sm text-red-600">{errors.tiers.message}</p>
      )}
      <div className="flex flex-col gap-4 pr-1">
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="border border-slate-200 rounded-sm p-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-600">
                Tier #{index + 1}
              </p>
              {fields.length > 1 && (
                <button
                  type="button"
                  className="text-red-600 cursor-pointer"
                  onClick={() => remove(index)}
                  disabled={disabled}
                >
                  <FiTrash2 />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 mb-2">
              <div>
                <Controller
                  name={`tiers.${index}.tier`}
                  control={control}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="Tier"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={disabled}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {errors.tiers?.[index]?.tier?.message ?? ""}
                      </p>
                    </>
                  )}
                />
              </div>
              <div>
                <Controller
                  name={`tiers.${index}.requiredAmount`}
                  control={control}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="Required Amount"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={disabled}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {errors.tiers?.[index]?.requiredAmount?.message ?? ""}
                      </p>
                    </>
                  )}
                />
              </div>
            </div>
            <div className="mb-2">
              <Controller
                name={`tiers.${index}.requiredTask`}
                control={control}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Required Task"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={disabled}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {errors.tiers?.[index]?.requiredTask?.message ?? ""}
                    </p>
                    {fetchedDoc?.tiers?.[index]?.requiredTask &&
                      typeof fetchedDoc.tiers[index].requiredTask !==
                        "string" && (
                        <TranslationsBox
                          data={fetchedDoc.tiers[index].requiredTask}
                        />
                      )}
                  </>
                )}
              />
            </div>
            <div>
              <Controller
                name={`tiers.${index}.rewardId`}
                control={control}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Reward Id (GameData)"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={disabled}
                    />
                    {tierRewardNames[index] && (
                      <p className="text-xs">{tierRewardNames[index]}</p>
                    )}
                    <p className="min-h-5 text-sm text-red-600">
                      {errors.tiers?.[index]?.rewardId?.message ?? ""}
                    </p>
                  </>
                )}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col">
      {/* header */}
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{
          boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
        }}
      >
        <div>
          <p className="text-xl font-bold">Achievements</p>
          <p>Manage users achievements</p>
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

      {/* Achievement Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search Achievement.. */}
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search for achievement..."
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
            <span>Add Achievement</span>
          </button>
        </div>

        {/* Achievement Data grid */}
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
                rows={achms}
                rowCount={totalAchms}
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

        {/* Add Achievement dialog */}
        <MyDialog
          onClose={closeAddDialog}
          open={addDialog}
          headerText="Add Achievement"
        >
          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={addAchmSubmit(handleAddAchm)}
          >
            <div className="mb-3">
              <Controller
                name="taskKey"
                control={addAchmControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="add-task-key-label">Task Key</InputLabel>
                    <Select
                      name={name}
                      labelId="add-task-key-label"
                      id="add-task-key"
                      value={value}
                      label="Task Key"
                      onChange={onChange}
                      disabled={adding}
                    >
                      {AchievementTaskKeyOptions.map((opt) => (
                        <MenuItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {addAchmError.taskKey ? addAchmError.taskKey.message : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="name"
                control={addAchmControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Achievement Name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />

                    <p className="w-full min-h-5 text-sm text-red-600">
                      {addAchmError.name ? addAchmError.name.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="gameMode"
                control={addAchmControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Game mode Id"
                      variant="outlined"
                      name={name}
                      value={value ?? ""}
                      onChange={onChange}
                      disabled={adding}
                    />
                    {gameMode && <p className="text-xs">{gameMode}</p>}
                    <p className="min-h-5 text-sm text-red-600">
                      {addAchmError.gameMode
                        ? addAchmError.gameMode.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="requiredTask"
                control={addAchmControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Family Required Task"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addAchmError.requiredTask
                        ? addAchmError.requiredTask.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {renderTierFields(
              addTierFields,
              addAchmControl,
              addAchmError,
              addTierAppend,
              addTierRemove,
              adding,
            )}

            <div className="mb-7 flex gap-7">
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
                <div className="flex items-center gap-2">
                  {adding && (
                    <CircularProgress
                      size="20px"
                      sx={{
                        "&.MuiCircularProgress-root": {
                          animationDuration: "500ms",
                          color: "white",
                        },
                      }}
                    />
                  )}
                  {adding ? "Adding..." : "Add Achievement"}
                </div>
              </Button>
            </div>
          </form>
        </MyDialog>

        {/* Edit Achievement dialog */}
        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "edit"}
          headerText="Edit Achievement"
        >
          <div className="relative">
            {fetchingAchm && <BlockLoader />}

            <form
              className="w-lg p-7 bg-white rounded-sm shadow-md"
              onSubmit={editAchmSubmit(handleSaveAchm)}
            >
              <div className="mb-3">
                <Controller
                  name="taskKey"
                  control={editAchmControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="edit-task-key-label">Task Key</InputLabel>
                      <Select
                        name={name}
                        labelId="edit-task-key-label"
                        id="edit-task-key"
                        value={value ?? ""}
                        label="Task Key"
                        onChange={onChange}
                        disabled={adding}
                      >
                        {AchievementTaskKeyOptions.map((opt) => (
                          <MenuItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </MenuItem>
                        ))}
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {editAchmError.taskKey
                          ? editAchmError.taskKey.message
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="name"
                  control={editAchmControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Achievement Name"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />

                      <p className="w-full text-sm text-red-600">
                        {editAchmError.name ? editAchmError.name.message : ""}
                      </p>

                      <TranslationsBox
                        data={fetchedDoc ? fetchedDoc.name : null}
                      />
                    </>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="gameMode"
                  control={editAchmControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Game mode Id"
                        variant="outlined"
                        name={name}
                        value={value ?? ""}
                        onChange={onChange}
                        disabled={adding}
                      />
                      {gameMode && <p className="text-xs">{gameMode}</p>}
                      <p className="min-h-5 text-sm text-red-600">
                        {editAchmError.gameMode
                          ? editAchmError.gameMode.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="requiredTask"
                  control={editAchmControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Family Required Task"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editAchmError.requiredTask
                          ? editAchmError.requiredTask.message
                          : ""}
                      </p>
                      <TranslationsBox
                        data={fetchedDoc ? fetchedDoc.requiredTask : null}
                      />
                    </>
                  )}
                />
              </div>

              {renderTierFields(
                editTierFields,
                editAchmControl as typeof addAchmControl,
                editAchmError as typeof addAchmError,
                editTierAppend,
                editTierRemove,
                adding,
              )}

              <div className="mb-7 flex gap-7">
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
                  <div className="flex items-center gap-2">
                    {adding && (
                      <CircularProgress
                        size="20px"
                        sx={{
                          "&.MuiCircularProgress-root": {
                            animationDuration: "500ms",
                            color: "white",
                          },
                        }}
                      />
                    )}
                    {adding ? "Saving..." : "Save Achievement"}
                  </div>
                </Button>
              </div>
            </form>
          </div>
        </MyDialog>

        {/* Delete Achievement confirmation */}
        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "delete"}
          headerText="Delete Achievement"
        >
          <div className="w-lg p-7">
            <p className="mb-4 text-lg font-semibold">Are you sure?</p>
            <p className="mb-7 text-sm text-red-600">
              <span className="font-semibold mr-2">Note:</span> This action is
              irreversible. If users have achieved this achievement then it
              might break the game.
            </p>

            <div className=" flex gap-7">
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
                onClick={handleDeleteAchm}
              >
                <div className="flex items-center gap-2">
                  {adding && (
                    <CircularProgress
                      size="20px"
                      sx={{
                        "&.MuiCircularProgress-root": {
                          animationDuration: "500ms",
                          color: "white",
                        },
                      }}
                    />
                  )}
                  {adding ? "Deleting..." : "Delete Achievement"}
                </div>
              </Button>
            </div>
          </div>
        </MyDialog>
      </div>
    </div>
  );
};

export default Achievement;
