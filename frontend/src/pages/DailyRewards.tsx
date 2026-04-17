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
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import type {
  CreatedRewardPayload,
  EleAmountType,
  EleIsSpecialType,
  EleItemIdType,
  EleRewardDay,
  EleRewardType,
  RewardDay,
} from "../features/daily-reward/types/daily-reward.type";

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

  const DailyRewardDefaultValue = {
    isActive: false,
    version: "",
    day1: {
      day: 1,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
    day2: {
      day: 2,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
    day3: {
      day: 3,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
    day4: {
      day: 4,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
    day5: {
      day: 5,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
    day6: {
      day: 6,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
    day7: {
      day: 7,
      item_id: "",
      reward_type: -1,
      amount: "",
      isSpecial: false,
    },
  };

  const columns: GridColDef[] = [
    {
      field: "id",
      headerName: "Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
      renderCell: (params) => (
        <div className="w-full h-full flex justify-center items-center">
          {params.value}
        </div>
      ),
    },
    {
      field: "version",
      headerName: "Version",
      type: "string",
      headerAlign: "center",
      width: 120,
      renderCell: (params) => (
        <div className="w-full h-full flex justify-center items-center">
          {params.value}
        </div>
      ),
    },
    {
      field: "isActive",
      headerName: "Is Active",
      headerAlign: "center",
      width: 120,
      renderCell: (params) => (
        <div className="w-full h-full flex justify-center items-center">
          {params.value ? (
            <p className="text-green-600 font-semibold">Active</p>
          ) : (
            <p className="text-red-600 font-semibold">Not Active</p>
          )}
        </div>
      ),
    },
    {
      field: "day",
      headerName: "Day",
      headerAlign: "left",
      width: 100,
      renderCell: (params) => (
        <Table size="small">
          <TableBody>
            {params.value.map((item: number, index: number) => (
              <TableRow key={index}>
                <TableCell
                  sx={{
                    borderBottom: index == params.value.length - 1 ? 0 : 1,
                    borderBottomColor: "#cad5e2",
                  }}
                >
                  {item}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
    {
      field: "reward_type",
      headerName: "Reward type",
      headerAlign: "left",
      align: "left",
      width: 130,
      renderCell: (params) => (
        <Table size="small">
          <TableBody>
            {params.value.map((item: number, index: number) => (
              <TableRow key={index}>
                <TableCell
                  sx={{
                    borderBottom: index == params.value.length - 1 ? 0 : 1,
                    borderBottomColor: "#cad5e2",
                  }}
                >
                  {item === 0 && `Coins`}
                  {item === 1 && `Xp`}
                  {item === 2 && `Car`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
    {
      field: "item_id",
      headerName: "Item Id",
      headerAlign: "left",
      align: "left",
      width: 130,
      renderCell: (params) => (
        <Table size="small">
          <TableBody>
            {params.value.map((item: number, index: number) => (
              <TableRow key={index}>
                <TableCell
                  sx={{
                    borderBottom: index == params.value.length - 1 ? 0 : 1,
                    borderBottomColor: "#cad5e2",
                  }}
                >
                  {item ? item : "-"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
    {
      field: "amount",
      headerName: "Amount",
      headerAlign: "left",
      width: 100,
      renderCell: (params) => (
        <Table size="small">
          <TableBody>
            {params.value.map((item: number, index: number) => (
              <TableRow key={index}>
                <TableCell
                  sx={{
                    borderBottom: index == params.value.length - 1 ? 0 : 1,
                    borderBottomColor: "#cad5e2",
                  }}
                >
                  {item}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
    {
      field: "isSpecial",
      headerName: "Is Special",
      headerAlign: "center",
      width: 100,
      renderCell: (params) => (
        <Table size="small">
          <TableBody>
            {params.value.map((item: number, index: number) => (
              <TableRow key={index}>
                <TableCell
                  sx={{
                    borderBottom: index == params.value.length - 1 ? 0 : 1,
                    borderBottomColor: "#cad5e2",
                  }}
                >
                  {item && <p className="font-semibold text-green-600">Yes</p>}
                  {!item && <p className="font-semibold text-red-600">No</p>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
    {
      field: "createdAt",
      headerName: "Created At",
      type: "string",
      width: 100,
      headerAlign: "left",
      align: "left",
      renderCell: (params) => (
        <div className="w-full h-full flex justify-center items-center">
          {new Date(params.value).toLocaleString("en-IN")}
        </div>
      ),
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 100,
      headerAlign: "left",
      align: "left",
      renderCell: (params) => (
        <div className="w-full h-full flex justify-center items-center">
          {new Date(params.value).toLocaleString("en-IN")}
        </div>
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
        <div className="w-full h-full flex justify-center items-center">
          <ActionButtons
            rowId={params.row.id}
            method={setEditDialog}
            fullSize={false}
          />
        </div>
      ),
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
    reset: addRewardReset,
    formState: { errors: addRewardError },
  } = useForm({
    resolver: zodResolver(AddRewardSchema),
    defaultValues: DailyRewardDefaultValue,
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
    // console.log(data);
    setAdding(true);

    const playload: CreatedRewardPayload = {
      isActive: data.isActive,
      version: data.version,
      rewards: [
        data.day1,
        data.day2,
        data.day3,
        data.day4,
        data.day5,
        data.day6,
        data.day7,
      ],
    };

    const addLevelRes = await addReward(playload);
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
    reset: editRewardReset,
    setValue: editRewardSetVal,
    formState: { errors: editRewardError },
  } = useForm({
    resolver: zodResolver(EditRewardSchema),
    defaultValues: DailyRewardDefaultValue,
  });

  const openEditDialog = async (reward_id: string) => {
    console.log("reward_id: ", reward_id);
    setFetchingReward(true);
    if (reward_id) {
      const fetchReward = await fetchRewardById(reward_id);

      if (fetchReward && fetchReward.data.data) {
        console.log("fetchReward: ", fetchReward.data.data.rewards);
        const getRewardByDay = (d: number) => {
          return fetchReward.data.data.rewards.filter(
            (dt: {
              amount: number;
              day: number;
              isSpecial: boolean;
              item_id: string | null;
              reward_type: number;
            }) => dt.day === d,
          );
        };

        editRewardSetVal(`isActive`, fetchReward.data.data.isActive);
        editRewardSetVal(`version`, fetchReward.data.data.version);

        [1, 2, 3, 4, 5, 6, 7].map((d) => {
          const [getDoc] = getRewardByDay(d);

          editRewardSetVal(`day${d}.day` as EleRewardDay, getDoc.day);
          editRewardSetVal(
            `day${d}.item_id` as EleItemIdType,
            getDoc.item_id ? getDoc.item_id : "",
          );
          editRewardSetVal(`day${d}.amount` as EleAmountType, getDoc.amount);
          editRewardSetVal(
            `day${d}.reward_type` as EleRewardType,
            getDoc.reward_type,
          );
          editRewardSetVal(
            `day${d}.isSpecial` as EleIsSpecialType,
            getDoc.isSpecial,
          );
        });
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
    // console.log(data);

    if (!editDialog.id) {
      toast.error("Rreward id do not found!");
      throw new Error("Rreward id do not found!");
    }

    const playload: CreatedRewardPayload = {
      isActive: data.isActive,
      version: data.version,
      rewards: [
        data.day1,
        data.day2,
        data.day3,
        data.day4,
        data.day5,
        data.day6,
        data.day7,
      ],
    };

    setAdding(true);
    const editLevelRes = await editReward(editDialog.id, playload);
    setAdding(false);

    // console.log(editLevelRes);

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
                getRowHeight={() => "auto"}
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
          {/* Is Active */}
          <div className="mb-5 flex items-center gap-3">
            <p className="">Is Active:</p>
            <Controller
              name={`isActive`}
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
                    {addRewardError.isActive
                      ? addRewardError.isActive?.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Version */}
          <div className="mb-3">
            <Controller
              name="version"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Version"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.version
                      ? addRewardError.version.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <hr className="h-px border-0 bg-slate-300 mb-3" />

          {[1, 2, 3, 4, 5, 6, 7].map((rd) => (
            <div
              key={`reward-day-${rd}`}
              className="mb-10 border-b border-slate-300 relative"
            >
              <p className="font-semibold mb-4">Day {rd}:</p>

              {/* Reward Day */}
              <div className="mb-3 w-0 h-0 overflow-hidden absolute inset-0 opacity-0 -z-10">
                <Controller
                  name={`day${rd}.day` as EleRewardDay}
                  control={addRewardControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label={`Day ${rd}`}
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={(ele) => onChange(Number(ele.target.value))}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {addRewardError[`day${rd}` as RewardDay]?.day
                          ? addRewardError[`day${rd}` as RewardDay]?.day
                              ?.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Reward Type */}
              <div className="mb-3">
                <Controller
                  name={`day${rd}.reward_type` as EleRewardType}
                  control={addRewardControl}
                  render={({ field: { onChange, value, name } }) => (
                    <div>
                      <FormControl fullWidth size="small">
                        <InputLabel id="reward-type-select-label">
                          Reward Type
                        </InputLabel>
                        <Select
                          name={name}
                          labelId="reward-type-select-label"
                          id="reward-type-select"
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
                            <p className="text-green-600 font-semibold">Xp</p>
                          </MenuItem>
                          <MenuItem value={2}>
                            <p className="text-orange-600 font-semibold">Car</p>
                          </MenuItem>
                        </Select>
                      </FormControl>
                      <p className="min-h-5 text-sm text-red-600">
                        {addRewardError[`day${rd}` as RewardDay]?.reward_type
                          ? addRewardError[`day${rd}` as RewardDay]?.reward_type
                              ?.message
                          : ""}
                      </p>
                    </div>
                  )}
                />
              </div>

              {/* Item Id */}
              <div className="mb-3">
                <Controller
                  name={`day${rd}.item_id` as EleItemIdType}
                  control={addRewardControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Item Id"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {addRewardError[`day${rd}` as RewardDay]?.item_id
                          ? addRewardError[`day${rd}` as RewardDay]?.item_id
                              ?.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Amount */}
              <div className="mb-3">
                <Controller
                  name={`day${rd}.amount` as EleAmountType}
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
                        {addRewardError[`day${rd}` as RewardDay]?.amount
                          ? addRewardError[`day${rd}` as RewardDay]?.amount
                              ?.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              {/* Is Special */}
              <div className="mb-5 flex items-center gap-3">
                <p className="">Is Special:</p>
                <Controller
                  name={`day${rd}.isSpecial` as EleIsSpecialType}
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
                        {addRewardError[`day${rd}` as RewardDay]?.isSpecial
                          ? addRewardError[`day${rd}` as RewardDay]?.isSpecial
                              ?.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>
            </div>
          ))}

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
        headerText="Edit Reward"
      >
        <div
          className={`relative ${fetchingReward ? "max-h-full overflow-hidden" : ""}`}
        >
          {fetchingReward && <BlockLoader fullHeight={true} />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editRewardSubmit(handleSaveReward)}
          >
            {/* Is Active */}
            <div className="mb-5 flex items-center gap-3">
              <p className="">Is Active:</p>
              <Controller
                name={`isActive`}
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
                      {editRewardError.isActive
                        ? editRewardError.isActive?.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Version */}
            <div className="mb-3">
              <Controller
                name="version"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Version"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.version
                        ? editRewardError.version.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <hr className="h-px border-0 bg-slate-300 mb-3" />

            {[1, 2, 3, 4, 5, 6, 7].map((rd) => (
              <div
                key={`reward-day-${rd}`}
                className="mb-10 border-b border-slate-300 relative"
              >
                <p className="font-semibold mb-4">Day {rd}:</p>

                {/* Reward Day */}
                <div className="mb-3 w-0 h-0 overflow-hidden absolute inset-0 opacity-0 -z-10">
                  <Controller
                    name={`day${rd}.day` as EleRewardDay}
                    control={editRewardControl}
                    render={({ field: { onChange, value, name } }) => (
                      <>
                        <TextField
                          type="number"
                          fullWidth
                          size="small"
                          label={`Day ${rd}`}
                          variant="outlined"
                          name={name}
                          value={value}
                          onChange={(ele) => onChange(Number(ele.target.value))}
                          disabled={adding}
                        />
                        <p className="min-h-5 text-sm text-red-600">
                          {editRewardError[`day${rd}` as RewardDay]?.day
                            ? editRewardError[`day${rd}` as RewardDay]?.day
                                ?.message
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>

                {/* Reward Type */}
                <div className="mb-3">
                  <Controller
                    name={`day${rd}.reward_type` as EleRewardType}
                    control={editRewardControl}
                    render={({ field: { onChange, value, name } }) => (
                      <div>
                        <FormControl fullWidth size="small">
                          <InputLabel id="reward-type-select-label">
                            Reward Type
                          </InputLabel>
                          <Select
                            name={name}
                            labelId="reward-type-select-label"
                            id="reward-type-select"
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
                              <p className="text-green-600 font-semibold">Xp</p>
                            </MenuItem>
                            <MenuItem value={2}>
                              <p className="text-orange-600 font-semibold">
                                Car
                              </p>
                            </MenuItem>
                          </Select>
                        </FormControl>
                        <p className="min-h-5 text-sm text-red-600">
                          {editRewardError[`day${rd}` as RewardDay]?.reward_type
                            ? editRewardError[`day${rd}` as RewardDay]
                                ?.reward_type?.message
                            : ""}
                        </p>
                      </div>
                    )}
                  />
                </div>

                {/* Item Id */}
                <div className="mb-3">
                  <Controller
                    name={`day${rd}.item_id` as EleItemIdType}
                    control={editRewardControl}
                    render={({ field: { onChange, value, name } }) => (
                      <>
                        <TextField
                          type="text"
                          fullWidth
                          size="small"
                          label="Item Id"
                          variant="outlined"
                          name={name}
                          value={value}
                          onChange={onChange}
                          disabled={adding}
                        />
                        <p className="min-h-5 text-sm text-red-600">
                          {editRewardError[`day${rd}` as RewardDay]?.item_id
                            ? editRewardError[`day${rd}` as RewardDay]?.item_id
                                ?.message
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>

                {/* Amount */}
                <div className="mb-3">
                  <Controller
                    name={`day${rd}.amount` as EleAmountType}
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
                          {editRewardError[`day${rd}` as RewardDay]?.amount
                            ? editRewardError[`day${rd}` as RewardDay]?.amount
                                ?.message
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>

                {/* Is Special */}
                <div className="mb-5 flex items-center gap-3">
                  <p className="">Is Special:</p>
                  <Controller
                    name={`day${rd}.isSpecial` as EleIsSpecialType}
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
                          {editRewardError[`day${rd}` as RewardDay]?.isSpecial
                            ? editRewardError[`day${rd}` as RewardDay]
                                ?.isSpecial?.message
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>
              </div>
            ))}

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
          <p className="mb-4 text-lg font-semibold text-red-600">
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
