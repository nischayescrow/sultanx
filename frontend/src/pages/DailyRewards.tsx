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
import type {
  DailyRewardDoc,
  DailyRewardFullDoc,
  DailyRewardNewRow,
  DayRewardFormType,
  RewardDayFullDoc,
} from "../features/daily-reward/daily-reward.type";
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
import { FaTrash, FaTrashAlt } from "react-icons/fa";
import { FormateDate } from "../utils/helperFunctions";
import dayjs from "dayjs";
import { PaginationOption } from "../components/common/Constants";
import { FaCirclePlus } from "react-icons/fa6";
import TranslationsBox from "../components/ui/TranslationsBox";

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
  const [fetchedDoc, setFetchedDoc] = useState<DailyRewardFullDoc | null>(null);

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
      renderCell: (params) => `${FormateDate(params.value, "DD-MM-YYYY")}`,
    },
    {
      field: "endDate",
      headerName: "End Date",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 120,
      renderCell: (params) => `${FormateDate(params.value, "DD-MM-YYYY")}`,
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
      renderCell: (params) =>
        `${FormateDate(params.value, "FULL_DATE_STRING")}`,
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        `${FormateDate(params.value, "FULL_DATE_STRING")}`,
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
    try {
      const getRes = await searchRewards(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      setTotalDailyRewards(getRes.data.total);
      setDialyRewards(getRes.data.data);
    } catch (error: any) {
      setDialyRewards([]);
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

  const handleRewardSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchReward(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchReward(searchText);
  };

  useEffect(() => {
    handleRewardSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add reward cycle ====================>
  let {
    control: addRewardControl,
    handleSubmit: addRewardSubmit,
    watch: watchReward,
    getValues: getRewardVal,
    reset: addRewardReset,
    setValue: setRewardVal,
    formState: { errors: addRewardError },
  } = useForm({
    resolver: zodResolver(AddRewardSchema),
    mode: "onBlur",
    defaultValues: {
      isActive: false,
      displayName: "",
      rewards: [],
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

    let day = 1;

    while (startday.getTime() <= endday.getTime()) {
      const payload: RewardDaySchemaType = {
        date: new Date(startday),
        rewardIds: [""],
        rewardTitleText: "",
        rewardAmtText: "",
      };

      if (day % 7 === 0) {
        tempArr.push({
          ...payload,
          bumperReward: {
            bumperRewardIds: [""],
            bmpTitleText: "",
            bmpAmtText: "",
          },
        });
      } else {
        tempArr.push(payload);
      }

      startday.setDate(startday.getDate() + 1);

      day++;
    }

    setRewardVal("rewards", tempArr);
  }, [rwStartDate, rwEndDate]);

  const addExtraRewards = (rewardInx: number, isBumper: boolean = false) => {
    const currReward = getRewardVal("rewards");

    if (currReward !== undefined) {
      if (isBumper)
        currReward[rewardInx]?.bumperReward?.bumperRewardIds?.push("");
      else currReward[rewardInx].rewardIds.push("");

      setRewardVal("rewards", currReward);
    }
  };

  const removeExtraReward = (
    rewardInx: number,
    idInx: number,
    isBumper: boolean = false,
  ) => {
    const currReward = getRewardVal("rewards");

    if (currReward !== undefined) {
      if (isBumper)
        currReward[rewardInx]?.bumperReward?.bumperRewardIds?.splice(idInx, 1);
      else currReward[rewardInx].rewardIds.splice(idInx, 1);
      setRewardVal("rewards", currReward);
    }
  };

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
    setAdding(true);
    try {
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

      data.rewards = data.rewards.map((rwd) => {
        return {
          ...rwd,
          date: new Date(
            Date.UTC(
              rwd.date.getFullYear(),
              rwd.date.getMonth(),
              rwd.date.getDate(),
            ),
          ),
        };
      });

      const addLevelRes = await addReward(data);

      if (addLevelRes && addLevelRes.status === 201) {
        toast.success(addLevelRes.data.message);
        handleRewardSearch(searchText);
        closeAddDialog();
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

  // <==================== Edit Reward cycle ====================>
  let {
    control: editRewardControl,
    handleSubmit: editRewardSubmit,
    watch: editRewardWatch,
    reset: editRewardReset,
    getValues: getRewardSetVal,
    setValue: editRewardSetVal,
    trigger: editRewardTrigger,
    formState: { errors: editRewardError },
  } = useForm({
    resolver: zodResolver(EditRewardSchema),
    mode: "onChange",
    defaultValues: {
      isActive: false,
      displayName: "",
      rewards: [],
    },
  });

  const editRewardEndDate = editRewardWatch("endDate");
  const editRewardArr = editRewardWatch("rewards");

  useEffect(() => {
    editRewardTrigger();
  }, [editRewardArr, editRewardEndDate, editRewardTrigger]);

  const addExtraRewardsEditMode = (
    rewardInx: number,
    isBumper: boolean = false,
  ) => {
    const currReward = getRewardSetVal("rewards");

    if (currReward !== undefined) {
      if (isBumper)
        currReward[rewardInx]?.bumperReward?.bumperRewardIds?.push("");
      else currReward[rewardInx].rewardIds.push("");

      editRewardSetVal("rewards", currReward);
    }
  };

  const removeExtraRewardEditMode = (
    rewardInx: number,
    idInx: number,
    isBumper: boolean = false,
  ) => {
    const currReward = getRewardSetVal("rewards");

    if (currReward !== undefined) {
      if (isBumper)
        currReward[rewardInx]?.bumperReward?.bumperRewardIds?.splice(idInx, 1);
      else currReward[rewardInx].rewardIds.splice(idInx, 1);
      editRewardSetVal("rewards", currReward);
    }
  };

  const openEditDialog = async (rewardId: string) => {
    setFetchingReward(true);
    try {
      if (rewardId) {
        const fetchReward = await fetchRewardById(rewardId);

        if (fetchReward && fetchReward.data.data) {
          const doc: DailyRewardFullDoc = fetchReward.data.data;
          const fetchedRewards: DayRewardFormType[] = doc.rewards.map(
            (rwd: RewardDayFullDoc) => {
              const reward: DayRewardFormType = {
                date: rwd.date,
                rewardIds: rwd.rewardIds,
                rewardTitleText: rwd.rewardTitleText.en,
                rewardAmtText: rwd.rewardAmtText.en,
              };

              if (rwd.bumperReward) {
                reward.bumperReward = {
                  bmpAmtText: rwd.bumperReward.bmpAmtText.en,
                  bmpTitleText: rwd.bumperReward.bmpTitleText.en,
                  bumperRewardIds: rwd.bumperReward.bumperRewardIds,
                };
              }

              return reward;
            },
          );

          setFetchedDoc(doc);
          editRewardSetVal(`isActive`, doc.isActive);
          editRewardSetVal(`displayName`, doc.displayName);
          editRewardSetVal(`startDate`, doc.startDate);
          editRewardSetVal(`endDate`, doc.endDate);
          editRewardSetVal(`rewards`, fetchedRewards);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingReward(false);
    }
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
      toast.error("Reward id do not found!");
      return;
    }

    setAdding(true);
    try {
      const editLevelRes = await editReward(editDialog.id, data);

      if (editLevelRes && editLevelRes.status === 200) {
        toast.success(editLevelRes.data.message);
        handleRewardSearch(searchText);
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

  const addNewRewardRow = () => {
    const currentState = getRewardSetVal("rewards");
    let newRewardDay: DailyRewardNewRow = {
      date: null,
      rewardIds: [""],
      rewardTitleText: "",
      rewardAmtText: "",
    };

    if (currentState) {
      if ((currentState.length + 1) % 7 === 0) {
        newRewardDay.bumperReward = {
          bumperRewardIds: [""],
          bmpTitleText: "",
          bmpAmtText: "",
        };
      }

      editRewardSetVal("rewards", [...currentState, newRewardDay]);
    } else {
      editRewardSetVal("rewards", [newRewardDay]);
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

  // <==================== Delete Reward cycle ====================>
  const handleDeleteReward = async () => {
    if (!editDialog.id) {
      toast.error("Reward id do not found!");
      return;
    }

    setAdding(true);
    try {
      const delRes = await deleteReward(editDialog.id);

      if (delRes && delRes.status === 200) {
        toast.success(delRes.data.message);
        handleRewardSearch(searchText);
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
          <p className="text-xl font-bold">Daily rewards</p>
          <p>Manage your rewards</p>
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

      {/* Reward Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search reward.. */}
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
            <span>Add Reward Cycle</span>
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
                pageSizeOptions={PaginationOption}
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
          className="min-w-[90vw] p-7 bg-white rounded-sm shadow-md"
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
                <p className="min-h-5 text-sm text-red-600 mb-2">
                  {(
                    addRewardError.rewards as
                      | { root?: { message?: string }; message?: string }
                      | undefined
                  )?.root?.message ||
                    (typeof addRewardError.rewards?.message === "string"
                      ? addRewardError.rewards.message
                      : "")}
                </p>
                <div className="flex gap-x-4 mb-4 bg-primary text-white font-semibold rounded-md">
                  <div className="flex items-center justify-center h-10 w-1/2">
                    Date
                  </div>

                  <div className="flex items-center justify-center h-10 w-1/2">
                    GameData IDs
                  </div>
                </div>
              </>
            )}

            {rewardArr &&
              rewardArr.map((rwd, inx) => (
                <div key={`reward+bumper-${inx}`}>
                  <div
                    key={`reward-day-${inx}`}
                    className="flex gap-x-4 mb-1.5"
                  >
                    {/* Reward Date */}
                    <div className="w-full flex flex-col justify-center">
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

                    {/* Reward Ids */}
                    <div className="w-full flex flex-col gap-y-2">
                      {rwd &&
                        rwd.rewardIds.map((_, rInx) => (
                          <div
                            key={`bumper-reward-day-rewardId-${rInx}`}
                            className="w-full flex flex-col justify-center"
                          >
                            <Controller
                              name={`rewards.${inx}.rewardIds.${rInx}`}
                              control={addRewardControl}
                              render={({
                                field: { onChange, value, name },
                              }) => (
                                <>
                                  <div className="relative">
                                    <TextField
                                      type="text"
                                      size={
                                        rwd.rewardIds.length > 1
                                          ? "small"
                                          : "medium"
                                      }
                                      fullWidth
                                      label="GameData Id"
                                      variant="outlined"
                                      name={name}
                                      value={value}
                                      onChange={onChange}
                                      disabled={adding}
                                    />

                                    {rInx === 0 ? (
                                      <button
                                        type="button"
                                        className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-primary p-2 cursor-pointer"
                                        onClick={() => addExtraRewards(inx)}
                                      >
                                        <FaCirclePlus />
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-red-600 p-2 cursor-pointer"
                                        onClick={() =>
                                          removeExtraReward(inx, rInx)
                                        }
                                      >
                                        <FaTrash />
                                      </button>
                                    )}
                                  </div>

                                  <p className="min-h-5 text-xs text-red-600">
                                    {addRewardError.rewards?.[inx]?.rewardIds?.[
                                      rInx
                                    ]
                                      ? addRewardError.rewards?.[inx]
                                          ?.rewardIds?.[rInx]?.message
                                      : ""}
                                  </p>
                                </>
                              )}
                            />
                          </div>
                        ))}
                    </div>

                    {/* Reward Title Text */}
                    <div className="w-full flex flex-col justify-center">
                      <Controller
                        name={`rewards.${inx}.rewardTitleText`}
                        control={addRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <div className="relative">
                              <TextField
                                type="text"
                                fullWidth
                                label="Reward title text"
                                variant="outlined"
                                name={name}
                                value={value}
                                onChange={onChange}
                                disabled={adding}
                              />
                            </div>

                            <p className="min-h-5 text-xs text-red-600">
                              {addRewardError.rewards?.[inx]?.rewardTitleText
                                ? addRewardError.rewards?.[inx]?.rewardTitleText
                                    ?.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>

                    {/* Reward Amount Text */}
                    <div className="w-full flex flex-col justify-center">
                      <Controller
                        name={`rewards.${inx}.rewardAmtText`}
                        control={addRewardControl}
                        render={({ field: { onChange, value, name } }) => (
                          <>
                            <div className="relative">
                              <TextField
                                type="text"
                                fullWidth
                                label="Reward amount text"
                                variant="outlined"
                                name={name}
                                value={value}
                                onChange={onChange}
                                disabled={adding}
                              />
                            </div>

                            <p className="min-h-5 text-xs text-red-600">
                              {addRewardError.rewards?.[inx]?.rewardAmtText
                                ? addRewardError.rewards?.[inx]?.rewardAmtText
                                    ?.message
                                : ""}
                            </p>
                          </>
                        )}
                      />
                    </div>
                  </div>

                  {/* Bumper Reward*/}
                  {(inx + 1) % 7 === 0 && (
                    <div
                      key={`bmp-reward-day-${inx}`}
                      className="flex gap-x-4 mb-1.5"
                    >
                      {/* Bumper Reward Id */}
                      <div className="w-full flex flex-col gap-y-2">
                        {rwd.bumperReward &&
                          rwd.bumperReward.bumperRewardIds &&
                          rwd.bumperReward.bumperRewardIds.map((_, bInx) => (
                            <div
                              key={`bumper-reward-day-rewardId-${bInx}`}
                              className="w-full flex flex-col justify-center"
                            >
                              <Controller
                                name={`rewards.${inx}.bumperReward.bumperRewardIds.${bInx}`}
                                control={addRewardControl}
                                render={({
                                  field: { onChange, value, name },
                                }) => (
                                  <>
                                    <div className="relative">
                                      <TextField
                                        type="text"
                                        size={
                                          rwd.bumperReward &&
                                          rwd.bumperReward.bumperRewardIds &&
                                          rwd.bumperReward.bumperRewardIds
                                            .length > 1
                                            ? "small"
                                            : "medium"
                                        }
                                        fullWidth
                                        label="Bumper GameData Id"
                                        variant="outlined"
                                        name={name}
                                        value={value}
                                        onChange={onChange}
                                        disabled={adding}
                                      />

                                      {bInx === 0 ? (
                                        <button
                                          type="button"
                                          className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-primary p-2 cursor-pointer"
                                          onClick={() =>
                                            addExtraRewards(inx, true)
                                          }
                                        >
                                          <FaCirclePlus />
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-red-600 p-2 cursor-pointer"
                                          onClick={() =>
                                            removeExtraReward(inx, bInx, true)
                                          }
                                        >
                                          <FaTrash />
                                        </button>
                                      )}
                                    </div>

                                    <p className="min-h-5 text-xs text-red-600">
                                      {addRewardError.rewards?.[inx]
                                        ?.bumperReward?.bumperRewardIds?.[bInx]
                                        ? addRewardError.rewards?.[inx]
                                            ?.bumperReward?.bumperRewardIds?.[
                                            bInx
                                          ]?.message
                                        : ""}
                                    </p>
                                  </>
                                )}
                              />
                            </div>
                          ))}
                      </div>

                      {/* Bumper Title Text */}
                      <div className="w-full flex flex-col justify-center">
                        <Controller
                          name={`rewards.${inx}.bumperReward.bmpTitleText`}
                          control={addRewardControl}
                          render={({ field: { onChange, value, name } }) => (
                            <>
                              <div className="relative">
                                <TextField
                                  type="text"
                                  fullWidth
                                  label="Bumper title text"
                                  variant="outlined"
                                  name={name}
                                  value={value}
                                  onChange={onChange}
                                  disabled={adding}
                                />
                              </div>

                              <p className="min-h-5 text-xs text-red-600">
                                {addRewardError.rewards?.[inx]?.bumperReward
                                  ?.bmpTitleText
                                  ? addRewardError.rewards?.[inx]?.bumperReward
                                      ?.bmpTitleText?.message
                                  : ""}
                              </p>
                            </>
                          )}
                        />
                      </div>

                      {/* Bumper Amount Text */}
                      <div className="w-full flex flex-col justify-center">
                        <Controller
                          name={`rewards.${inx}.bumperReward.bmpAmtText`}
                          control={addRewardControl}
                          render={({ field: { onChange, value, name } }) => (
                            <>
                              <div className="relative">
                                <TextField
                                  type="text"
                                  fullWidth
                                  label="Bumper amount text"
                                  variant="outlined"
                                  name={name}
                                  value={value}
                                  onChange={onChange}
                                  disabled={adding}
                                />
                              </div>

                              <p className="min-h-5 text-xs text-red-600">
                                {addRewardError.rewards?.[inx]?.bumperReward
                                  ?.bmpAmtText
                                  ? addRewardError.rewards?.[inx]?.bumperReward
                                      ?.bmpAmtText?.message
                                  : ""}
                              </p>
                            </>
                          )}
                        />
                      </div>
                    </div>
                  )}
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
            className="min-w-[90vw] p-7 bg-white rounded-sm shadow-md"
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
                  <p className="min-h-5 text-sm text-red-600 mb-2">
                    {(
                      editRewardError.rewards as
                        | { root?: { message?: string }; message?: string }
                        | undefined
                    )?.root?.message ||
                      (typeof editRewardError.rewards?.message === "string"
                        ? editRewardError.rewards.message
                        : "")}
                  </p>
                  <div className="flex gap-x-4 mb-4 bg-primary text-white font-semibold rounded-md">
                    <div className="flex items-center justify-center h-10 w-1/2">
                      Date
                    </div>

                    <div className="flex items-center justify-center h-10 w-1/2">
                      GameData ID
                    </div>
                  </div>
                </>
              )}

              {editRewardArr &&
                editRewardArr.map((rwd, inx) => (
                  <div key={`edit-reward+bumper-${inx}`}>
                    <div
                      key={`edit-reward-day-${inx}`}
                      className="flex gap-x-4 mb-2"
                    >
                      {/* Reward Date */}
                      <div className="w-full flex flex-col justify-center">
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
                                  ? editRewardError.rewards?.[inx]?.date
                                      ?.message
                                  : ""}
                              </p>
                            </>
                          )}
                        />
                      </div>

                      {/* Reward Ids */}
                      <div className="w-full flex flex-col justify-center gap-y-2">
                        {rwd &&
                          rwd.rewardIds.map((_, rInx) => (
                            <div
                              key={`bumper-reward-day-rewardId-${rInx}`}
                              className="w-full flex flex-col justify-center"
                            >
                              <Controller
                                name={`rewards.${inx}.rewardIds.${rInx}`}
                                control={editRewardControl}
                                render={({
                                  field: { onChange, value, name },
                                }) => (
                                  <>
                                    <div className="relative">
                                      <TextField
                                        type="text"
                                        size={
                                          rwd.rewardIds.length > 1
                                            ? "small"
                                            : "medium"
                                        }
                                        fullWidth
                                        label="GameData Id"
                                        variant="outlined"
                                        name={name}
                                        value={value}
                                        onChange={onChange}
                                        disabled={adding}
                                      />

                                      {rInx === 0 ? (
                                        <button
                                          type="button"
                                          className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-primary p-2 cursor-pointer"
                                          onClick={() =>
                                            addExtraRewardsEditMode(inx)
                                          }
                                        >
                                          <FaCirclePlus />
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-red-600 p-2 cursor-pointer"
                                          onClick={() =>
                                            removeExtraRewardEditMode(inx, rInx)
                                          }
                                        >
                                          <FaTrashAlt />
                                        </button>
                                      )}
                                    </div>

                                    <p className="min-h-5 text-xs text-red-600">
                                      {editRewardError.rewards?.[inx]
                                        ?.rewardIds?.[rInx]
                                        ? editRewardError.rewards?.[inx]
                                            ?.rewardIds?.[rInx]?.message
                                        : ""}
                                    </p>
                                  </>
                                )}
                              />
                            </div>
                          ))}
                      </div>

                      {/* Reward Title Text */}
                      <div className="w-full flex flex-col justify-center">
                        <Controller
                          name={`rewards.${inx}.rewardTitleText`}
                          control={editRewardControl}
                          render={({ field: { onChange, value, name } }) => (
                            <>
                              <div className="relative">
                                <TextField
                                  type="text"
                                  fullWidth
                                  label="Reward title text"
                                  variant="outlined"
                                  name={name}
                                  value={value}
                                  onChange={onChange}
                                  disabled={adding}
                                />
                              </div>

                              <p className="text-xs text-red-600">
                                {editRewardError.rewards?.[inx]?.rewardTitleText
                                  ? editRewardError.rewards?.[inx]
                                      ?.rewardTitleText?.message
                                  : ""}
                              </p>

                              <TranslationsBox
                                data={
                                  fetchedDoc?.rewards[inx]?.rewardTitleText ??
                                  null
                                }
                              />
                            </>
                          )}
                        />
                      </div>

                      {/* Reward Amount Text */}
                      <div className="w-full flex flex-col justify-center">
                        <Controller
                          name={`rewards.${inx}.rewardAmtText`}
                          control={editRewardControl}
                          render={({ field: { onChange, value, name } }) => (
                            <>
                              <div className="relative">
                                <TextField
                                  type="text"
                                  fullWidth
                                  label="Reward amount text"
                                  variant="outlined"
                                  name={name}
                                  value={value}
                                  onChange={onChange}
                                  disabled={adding}
                                />
                              </div>

                              <p className="text-xs text-red-600">
                                {editRewardError.rewards?.[inx]?.rewardAmtText
                                  ? editRewardError.rewards?.[inx]
                                      ?.rewardAmtText?.message
                                  : ""}
                              </p>
                              <TranslationsBox
                                data={
                                  fetchedDoc?.rewards[inx]?.rewardAmtText ??
                                  null
                                }
                              />
                            </>
                          )}
                        />
                      </div>

                      <div className="flex items-center justify-center">
                        <button
                          type="button"
                          className="p-2 text-xl -mt-5 text-red-600 cursor-pointer border border-slate-400 rounded-md hover:bg-slate-200"
                          onClick={() => deleteRewardRow(inx)}
                        >
                          <FaTrash />
                        </button>
                      </div>
                    </div>

                    {/* Bumper Reward */}
                    {(inx + 1) % 7 === 0 && rwd.bumperReward && (
                      <div
                        key={`reward-day-${inx}`}
                        className="flex gap-x-4 mb-2"
                      >
                        {/* Bumper Reward Id*/}
                        <div className="w-full flex flex-col gap-y-2">
                          {rwd.bumperReward &&
                            rwd.bumperReward.bumperRewardIds &&
                            rwd.bumperReward &&
                            rwd.bumperReward.bumperRewardIds.map((_, bInx) => (
                              <div
                                key={`bumper-reward-day-rewardId-${bInx}`}
                                className="w-full flex flex-col justify-center"
                              >
                                <Controller
                                  name={`rewards.${inx}.bumperReward.bumperRewardIds.${bInx}`}
                                  control={editRewardControl}
                                  render={({
                                    field: { onChange, value, name },
                                  }) => (
                                    <>
                                      <div className="relative">
                                        <TextField
                                          type="text"
                                          size={
                                            rwd.bumperReward &&
                                            rwd.bumperReward.bumperRewardIds &&
                                            rwd.bumperReward.bumperRewardIds
                                              .length > 1
                                              ? "small"
                                              : "medium"
                                          }
                                          fullWidth
                                          label="Bumper GameData Id"
                                          variant="outlined"
                                          name={name}
                                          value={value}
                                          onChange={onChange}
                                          disabled={adding}
                                        />

                                        {bInx === 0 ? (
                                          <button
                                            type="button"
                                            className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-primary p-2 cursor-pointer"
                                            onClick={() =>
                                              addExtraRewardsEditMode(inx, true)
                                            }
                                          >
                                            <FaCirclePlus />
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            className="absolute top-1/2 -translate-y-1/2 right-0  text-xl text-red-600 p-2 cursor-pointer"
                                            onClick={() =>
                                              removeExtraRewardEditMode(
                                                inx,
                                                bInx,
                                                true,
                                              )
                                            }
                                          >
                                            <FaTrashAlt />
                                          </button>
                                        )}
                                      </div>

                                      <p className="min-h-5 text-xs text-red-600">
                                        {editRewardError.rewards?.[inx]
                                          ?.bumperReward?.bumperRewardIds?.[
                                          bInx
                                        ]
                                          ? editRewardError.rewards?.[inx]
                                              ?.bumperReward?.bumperRewardIds?.[
                                              bInx
                                            ]?.message
                                          : ""}
                                      </p>
                                    </>
                                  )}
                                />
                              </div>
                            ))}
                        </div>

                        {/* Bumper Title Text */}
                        <div className="w-full flex flex-col justify-center">
                          <Controller
                            name={`rewards.${inx}.bumperReward.bmpTitleText`}
                            control={editRewardControl}
                            render={({ field: { onChange, value, name } }) => (
                              <>
                                <div className="relative">
                                  <TextField
                                    type="text"
                                    fullWidth
                                    label="Bumper title text"
                                    variant="outlined"
                                    name={name}
                                    value={value}
                                    onChange={onChange}
                                    disabled={adding}
                                  />
                                </div>

                                <p className="text-xs text-red-600">
                                  {editRewardError.rewards?.[inx]?.bumperReward
                                    ?.bmpTitleText
                                    ? editRewardError.rewards?.[inx]
                                        ?.bumperReward?.bmpTitleText?.message
                                    : ""}
                                </p>
                                <TranslationsBox
                                  data={
                                    fetchedDoc?.rewards[inx]?.bumperReward
                                      ?.bmpTitleText ?? null
                                  }
                                />
                              </>
                            )}
                          />
                        </div>

                        {/* Bumper Amount Text */}
                        <div className="w-full flex flex-col justify-center">
                          <Controller
                            name={`rewards.${inx}.bumperReward.bmpAmtText`}
                            control={editRewardControl}
                            render={({ field: { onChange, value, name } }) => (
                              <>
                                <div className="relative">
                                  <TextField
                                    type="text"
                                    fullWidth
                                    label="Bumper amount text"
                                    variant="outlined"
                                    name={name}
                                    value={value}
                                    onChange={onChange}
                                    disabled={adding}
                                  />
                                </div>

                                <p className="text-xs text-red-600">
                                  {editRewardError.rewards?.[inx]?.bumperReward
                                    ?.bmpAmtText
                                    ? editRewardError.rewards?.[inx]
                                        ?.bumperReward?.bmpAmtText?.message
                                    : ""}
                                </p>

                                <TranslationsBox
                                  data={
                                    fetchedDoc?.rewards[inx]?.bumperReward
                                      ?.bmpAmtText ?? null
                                  }
                                />
                              </>
                            )}
                          />
                        </div>
                      </div>
                    )}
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
