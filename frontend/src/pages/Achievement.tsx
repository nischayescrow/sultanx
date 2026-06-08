import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import { LuFilter } from "react-icons/lu";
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
  EditAchmSchema,
  type AddAchmSchemaType,
  type EditAchmSchemaType,
} from "../features/achievement/schemas/achievement.schema";
import { searchModes } from "../features/gamemode/services/gameMode.service";
import { searchRewardDocs } from "../features/reward/services/reward.service";
import type { AchmDocType } from "../features/achievement/achievement.type";
import TranslationsBox from "../components/ui/TranslationsBox";

const Achievement = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingAchm, setFetchingAchm] = useState(false);
  const [gameMode, setGameMode] = useState<string | null>();
  const [reward, setReward] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");

  const [totalAchms, setTotalAchms] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [achms, setAchms] = useState<AchmDocType[]>([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<AchmDocType | null>(null);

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
      field: "name",
      headerName: "Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 200,
    },
    {
      field: "game_mode",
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
      width: 210,
    },
    {
      field: "requiredAmount",
      headerName: "Required Amount",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 150,
    },
    {
      field: "reward_id",
      headerName: "Reward Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "reward_name",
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

  // <==================== GetAllUsers OR SearchUser ====================>
  const searchAchievement = async (text: string = "") => {
    try {
      setLoading(true);
      const getAllRes = await searchAchms(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      console.log("getAllRes: ", getAllRes);

      if (getAllRes) {
        setTotalAchms(getAllRes.data.total);
        setAchms(getAllRes.data.data);
      } else {
        setAchms([]);
      }
    } catch (error) {
      console.log(error);
      throw error;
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

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText]);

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
      name: "",
      requiredTask: "",
      requiredAmount: "",
      reward_id: "",
    },
  });

  const watchGmInAddForm = addAchmWatch("game_mode");
  const watchRwdInAddForm = addAchmWatch("reward_id");

  const fetchReward = async (reward_id: string) => {
    console.log("reward_id: ", reward_id);

    if (reward_id) {
      const fetchReward = await searchRewardDocs(reward_id, 10, 0);

      if (fetchReward?.data.data[0]) {
        setReward(
          fetchReward?.data.data[0].item_name ??
            fetchReward?.data.data[0].currency_name,
        );
      }
    }
  };

  const fetchGameMode = async (mode_id: string) => {
    if (mode_id) {
      const fetchMode = await searchModes(mode_id, 10, 0);

      if (fetchMode?.data.data[0]) {
        setGameMode(fetchMode?.data.data[0].name);
      }
    }
  };

  useEffect(() => {
    if (watchGmInAddForm) fetchGameMode(watchGmInAddForm);
  }, [watchGmInAddForm]);

  useEffect(() => {
    if (watchRwdInAddForm) fetchReward(watchRwdInAddForm);
  }, [watchRwdInAddForm]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addAchmReset();
      setGameMode(null);
      setReward(null);
    }
  };

  const handleAddAchm = async (data: AddAchmSchemaType) => {
    console.log(data);
    setAdding(true);
    const addRes = await addAchm(data);
    setTimeout(() => {
      setAdding(false);

      console.log(addRes);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
        handleSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  // <==================== Edit Mode ====================>
  let {
    control: editAchmControl,
    handleSubmit: editAchmSubmit,
    reset: editAchmReset,
    watch: editAchmWatch,
    setValue: editAchmSetVal,
    formState: { errors: editAchmError },
  } = useForm({
    resolver: zodResolver(EditAchmSchema),
    defaultValues: {
      name: "",
      game_mode: "",
      requiredTask: "",
      requiredAmount: "",
      reward_id: "",
    },
  });

  const watchGmInEditForm = editAchmWatch("game_mode");
  const watchRwdInEditForm = editAchmWatch("reward_id");

  const openEditDialog = async (level_id: string) => {
    console.log("level_id: ", level_id);
    setFetchingAchm(true);
    if (level_id) {
      const fetchAchm = await fetchAchmById(level_id);

      console.log("fetchAchm: ", fetchAchm);
      if (fetchAchm && fetchAchm.data.data) {
        setFetchedDoc(fetchAchm.data.data);
        editAchmSetVal("name", fetchAchm.data.data.name.en);
        editAchmSetVal("game_mode", fetchAchm.data.data.game_mode);
        editAchmSetVal("requiredTask", fetchAchm.data.data.requiredTask.en);
        editAchmSetVal("requiredAmount", fetchAchm.data.data.requiredAmount);
        editAchmSetVal("reward_id", fetchAchm.data.data.reward_id);
      }
    }
    setFetchingAchm(false);
  };

  useEffect(() => {
    console.log(watchGmInEditForm);
    if (watchGmInEditForm) fetchGameMode(watchGmInEditForm);
  }, [watchGmInEditForm]);

  useEffect(() => {
    if (watchRwdInEditForm) fetchReward(watchRwdInEditForm);
  }, [watchRwdInEditForm]);

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editAchmReset();
      setGameMode(null);
      setReward(null);
      setFetchedDoc(null);
    }
  };

  const handleSaveAchm = async (data: EditAchmSchemaType) => {
    if (!editDialog.id) {
      toast.error("Achievement id do not found!");
      throw new Error("Achievement id do not found!");
    }

    // console.log(data);

    setAdding(true);
    const editRes = await editAchm(editDialog.id, data);
    setAdding(false);

    // console.log(editRes);

    if (editRes && editRes.status === 200) {
      toast.success(editRes.data.message);
      handleSearch(searchText);
      closeEditDialog();
    }
  };

  // <==================== Delete user ====================>
  const handleDeleteAchm = async () => {
    if (!editDialog.id) {
      toast.error("Achiement id do not found!");
      throw new Error("Achiement id do not found!");
    }

    setAdding(true);
    const delRes = await deleteAchm(editDialog.id);
    setAdding(false);

    console.log(delRes);

    if (delRes && delRes.status === 200) {
      toast.success(delRes.data.message);
      handleSearch(searchText);
      closeEditDialog();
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
          <p className="text-xl font-bold">Achievements</p>
          <p>Manage users achievements</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
          >
            <LuFilter />
            <span>Filter</span>
          </button>
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
          >
            <span>Import</span>
          </button>
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Add Achievement</span>
          </button>
        </div>
      </div>

      {/* Achievement Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search Achievement.. */}
        <div className="relative m-4 ms-0">
          <input
            type="text"
            value={searchText}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setSearchText(event.target.value)
            }
            className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
            placeholder="Search for achievement..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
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
            {/* Name */}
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

            {/* Game mode Id */}
            <div className="mb-3">
              <Controller
                name="game_mode"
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
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    {gameMode && <p className="text-xs">{gameMode}</p>}
                    <p className="min-h-5 text-sm text-red-600">
                      {addAchmError.game_mode
                        ? addAchmError.game_mode.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Required Task */}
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
                      label="Required Task"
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

            {/* Required Amount */}
            <div className="mb-3">
              <Controller
                name="requiredAmount"
                control={addAchmControl}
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
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addAchmError.requiredAmount
                        ? addAchmError.requiredAmount.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Reward Id */}
            <div className="mb-3">
              <Controller
                name="reward_id"
                control={addAchmControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Reward Id"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    {reward && <p className="text-xs">{reward}</p>}
                    <p className="min-h-5 text-sm text-red-600">
                      {addAchmError.reward_id
                        ? addAchmError.reward_id.message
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
                  {adding ? "Adding..." : "Add Achievement"}
                </div>
              </Button>
            </div>
          </form>
        </MyDialog>

        {/* Edit Level dialog */}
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
              {/* Name */}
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

              {/* Game mode Id */}
              <div className="mb-3">
                <Controller
                  name="game_mode"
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
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      {gameMode && <p className="text-xs">{gameMode}</p>}
                      <p className="min-h-5 text-sm text-red-600">
                        {editAchmError.game_mode
                          ? editAchmError.game_mode.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Required Task */}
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
                        label="Required Task"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="text-sm text-red-600">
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

              {/* Required Amount */}
              <div className="mb-3">
                <Controller
                  name="requiredAmount"
                  control={editAchmControl}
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
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {editAchmError.requiredAmount
                          ? editAchmError.requiredAmount.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Reward Id */}
              <div className="mb-3">
                <Controller
                  name="reward_id"
                  control={editAchmControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Reward Id"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      {reward && <p className="text-xs">{reward}</p>}
                      <p className="min-h-5 text-sm text-red-600">
                        {editAchmError.reward_id
                          ? editAchmError.reward_id.message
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

        {/* Delete Achievement confirmation */}
        <MyDialog
          onClose={closeEditDialog}
          open={editDialog.status && editDialog.actionType === "delete"}
          headerText="Delete Achievement"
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
