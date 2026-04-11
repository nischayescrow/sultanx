import MenuItem from "@mui/material/MenuItem";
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
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import type { DailyRewardDoc } from "../features/daily-reward/daily-reward.type";
import {
  addReward,
  deleteReward,
  editReward,
  fetchRewardById,
  searchRewards,
} from "../features/daily-reward/services/daily-reward.service";
import {
  AddRewardSchema,
  EditRewardSchema,
  type AddRewardSchemaType,
} from "../features/daily-reward/schemas/daily-reward.schema";
import Switch from "@mui/material/Switch";

const DailyReward = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingLevel, setFetchingLevel] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalDailyRewards, setTotalDailyRewards] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [dialyRewards, setDialyRewards] = useState<DailyRewardDoc[]>([]);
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
      field: "day",
      headerName: "Day",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "reward_type",
      headerName: "Reward type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "amount",
      headerName: "Amount",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "isSpecial",
      headerName: "Is Special",
      type: "boolean",
      headerAlign: "center",
      align: "center",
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
  const searchReward = async (text: string = "") => {
    setLoading(true);
    const getRes = await searchRewards(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    console.log("getRes: ", getRes);

    if (getRes) {
      setTotalDailyRewards(getRes.data.total);
      setDialyRewards(getRes.data.data);
    } else {
      setDialyRewards([]);
    }
  };

  const handleRewardSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchReward(text);
    }, 500);
  };

  useEffect(() => {
    handleRewardSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>
  let {
    control: addRewardControl,
    handleSubmit: addRewardSubmit,
    reset: addRewardReset,
    formState: { errors: addRewardError },
  } = useForm({
    resolver: zodResolver(AddRewardSchema),
    defaultValues: {
      day: 1,
      reward_type: "",
      amount: 1,
      isSpecial: false,
    },
  });

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addRewardReset();
    }
  };

  const handleAddReward = async (data: AddRewardSchemaType) => {
    console.log(data);
    setAdding(true);
    const addLevelRes = await addReward(data);
    setTimeout(() => {
      setAdding(false);

      console.log(addLevelRes);

      if (addLevelRes && addLevelRes.status === 201) {
        toast.success(addLevelRes.data.message);
        handleRewardSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  // <==================== Edit Mode ====================>
  let {
    control: editRewardControl,
    handleSubmit: editRewardSubmit,
    reset: editRewardReset,
    setValue: editRewardSetVal,
    formState: { errors: editRewardError },
  } = useForm({
    resolver: zodResolver(EditRewardSchema),
    defaultValues: {
      day: 1,
      reward_type: "",
      amount: 1,
      isSpecial: false,
    },
  });

  const openEditDialog = async (level_id: string) => {
    console.log("level_id: ", level_id);
    setFetchingLevel(true);
    if (level_id) {
      const fetchReward = await fetchRewardById(level_id);

      console.log("fetchReward: ", fetchReward);
      if (fetchReward && fetchReward.data.data) {
        editRewardSetVal("day", fetchReward.data.data.day);
        editRewardSetVal("amount", fetchReward.data.data.amount);
        editRewardSetVal("reward_type", fetchReward.data.data.reward_type);
        editRewardSetVal("isSpecial", fetchReward.data.data.isSpecial);
      }
    }
    setFetchingLevel(false);
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editRewardReset();
    }
  };

  const handleSaveReward = async (data: any) => {
    if (!editDialog.id) {
      toast.error("Rreward id do not found!");
      throw new Error("Rreward id do not found!");
    }

    console.log(data);
    setAdding(true);
    const editLevelRes = await editReward(editDialog.id, data);
    setAdding(false);

    console.log(editLevelRes);

    if (editLevelRes && editLevelRes.status === 200) {
      toast.success(editLevelRes.data.message);
      handleRewardSearch(searchText);
      closeEditDialog();
    }
  };

  // <==================== Delete Reward ====================>
  const handleDeleteReward = async () => {
    if (!editDialog.id) {
      toast.error("Reward id do not found!");
      throw new Error("Reward id do not found!");
    }

    setAdding(true);
    const delRes = await deleteReward(editDialog.id);
    setAdding(false);

    console.log(delRes);

    if (delRes && delRes.status === 200) {
      toast.success(delRes.data.message);
      handleRewardSearch(searchText);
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
          <p className="text-xl font-bold">Daily rewards</p>
          <p>Manage your rewards</p>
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
            <span>Add Level</span>
          </button>
        </div>
      </div>

      {/* Player level Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search level.. */}
        <div className="relative m-4 ms-0">
          <input
            type="text"
            value={searchText}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setSearchText(event.target.value)
            }
            className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
            placeholder="Search for level..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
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
                rows={dialyRewards}
                rowCount={totalDailyRewards}
                columns={columns}
                paginationMode="server"
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                pageSizeOptions={[5, 10]}
                disableRowSelectionOnClick
                checkboxSelection
                sx={{ border: 0 }}
              />
            </Paper>
          )}
        </div>
      </div>

      {/* Add Reward dialog */}
      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Reward"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addRewardSubmit(handleAddReward)}
        >
          {/* Reward Day */}
          <div className="mb-3">
            <Controller
              name="day"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Day"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={(ele) => onChange(Number(ele.target.value))}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.day ? addRewardError.day.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Reward type */}
          <div className="mb-3">
            <Controller
              name="reward_type"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Reward type"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.reward_type
                      ? addRewardError.reward_type.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Amount */}
          <div className="mb-3">
            <Controller
              name="amount"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Amount"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={(ele) => onChange(Number(ele.target.value))}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.day ? addRewardError.day.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Is Special */}
          <div className="mb-5 flex items-center gap-3">
            <p className="">Is Special:</p>
            <Controller
              name="isSpecial"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <Switch
                    checked={value ? true : false}
                    name={name}
                    onChange={onChange}
                    slotProps={{ input: { "aria-label": "controlled" } }}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.isSpecial
                      ? addRewardError.isSpecial.message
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
                {adding ? "Adding..." : "Add Reward"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit Reward dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Reward"
      >
        <div className="relative">
          {fetchingLevel && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editRewardSubmit(handleSaveReward)}
          >
            {/* Reward Day */}
            <div className="mb-3">
              <Controller
                name="day"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Day"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.day ? editRewardError.day.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Reward type */}
            <div className="mb-3">
              <Controller
                name="reward_type"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Reward type"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.reward_type
                        ? editRewardError.reward_type.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Amount */}
            <div className="mb-3">
              <Controller
                name="amount"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Amount"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={(ele) => onChange(Number(ele.target.value))}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.day ? editRewardError.day.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Is Special */}
            <div className="mb-5 flex items-center gap-3">
              <p className="">Is Special:</p>
              <Controller
                name="isSpecial"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <Switch
                      checked={value ? true : false}
                      name={name}
                      onChange={onChange}
                      slotProps={{ input: { "aria-label": "controlled" } }}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.isSpecial
                        ? editRewardError.isSpecial.message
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

      {/* Delete Reward confirmation */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Reward"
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
              onClick={handleDeleteReward}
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
                {adding ? "Deleting..." : "Delete Reward"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default DailyReward;
