import MenuItem from "@mui/material/MenuItem";
import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import CircularProgress from "@mui/material/CircularProgress";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import type {
  PlayerLevelDoc,
  PlayerLevelFullDoc,
} from "../features/playerlevel/playerLevel.type";
import {
  addLevel,
  deleteLevel,
  editLevel,
  fetchLevelById,
  searchLevels,
} from "../features/playerlevel/services/playerLevel.service";
import {
  AddLevelSchema,
  EditLevelSchema,
  type AddLevelSchemaType,
} from "../features/playerlevel/schemas/playerLevel.schema";
import { PaginationOption } from "../components/common/Constants";
import { searchGameDataDocs } from "../features/game-data/services/game-data.service";
import TranslationsBox from "../components/ui/TranslationsBox";

const PlayerLevel = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingLevel, setFetchingLevel] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalLevels, setTotalLevels] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [levels, setLevel] = useState<PlayerLevelDoc[]>([]);
  const [reward, setReward] = useState<string | null>(null);
  const [addDialog, setAddDialog] = useState(false);
  const [fetchedDoc, setFetchedDoc] = useState<PlayerLevelFullDoc | null>(null);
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
      field: "level",
      headerName: "Level",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    // {
    //   field: "xpToLevel",
    //   headerName: "XP to Level",
    //   type: "number",
    //   headerAlign: "left",
    //   align: "left",
    //   width: 130,
    // },
    {
      field: "displayName",
      headerName: "Display Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "rewardId",
      headerName: "Reward id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "rewardName",
      headerName: "Reward Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "quantity",
      headerName: "Quantity",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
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
      field: "status",
      headerName: "Level status",
      type: "number",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {value === 0 && (
            <p className="text-slate-500 font-semibold">Not Active</p>
          )}

          {value === 1 && (
            <p className="text-green-600 font-semibold">Active</p>
          )}

          {value === 2 && (
            <p className="text-orange-600 font-semibold">Deleted</p>
          )}
        </>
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
      renderCell: (params) => {
        return <ActionButtons rowId={params.row.id} method={setEditDialog} />;
      },
    },
  ];

  const searchLevel = async (text: string = "") => {
    setLoading(true);
    try {
      const getAllLevelRes = await searchLevels(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      setTotalLevels(getAllLevelRes.data.total);
      setLevel(getAllLevelRes.data.data);
    } catch (error: any) {
      setLevel([]);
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

  const handleLevelSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchLevel(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchLevel(searchText);
  };

  useEffect(() => {
    handleLevelSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>
  let {
    control: addLevelControl,
    handleSubmit: addLevelSubmit,
    watch: addLevelWatch,
    reset: addLevelReset,
    formState: { errors: addLevelError },
  } = useForm({
    resolver: zodResolver(AddLevelSchema),
    defaultValues: {
      level: 0,
      xpToLevel: 0,
      displayName: "",
      rewardId: "",
    },
  });

  const watchRewardInAddForm = addLevelWatch("rewardId");

  const fetchLevelReward = async (rewardId: string) => {
    if (rewardId) {
      try {
        const fetchReward = await searchGameDataDocs({
          text: rewardId,
          limit: 10,
          page: 0,
        });

        if (fetchReward?.data.data[0]) {
          setReward(fetchReward.data.data[0].assetName ?? null);
        } else {
          setReward(null);
        }
      } catch {
        setReward(null);
      }
    } else {
      setReward(null);
    }
  };

  useEffect(() => {
    fetchLevelReward(watchRewardInAddForm);
  }, [watchRewardInAddForm]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addLevelReset();
      setReward(null);
    }
  };

  const handleAddLevel = async (data: AddLevelSchemaType) => {
    setAdding(true);
    try {
      const addLevelRes = await addLevel(data);

      if (addLevelRes && addLevelRes.status === 201) {
        toast.success(addLevelRes.data.message);
        handleLevelSearch(searchText);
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
    control: editLevelControl,
    handleSubmit: editLevelSubmit,
    reset: editLevelReset,
    watch: editLevelWatch,
    setValue: editLevelSetVal,
    formState: { errors: editLevelError },
  } = useForm({
    resolver: zodResolver(EditLevelSchema),
    defaultValues: {
      level: 0,
      xpToLevel: 0,
      displayName: "",
      rewardId: "",
      status: 0,
    },
  });

  const watchRewardInEditForm = editLevelWatch("rewardId");

  const openEditDialog = async (levelId: string) => {
    setFetchingLevel(true);
    try {
      if (levelId) {
        const fetchLevel = await fetchLevelById(levelId);

        if (fetchLevel && fetchLevel.data.data) {
          const doc: PlayerLevelFullDoc = fetchLevel.data.data;
          setFetchedDoc(doc);

          editLevelSetVal("level", doc.level);
          editLevelSetVal("xpToLevel", doc.xpToLevel);
          editLevelSetVal(
            "displayName",
            typeof doc.displayName === "string"
              ? doc.displayName
              : doc.displayName.en,
          );
          editLevelSetVal("rewardId", String(doc.rewardId));
          editLevelSetVal("status", doc.status);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingLevel(false);
    }
  };

  useEffect(() => {
    if (watchRewardInEditForm) fetchLevelReward(watchRewardInEditForm);
  }, [watchRewardInEditForm]);

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editLevelReset();
      setReward(null);
    }
  };

  const handleSaveLevel = async (data: any) => {
    if (!editDialog.id) {
      toast.error("Level id not found!");
      return;
    }

    setAdding(true);
    try {
      const editLevelRes = await editLevel(editDialog.id, data);

      if (editLevelRes && editLevelRes.status === 200) {
        toast.success(editLevelRes.data.message);
        handleLevelSearch(searchText);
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

  const handleDeleteLevel = async () => {
    if (!editDialog.id) {
      toast.error("Level id not found!");
      return;
    }

    setAdding(true);
    try {
      const delLevelRes = await deleteLevel(editDialog.id);

      if (delLevelRes && delLevelRes.status === 200) {
        toast.success(delLevelRes.data.message);
        handleLevelSearch(searchText);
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
          <p className="text-xl font-bold">Player Levels</p>
          <p>Manage your player levels</p>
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

      {/* Player level Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search level.. */}
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search for level..."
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
            <span>Add Level</span>
          </button>
        </div>

        {/* Player level Data grid */}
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
                rows={levels}
                rowCount={totalLevels}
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

        {/* Add Level dialog */}
        <MyDialog
          onClose={closeAddDialog}
          open={addDialog}
          headerText="Add Mode"
        >
          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={addLevelSubmit(handleAddLevel)}
          >
            {/* Level no. */}
            <div className="mb-3">
              <Controller
                name="level"
                control={addLevelControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Level"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addLevelError.level ? addLevelError.level.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* XP to level */}
            <div className="mb-3">
              <Controller
                name="xpToLevel"
                control={addLevelControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="XP to level"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addLevelError.xpToLevel
                        ? addLevelError.xpToLevel.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Display Name */}
            <div className="mb-3">
              <Controller
                name="displayName"
                control={addLevelControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Display Name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addLevelError.displayName
                        ? addLevelError.displayName.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Reward Id */}
            <div className="mb-3">
              <Controller
                name="rewardId"
                control={addLevelControl}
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
                      disabled={adding}
                    />
                    {reward && <p className="text-xs">{reward}</p>}
                    <p className="min-h-5 text-sm text-red-600">
                      {addLevelError.rewardId
                        ? addLevelError.rewardId.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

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
                  {adding ? "Adding..." : "Add Level"}
                </div>
              </Button>
            </div>
          </form>
        </MyDialog>

        {/* Edit Level dialog */}
        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "edit"}
          headerText="Edit Mode"
        >
          <div className="relative">
            {fetchingLevel && <BlockLoader />}

            <form
              className="w-lg p-7 bg-white rounded-sm shadow-md"
              onSubmit={editLevelSubmit(handleSaveLevel)}
            >
              {/* Level no. */}
              <div className="mb-3">
                <Controller
                  name="level"
                  control={editLevelControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="Level"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editLevelError.level
                          ? editLevelError.level.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* XP to level */}
              <div className="mb-3">
                <Controller
                  name="xpToLevel"
                  control={editLevelControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="XP to level"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editLevelError.xpToLevel
                          ? editLevelError.xpToLevel.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Display Name */}
              <div className="mb-3">
                <Controller
                  name="displayName"
                  control={editLevelControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Display Name"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="text-sm text-red-600">
                        {editLevelError.displayName
                          ? editLevelError.displayName.message
                          : ""}
                      </p>
                      <TranslationsBox
                        data={fetchedDoc ? fetchedDoc.displayName : null}
                      />
                    </>
                  )}
                />
              </div>

              {/* Reward Id */}
              <div className="mb-3">
                <Controller
                  name="rewardId"
                  control={editLevelControl}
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
                        disabled={adding}
                      />
                      {reward && <p className="text-xs">{reward}</p>}
                      <p className="min-h-5 text-sm text-red-600">
                        {editLevelError.rewardId
                          ? editLevelError.rewardId.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Status */}
              <div className="mb-3">
                <Controller
                  name="status"
                  control={editLevelControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="mode-status-select-label">
                        Level Status
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="mode-status-select-label"
                        id="mode-status-select"
                        value={value}
                        label="Level Status"
                        onChange={onChange}
                        disabled={adding}
                      >
                        <MenuItem value={0}>
                          <p className="text-slate-500 font-semibold">
                            Not Active
                          </p>
                        </MenuItem>
                        <MenuItem value={1}>
                          <p className="text-green-600 font-semibold">Active</p>
                        </MenuItem>

                        <MenuItem value={2}>
                          <p className="text-orange-600 font-semibold">
                            Deleted
                          </p>
                        </MenuItem>
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {editLevelError.status
                          ? editLevelError.status.message
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>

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
                    {adding ? "Saving..." : "Save Level"}
                  </div>
                </Button>
              </div>
            </form>
          </div>
        </MyDialog>

        {/* Delete level confirmation */}
        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "delete"}
          headerText="Delete Level"
        >
          <div className="w-lg p-7">
            <p className="mb-7 text-lg font-semibold">Are you sure?</p>

            {/* Action buttons */}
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
                onClick={handleDeleteLevel}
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
                  {adding ? "Deleting..." : "Delete Level"}
                </div>
              </Button>
            </div>
          </div>
        </MyDialog>
      </div>
    </div>
  );
};

export default PlayerLevel;
