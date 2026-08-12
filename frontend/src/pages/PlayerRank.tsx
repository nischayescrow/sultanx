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
import { PaginationOption } from "../components/common/Constants";
import { searchGameDataDocs } from "../features/game-data/services/game-data.service";
import {
  addRank,
  deleteRank,
  editRank,
  fetchRankById,
  searchRanks,
} from "../features/playerrank/services/playerrank.service";
import {
  AddRankSchema,
  EditRankSchema,
  type AddRankSchemaType,
} from "../features/playerrank/schemas/playerrank.schema";
import TranslationsBox from "../components/ui/TranslationsBox";
import type {
  PlayerRankDoc,
  PlayerRankFullDoc,
} from "../features/playerrank/playerrank.type";

const PlayerRank = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalRanks, setTotalRanks] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [ranks, setRanks] = useState<PlayerRankDoc[]>([]);
  const [reward, setReward] = useState<string | null>(null);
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
  const [fetchedDoc, setFetchedDoc] = useState<PlayerRankFullDoc | null>(null);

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
      field: "rank",
      headerName: "Rank",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "xpToRank",
      headerName: "XP to Rank",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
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
      field: "status",
      headerName: "Rank status",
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

  const searchRank = async (text: string = "") => {
    setLoading(true);
    try {
      const getAllRes = await searchRanks(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      setTotalRanks(getAllRes.data.total);
      setRanks(getAllRes.data.data);
    } catch (error: any) {
      setRanks([]);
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
      await searchRank(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchRank(searchText);
  };

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>
  let {
    control: addRankControl,
    handleSubmit: addRankSubmit,
    watch: addRankWatch,
    reset: addRankReset,
    formState: { errors: addRankError },
  } = useForm({
    resolver: zodResolver(AddRankSchema),
    defaultValues: {
      rank: 0,
      xpToRank: 0,
      displayName: "",
      rewardId: "",
    },
  });

  const watchRewardInAddForm = addRankWatch("rewardId");

  const fetchReward = async (rewardId: string) => {
    if (rewardId) {
      try {
        const fetchRewardRes = await searchGameDataDocs({
          text: rewardId,
          limit: 10,
          page: 0,
        });

        if (fetchRewardRes?.data.data[0]) {
          setReward(fetchRewardRes.data.data[0].assetName ?? null);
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
    fetchReward(watchRewardInAddForm);
  }, [watchRewardInAddForm]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addRankReset();
      setReward(null);
    }
  };

  const handleAddRank = async (data: AddRankSchemaType) => {
    setAdding(true);
    try {
      const addLevelRes = await addRank(data);

      if (addLevelRes && addLevelRes.status === 201) {
        toast.success(addLevelRes.data.message);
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
    control: editRankControl,
    handleSubmit: editRankSubmit,
    reset: editRankReset,
    watch: editRankWatch,
    setValue: editRankSetVal,
    formState: { errors: editRankError },
  } = useForm({
    resolver: zodResolver(EditRankSchema),
    defaultValues: {
      rank: 0,
      xpToRank: 0,
      displayName: "",
      rewardId: "",
      status: 0,
    },
  });

  const watchRewardInEditForm = editRankWatch("rewardId");

  const openEditDialog = async (rankId: string) => {
    setFetching(true);
    try {
      if (rankId) {
        const fetchRank = await fetchRankById(rankId);

        if (fetchRank && fetchRank.data.data) {
          const doc: PlayerRankFullDoc = fetchRank.data.data;
          setFetchedDoc(doc);
          editRankSetVal("rank", doc.rank);
          editRankSetVal("xpToRank", doc.xpToRank);
          editRankSetVal(
            "displayName",
            typeof doc.displayName === "string"
              ? doc.displayName
              : doc.displayName.en,
          );
          editRankSetVal("rewardId", String(doc.rewardId));
          editRankSetVal("status", doc.status);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (watchRewardInEditForm) fetchReward(watchRewardInEditForm);
  }, [watchRewardInEditForm]);

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editRankReset();
      setReward(null);
    }
  };

  const handleSaveRank = async (data: any) => {
    if (!editDialog.id) {
      toast.error("Rank id not found!");
      return;
    }

    setAdding(true);
    try {
      const editRankRes = await editRank(editDialog.id, data);

      if (editRankRes && editRankRes.status === 200) {
        toast.success(editRankRes.data.message);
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

  const handleDeleteRank = async () => {
    if (!editDialog.id) {
      toast.error("Rank id not found!");
      return;
    }

    setAdding(true);
    try {
      const delRankRes = await deleteRank(editDialog.id);

      if (delRankRes && delRankRes.status === 200) {
        toast.success(delRankRes.data.message);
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
          <p className="text-xl font-bold">Player Ranks</p>
          <p>Manage your player ranks</p>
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

      {/* Player Rank Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search Rank.. */}
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search for rank..."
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
            <span>Add Rank</span>
          </button>
        </div>

        {/* Player rank Data grid */}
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
                rows={ranks}
                rowCount={totalRanks}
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

        {/* Add Rank dialog */}
        <MyDialog
          onClose={closeAddDialog}
          open={addDialog}
          headerText="Add Rank"
        >
          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={addRankSubmit(handleAddRank)}
          >
            {/* Rank no. */}
            <div className="mb-3">
              <Controller
                name="rank"
                control={addRankControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Rank"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addRankError.rank ? addRankError.rank.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* XP to Rank */}
            <div className="mb-3">
              <Controller
                name="xpToRank"
                control={addRankControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="XP to Rank"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addRankError.xpToRank
                        ? addRankError.xpToRank.message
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
                control={addRankControl}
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
                      {addRankError.displayName
                        ? addRankError.displayName.message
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
                control={addRankControl}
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
                      {addRankError.rewardId
                        ? addRankError.rewardId.message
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
                  {adding ? "Adding..." : "Add Rank"}
                </div>
              </Button>
            </div>
          </form>
        </MyDialog>

        {/* Edit Rank dialog */}
        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "edit"}
          headerText="Edit Rank"
        >
          <div className="relative">
            {fetching && <BlockLoader />}

            <form
              className="w-lg p-7 bg-white rounded-sm shadow-md"
              onSubmit={editRankSubmit(handleSaveRank)}
            >
              {/* Rank no. */}
              <div className="mb-3">
                <Controller
                  name="rank"
                  control={editRankControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="Rank"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editRankError.rank ? editRankError.rank.message : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* XP to Rank */}
              <div className="mb-3">
                <Controller
                  name="xpToRank"
                  control={editRankControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="XP to Rank"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editRankError.xpToRank
                          ? editRankError.xpToRank.message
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
                  control={editRankControl}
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
                        {editRankError.displayName
                          ? editRankError.displayName.message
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
                  control={editRankControl}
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
                        {editRankError.rewardId
                          ? editRankError.rewardId.message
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
                  control={editRankControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="rank-status-select-label">
                        Rank Status
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="rank-status-select-label"
                        id="rank-status-select"
                        value={value}
                        label="Rank Status"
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
                        {editRankError.status
                          ? editRankError.status.message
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
                    {adding ? "Saving..." : "Save Rank"}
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
          headerText="Delete Rank"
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
                onClick={handleDeleteRank}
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
                  {adding ? "Deleting..." : "Delete Rank"}
                </div>
              </Button>
            </div>
          </div>
        </MyDialog>
      </div>
    </div>
  );
};

export default PlayerRank;
