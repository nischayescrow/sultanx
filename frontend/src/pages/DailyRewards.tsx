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
  type RewardDaySchemaType,
} from "../features/daily-reward/schemas/daily-reward.schema";
import Switch from "@mui/material/Switch";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { FaTrash } from "react-icons/fa";
import { FormateDate, FormateDateFull } from "../utils/helperFunctions";
import dayjs from "dayjs";

const DailyReward = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingReward, setFetchingReward] = useState(false);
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
      field: "displayName",
      headerName: "Cycle Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "isActive",
      headerName: "Status",
      width: 100,
      renderCell: ({ value }) => (
        <>
          {value && <p className="text-green-600 font-semibold">Active</p>}
          {!value && <p className="text-red-600 font-semibold">Not Active</p>}
        </>
      ),
    },
    {
      field: "startDate",
      headerName: "Start Date",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 120,
      renderCell: (params) => `${FormateDate(params.value)}`,
    },
    {
      field: "endDate",
      headerName: "End Date",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 120,
      renderCell: (params) => `${FormateDate(params.value)}`,
    },

    {
      field: "rewards",
      headerName: "Rewards",
      width: 150,
      headerAlign: "center",
      align: "center",
      renderCell: (params) => (
        <Button
          variant="contained"
          type="button"
          disableRipple
          sx={{ textTransform: "none" }}
          onClick={() => {
            setEditDialog({
              status: true,
              actionType: "edit",
              id: String(params.id),
            });
          }}
        >
          View Rewards
        </Button>
      ),
    },
    {
      field: "createdAt",
      headerName: "Created At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) => `${FormateDateFull(params.value)}`,
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) => `${FormateDateFull(params.value)}`,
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
        return (
          <button
            className="w-full h-full text-red-600 cursor-pointer flex items-center justify-center text-lg"
            onClick={() => {
              setEditDialog({
                status: true,
                actionType: "delete",
                id: String(params.id),
              });
            }}
          >
            <FaTrash />
          </button>
        );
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

    // console.log("getRes: ", getRes);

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
    watch: watchReward,
    getValues: getRewardVal,
    reset: addRewardReset,
    clearErrors: addRewardClearErr,
    setValue: setRewardVal,
    formState: { errors: addRewardError },
  } = useForm({
    resolver: zodResolver(AddRewardSchema),
    defaultValues: {
      isActive: false,
      displayName: "",
    },
  });

  const rewardArr = watchReward("rewards");
  const rwStartDate = watchReward("startDate");
  const rwEndDate = watchReward("endDate");

  useEffect(() => {
    if (!rwStartDate || !rwEndDate || rwEndDate <= rwStartDate) return;

    const startday = new Date(getRewardVal("startDate"));
    startday.setHours(0, 0, 0, 0);
    const endday = new Date(getRewardVal("endDate"));
    endday.setHours(0, 0, 0, 0);

    const tempArr: RewardDaySchemaType[] = [];

    while (startday <= endday) {
      tempArr.push({
        date: new Date(startday),
        reward_type: 0,
        item_id: "1",
        amount: 1,
      });

      startday.setDate(startday.getDate() + 1);
    }

    setRewardVal("rewards", tempArr);
  }, [rwStartDate, rwEndDate]);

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

    data.startDate = new Date(
      Date.UTC(
        data.startDate.getFullYear(),
        data.startDate.getMonth(),
        data.startDate.getDate(),
      ),
    );

    data.endDate = new Date(
      Date.UTC(
        data.endDate.getFullYear(),
        data.endDate.getMonth(),
        data.endDate.getDate(),
      ),
    );

    if (data.rewards) {
      data.rewards = data.rewards.map((rwd) => ({
        ...rwd,
        date: new Date(
          Date.UTC(
            rwd.date.getFullYear(),
            rwd.date.getMonth(),
            rwd.date.getDate(),
          ),
        ),
      }));
    }

    console.log("data.rewards: ", data.rewards);

    setAdding(true);

    const addLevelRes = await addReward(data);
    setTimeout(() => {
      setAdding(false);

      // console.log(addLevelRes);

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
    watch: editRewardWatch,
    reset: editRewardReset,
    getValues: getRewardSetVal,
    setValue: editRewardSetVal,
    formState: { errors: editRewardError },
  } = useForm({
    resolver: zodResolver(EditRewardSchema),
    defaultValues: {
      isActive: false,
      displayName: "",
      rewards: [],
    },
  });

  const editRewardArr = editRewardWatch("rewards");

  const openEditDialog = async (reward_id: string) => {
    console.log("reward_id: ", reward_id);
    setFetchingReward(true);
    if (reward_id) {
      const fetchReward = await fetchRewardById(reward_id);

      if (fetchReward && fetchReward.data.data) {
        console.log("fetchReward: ", fetchReward.data.data);

        editRewardSetVal(`isActive`, fetchReward.data.data.isActive);
        editRewardSetVal(`displayName`, fetchReward.data.data.displayName);
        editRewardSetVal(`startDate`, fetchReward.data.data.startDate);
        editRewardSetVal(`endDate`, fetchReward.data.data.endDate);
        editRewardSetVal(`rewards`, fetchReward.data.data.rewards);
      }
    }
    setFetchingReward(false);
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
    console.log(data);

    if (!editDialog.id) {
      toast.error("Rreward id do not found!");
      throw new Error("Rreward id do not found!");
    }

    setAdding(true);
    const editLevelRes = await editReward(editDialog.id, data);
    setAdding(false);

    // console.log(editLevelRes);

    if (editLevelRes && editLevelRes.status === 200) {
      toast.success(editLevelRes.data.message);
      handleRewardSearch(searchText);
      closeEditDialog();
    }
  };

  const addNewRewardRow = () => {
    const currentState = getRewardSetVal("rewards");

    if (currentState) {
      editRewardSetVal("rewards", [
        ...currentState,
        {
          date: null,
          reward_type: 0,
          item_id: "1",
          amount: 1,
        },
      ]);
    } else {
      editRewardSetVal("rewards", [
        {
          date: new Date(),
          reward_type: 0,
          item_id: "1",
          amount: 1,
        },
      ]);
    }
  };

  const deleteRewardRow = (inx: number) => {
    const currentState = getRewardSetVal("rewards");

    if (currentState) {
      const temp = [...currentState];
      temp.splice(inx, 1);

      editRewardSetVal("rewards", temp);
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
            <span>Add Reward Cycle</span>
          </button>
        </div>
      </div>

      {/* Reward Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search reward.. */}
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

        {/* Reward Data grid */}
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
        headerText="Add Reward Cycle"
      >
        <form
          className="min-w-[80vw] p-7 bg-white rounded-sm shadow-md"
          onSubmit={addRewardSubmit(handleAddReward)}
        >
          <table className="w-full">
            <thead>
              <tr>
                <th className="w-1/2"></th>
                <th className="w-1/2"></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="pe-5">
                  {/* Display name */}
                  <div className="flex flex-col justify-center">
                    <Controller
                      name="displayName"
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <>
                          <TextField
                            type="text"
                            fullWidth
                            label="Cycle Name"
                            variant="outlined"
                            name={name}
                            value={value}
                            onChange={onChange}
                            disabled={adding}
                          />
                          <p className="min-h-5 text-sm text-red-600">
                            {addRewardError.displayName
                              ? addRewardError.displayName.message
                              : ""}
                          </p>
                        </>
                      )}
                    />
                  </div>
                </td>
                <td>
                  {/* Is Active */}
                  <div className="flex flex-col justify-center items-end">
                    <Controller
                      name={`isActive`}
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <div className="h-14">
                          <div className="flex items-center gap-3">
                            <p className="">Is Active:</p>
                            <Switch
                              checked={value ? true : false}
                              name={name}
                              onChange={onChange}
                              slotProps={{
                                input: { "aria-label": "controlled" },
                              }}
                              disabled={adding}
                            />
                          </div>

                          <p className="min-h-5 text-sm text-red-600">
                            {addRewardError.isActive
                              ? addRewardError.isActive?.message
                              : ""}
                          </p>
                        </div>
                      )}
                    />
                  </div>
                </td>
              </tr>
              <tr>
                <td className="pe-5">
                  {/* Start Date */}
                  <div className="flex flex-col justify-center">
                    <Controller
                      name="startDate"
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <>
                          <LocalizationProvider dateAdapter={AdapterDayjs}>
                            <DatePicker
                              label="Start Date"
                              format="DD/MM/YYYY"
                              name={name}
                              value={value ? dayjs(value) : null}
                              onChange={(newValue) => {
                                if (newValue) onChange(newValue.toDate());
                              }}
                              disabled={adding}
                            />
                          </LocalizationProvider>
                          <p className="min-h-5 text-sm text-red-600">
                            {addRewardError.startDate
                              ? addRewardError.startDate.message
                              : ""}
                          </p>
                        </>
                      )}
                    />
                  </div>
                </td>
                <td>
                  {/* End Date */}
                  <div className="flex flex-col justify-center">
                    <Controller
                      name="endDate"
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <>
                          <LocalizationProvider dateAdapter={AdapterDayjs}>
                            <DatePicker
                              label="End Date"
                              format="DD/MM/YYYY"
                              name={name}
                              value={value ? dayjs(value) : null}
                              onChange={(newValue) => {
                                if (newValue) onChange(newValue.toDate());
                              }}
                              disabled={adding}
                            />
                          </LocalizationProvider>
                          <p className="min-h-5 text-sm text-red-600">
                            {addRewardError.endDate
                              ? addRewardError.endDate.message
                              : ""}
                          </p>
                        </>
                      )}
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <div className="w-full mb-5">
            {rewardArr && rewardArr.length > 0 && (
              <>
                <p className="font-semibold mb-3">Rewards:</p>
                <div className="flex gap-x-4 mb-4 bg-primary text-white font-semibold rounded-md">
                  <div className="flex items-center justify-center h-10 w-1/4">
                    Date
                  </div>
                  <div className="flex items-center justify-center h-10 w-1/4">
                    Reward Type
                  </div>
                  <div className="flex items-center justify-center h-10 w-1/4">
                    Item ID
                  </div>
                  <div className="flex items-center justify-center h-10 w-1/4">
                    Amount
                  </div>
                </div>
              </>
            )}

            {rewardArr &&
              rewardArr.map((_, inx) => (
                <div key={`reward-day-${inx}`} className="flex gap-x-4 mb-1.5">
                  {/* Reward Date */}
                  <div className="w-45 flex flex-col justify-center">
                    <Controller
                      name={`rewards.${inx}.date`}
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <>
                          <LocalizationProvider dateAdapter={AdapterDayjs}>
                            <DatePicker
                              label="Date"
                              format="DD/MM/YYYY"
                              name={name}
                              value={dayjs(value as string | Date)}
                              onChange={(newValue) => {
                                if (newValue) onChange(newValue.toDate());
                              }}
                              disabled={adding}
                            />
                          </LocalizationProvider>
                          <p className="min-h-5 text-xs text-red-600">
                            {addRewardError.rewards?.[inx]?.date
                              ? addRewardError.rewards?.[inx]?.date?.message
                              : ""}
                          </p>
                        </>
                      )}
                    />
                  </div>

                  {/* Reward Type */}
                  <div className="w-1/3 flex flex-col justify-center">
                    <Controller
                      name={`rewards.${inx}.reward_type`}
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <div>
                          <FormControl fullWidth>
                            <InputLabel id={`reward-type-select-label-${inx}`}>
                              Reward Type
                            </InputLabel>
                            <Select
                              name={name}
                              labelId={`reward-type-select-label-${inx}`}
                              value={value}
                              label="Reward Type"
                              onChange={onChange}
                              disabled={adding}
                            >
                              <MenuItem value={-1}>
                                <em>None</em>
                              </MenuItem>
                              <MenuItem value={0}>
                                <p className="text-yellow-600 font-semibold">
                                  Coins
                                </p>
                              </MenuItem>
                              <MenuItem value={1}>
                                <p className="text-green-600 font-semibold">
                                  Xp
                                </p>
                              </MenuItem>
                              <MenuItem value={2}>
                                <p className="text-orange-600 font-semibold">
                                  Car
                                </p>
                              </MenuItem>
                            </Select>
                          </FormControl>
                          <p className="min-h-5 text-xs text-red-600">
                            {addRewardError.rewards?.[inx]?.reward_type
                              ? addRewardError.rewards?.[inx]?.reward_type
                                  ?.message
                              : ""}
                          </p>
                        </div>
                      )}
                    />
                  </div>

                  {/* Item Id */}
                  <div className="w-1/3 flex flex-col justify-center">
                    <Controller
                      name={`rewards.${inx}.item_id`}
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <>
                          <TextField
                            type="text"
                            fullWidth
                            label="Item Id"
                            variant="outlined"
                            name={name}
                            value={value}
                            onChange={onChange}
                            disabled={adding}
                          />
                          <p className="min-h-5 text-xs text-red-600">
                            {addRewardError.rewards?.[inx]?.item_id
                              ? addRewardError.rewards?.[inx]?.item_id?.message
                              : ""}
                          </p>
                        </>
                      )}
                    />
                  </div>

                  {/* Amount */}
                  <div className="w-1/3 flex flex-col justify-center">
                    <Controller
                      name={`rewards.${inx}.amount`}
                      control={addRewardControl}
                      render={({ field: { onChange, value, name } }) => (
                        <>
                          <TextField
                            type="number"
                            fullWidth
                            label="Amount"
                            variant="outlined"
                            name={name}
                            value={value}
                            onChange={(ele) =>
                              onChange(Number(ele.target.value))
                            }
                            disabled={adding}
                          />
                          <p className="min-h-5 text-xs text-red-600">
                            {addRewardError.rewards?.[inx]?.amount
                              ? addRewardError.rewards?.[inx]?.amount?.message
                              : ""}
                          </p>
                        </>
                      )}
                    />
                  </div>
                </div>
              ))}
          </div>

          <div className="flex gap-7">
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
        headerText="Edit Reward Cycle"
      >
        <div
          className={`relative ${fetchingReward ? "max-h-full overflow-hidden" : ""}`}
        >
          {fetchingReward && <BlockLoader />}

          <form
            className="min-w-[80vw] p-7 bg-white rounded-sm shadow-md"
            onSubmit={editRewardSubmit(handleSaveReward)}
          >
            <table className="w-full">
              <thead>
                <tr>
                  <th className="w-1/2"></th>
                  <th className="w-1/2"></th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="pe-5">
                    {/* Display name */}
                    <div className="flex flex-col justify-center">
                      <Controller
                        name="displayName"
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <TextField
                              type="text"
                              fullWidth
                              label="Cycle Name"
                              variant="outlined"
                              name={name}
                              value={value}
                              onChange={onChange}
                              disabled={adding}
                            />
                            <p className="min-h-5 text-sm text-red-600">
                              {editRewardError.displayName
                                ? editRewardError.displayName.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>
                  </td>
                  <td>
                    {/* Is Active */}
                    <div className="flex flex-col justify-center items-end">
                      <Controller
                        name={`isActive`}
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <div className="h-14">
                            <div className="flex items-center gap-3">
                              <p className="">Is Active:</p>
                              <Switch
                                checked={value ? true : false}
                                name={name}
                                onChange={onChange}
                                slotProps={{
                                  input: { "aria-label": "controlled" },
                                }}
                                disabled={adding}
                              />
                            </div>

                            <p className="min-h-5 text-sm text-red-600">
                              {editRewardError.isActive
                                ? editRewardError.isActive?.message
                                : ""}
                            </p>
                          </div>
                        )}
                      />
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="pe-5">
                    {/* Start Date */}
                    <div className="flex flex-col justify-center">
                      <Controller
                        name="startDate"
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <LocalizationProvider dateAdapter={AdapterDayjs}>
                              <DatePicker
                                label="Start Date"
                                format="DD/MM/YYYY"
                                name={name}
                                value={
                                  value ? dayjs(value as Date | string) : null
                                }
                                onChange={(newValue) => {
                                  if (newValue) onChange(newValue.toDate());
                                }}
                                disabled={adding}
                              />
                            </LocalizationProvider>
                            <p className="min-h-5 text-sm text-red-600">
                              {editRewardError.startDate
                                ? editRewardError.startDate.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>
                  </td>
                  <td>
                    {/* End Date */}
                    <div className="flex flex-col justify-center">
                      <Controller
                        name="endDate"
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <LocalizationProvider dateAdapter={AdapterDayjs}>
                              <DatePicker
                                label="End Date"
                                format="DD/MM/YYYY"
                                name={name}
                                value={
                                  value ? dayjs(value as Date | string) : null
                                }
                                onChange={(newValue) => {
                                  if (newValue) onChange(newValue.toDate());
                                }}
                                disabled={adding}
                              />
                            </LocalizationProvider>
                            <p className="min-h-5 text-sm text-red-600">
                              {editRewardError.endDate
                                ? editRewardError.endDate.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="w-full mb-5">
              {editRewardArr && editRewardArr.length > 0 && (
                <>
                  <div className="flex justify-between items-center mb-3">
                    <p className="font-semibold">Rewards:</p>

                    <Button
                      type="button"
                      variant="contained"
                      onClick={addNewRewardRow}
                    >
                      Add Row
                    </Button>
                  </div>
                  <div className="flex gap-x-4 mb-4 bg-primary text-white font-semibold rounded-md">
                    <div className="flex items-center justify-center h-10 w-1/4">
                      Date
                    </div>
                    <div className="flex items-center justify-center h-10 w-1/4">
                      Reward Type
                    </div>
                    <div className="flex items-center justify-center h-10 w-1/4">
                      Item ID
                    </div>
                    <div className="flex items-center justify-center h-10 w-1/4">
                      Amount
                    </div>
                  </div>
                </>
              )}

              {editRewardArr &&
                editRewardArr.map((_, inx) => (
                  <div
                    key={`reward-day-${inx}`}
                    className="flex gap-x-4 mb-1.5"
                  >
                    {/* Reward Date */}
                    <div className="w-45 flex flex-col justify-center">
                      <Controller
                        name={`rewards.${inx}.date`}
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <LocalizationProvider dateAdapter={AdapterDayjs}>
                              <DatePicker
                                label="Date"
                                format="DD/MM/YYYY"
                                name={name}
                                value={
                                  value ? dayjs(value as Date | string) : null
                                }
                                onChange={(newValue) => {
                                  if (newValue) onChange(newValue.toDate());
                                }}
                                disabled={adding}
                              />
                            </LocalizationProvider>
                            <p className="min-h-5 text-xs text-red-600">
                              {editRewardError.rewards?.[inx]?.date
                                ? editRewardError.rewards?.[inx]?.date?.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>

                    {/* Reward Type */}
                    <div className="w-1/3 flex flex-col justify-center">
                      <Controller
                        name={`rewards.${inx}.reward_type`}
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <div>
                            <FormControl fullWidth>
                              <InputLabel
                                id={`reward-type-select-label-${inx}`}
                              >
                                Reward Type
                              </InputLabel>
                              <Select
                                name={name}
                                labelId={`reward-type-select-label-${inx}`}
                                value={value}
                                label="Reward Type"
                                onChange={onChange}
                                disabled={adding}
                              >
                                <MenuItem value={-1}>
                                  <em>None</em>
                                </MenuItem>
                                <MenuItem value={0}>
                                  <p className="text-yellow-600 font-semibold">
                                    Coins
                                  </p>
                                </MenuItem>
                                <MenuItem value={1}>
                                  <p className="text-green-600 font-semibold">
                                    Xp
                                  </p>
                                </MenuItem>
                                <MenuItem value={2}>
                                  <p className="text-orange-600 font-semibold">
                                    Car
                                  </p>
                                </MenuItem>
                              </Select>
                            </FormControl>
                            <p className="min-h-5 text-xs text-red-600">
                              {editRewardError.rewards?.[inx]?.reward_type
                                ? editRewardError.rewards?.[inx]?.reward_type
                                    ?.message
                                : ""}
                            </p>
                          </div>
                        )}
                      />
                    </div>

                    {/* Item Id */}
                    <div className="w-1/3 flex flex-col justify-center">
                      <Controller
                        name={`rewards.${inx}.item_id`}
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <TextField
                              type="text"
                              fullWidth
                              label="Item Id"
                              variant="outlined"
                              name={name}
                              value={value}
                              onChange={onChange}
                              disabled={adding}
                            />
                            <p className="min-h-5 text-xs text-red-600">
                              {editRewardError.rewards?.[inx]?.item_id
                                ? editRewardError.rewards?.[inx]?.item_id
                                    ?.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>

                    {/* Amount */}
                    <div className="w-1/3 flex flex-col justify-center">
                      <Controller
                        name={`rewards.${inx}.amount`}
                        control={editRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <TextField
                              type="number"
                              fullWidth
                              label="Amount"
                              variant="outlined"
                              name={name}
                              value={value}
                              onChange={(ele) =>
                                onChange(Number(ele.target.value))
                              }
                              disabled={adding}
                            />
                            <p className="min-h-5 text-xs text-red-600">
                              {editRewardError.rewards?.[inx]?.amount
                                ? editRewardError.rewards?.[inx]?.amount
                                    ?.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>

                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        className="p-2 text-xl -mt-5 text-red-600 cursor-pointer"
                        onClick={() => deleteRewardRow(inx)}
                      >
                        <FaTrash />
                      </button>
                    </div>
                  </div>
                ))}
            </div>

            <div className="flex gap-7">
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
                  {adding ? "Saving..." : "Save Reward"}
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
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>
          <p className="mb-4 text-sm font-semibold text-red-600">
            Note: If cycle is active then deletion might break game!!
          </p>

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
