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
import { PaginationOption } from "../components/common/Constants";
import { searchRewardDocs } from "../features/reward/services/reward.service";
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

const CustomRoom = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalRanks, setTotalRanks] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 20,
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
      field: "room_id",
      headerName: "Room Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "room_type",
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
      field: "reward_id",
      headerName: "Reward id",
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

  // <==================== GetAllUsers OR SearchUser ====================>
  const searchRank = async (text: string = "") => {
    setLoading(true);
    const getAllRes = await searchRanks(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    console.log("getAllRes: ", getAllRes);

    if (getAllRes) {
      setTotalRanks(getAllRes.data.total);
      setRanks(getAllRes.data.data);
    } else {
      setRanks([]);
    }
  };

  const handleSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchRank(text);
    }, 500);
  };

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>
  // let {
  //   control: addRankControl,
  //   handleSubmit: addRankSubmit,
  //   watch: addRankWatch,
  //   reset: addRankReset,
  //   formState: { errors: addRankError },
  // } = useForm({
  //   resolver: zodResolver(AddRankSchema),
  //   defaultValues: {
  //     rank: 0,
  //     xpToRank: 0,
  //     displayName: "",
  //     reward_id: "",
  //   },
  // });

  // const watchRewardInAddForm = addRankWatch("reward_id");

  // const fetchReward = async (reward_id: string) => {
  //   console.log("reward_id: ", reward_id);

  //   if (reward_id) {
  //     const fetchReward = await searchRewardDocs(reward_id, 10, 0);

  //     if (fetchReward?.data.data[0]) {
  //       setReward(
  //         fetchReward?.data.data[0].item_name ??
  //           fetchReward?.data.data[0].currency_name,
  //       );
  //     }
  //   }
  // };

  // useEffect(() => {
  //   console.log(watchRewardInAddForm);
  //   fetchReward(watchRewardInAddForm);
  // }, [watchRewardInAddForm]);

  // const openAddDialog = () => {
  //   setAddDialog(true);
  // };

  // const closeAddDialog = () => {
  //   if (!adding) {
  //     setAddDialog(false);
  //     addRankReset();
  //     setReward(null);
  //   }
  // };

  // const handleAddRank = async (data: AddRankSchemaType) => {
  //   console.log(data);
  //   setAdding(true);
  //   const addLevelRes = await addRank(data);
  //   setTimeout(() => {
  //     setAdding(false);

  //     console.log(addLevelRes);

  //     if (addLevelRes && addLevelRes.status === 201) {
  //       toast.success(addLevelRes.data.message);
  //       handleSearch(searchText);
  //       closeAddDialog();
  //     }
  //   }, 300);
  // };

  // // <==================== Edit Mode ====================>
  // let {
  //   control: editRankControl,
  //   handleSubmit: editRankSubmit,
  //   reset: editRankReset,
  //   watch: editRankWatch,
  //   setValue: editRankSetVal,
  //   formState: { errors: editRankError },
  // } = useForm({
  //   resolver: zodResolver(EditRankSchema),
  //   defaultValues: {
  //     rank: 0,
  //     xpToRank: 0,
  //     displayName: "",
  //     reward_id: "",
  //     status: "",
  //   },
  // });

  // const watchRewardInEditForm = editRankWatch("reward_id");

  // const openEditDialog = async (rank_id: string) => {
  //   console.log("rank_id: ", rank_id);
  //   setFetching(true);
  //   if (rank_id) {
  //     const fetchRank = await fetchRankById(rank_id);

  //     console.log("fetchRank: ", fetchRank);
  //     if (fetchRank && fetchRank.data.data) {
  //       setFetchedDoc(fetchRank.data.data);
  //       editRankSetVal("rank", fetchRank.data.data.rank);
  //       editRankSetVal("xpToRank", fetchRank.data.data.xpToRank);
  //       editRankSetVal("displayName", fetchRank.data.data.displayName.en);
  //       editRankSetVal("reward_id", fetchRank.data.data.reward_id);
  //       editRankSetVal("status", fetchRank.data.data.status);
  //     }
  //   }
  //   setFetching(false);
  // };

  // useEffect(() => {
  //   console.log(watchRewardInEditForm);
  //   if (watchRewardInEditForm) fetchReward(watchRewardInEditForm);
  // }, [watchRewardInEditForm]);

  // const closeEditDialog = () => {
  //   if (!adding) {
  //     setEditDialog({
  //       status: false,
  //       actionType: null,
  //       id: null,
  //     });
  //     editRankReset();
  //     setReward(null);
  //   }
  // };

  // const handleSaveRank = async (data: any) => {
  //   if (!editDialog.id) {
  //     toast.error("Rank id do not found!");
  //     throw new Error("Rank id do not found!");
  //   }

  //   console.log(data);
  //   setAdding(true);
  //   const editRankRes = await editRank(editDialog.id, data);
  //   setAdding(false);

  //   console.log(editRankRes);

  //   if (editRankRes && editRankRes.status === 200) {
  //     toast.success(editRankRes.data.message);
  //     handleSearch(searchText);
  //     closeEditDialog();
  //   }
  // };

  // // <==================== Delete user ====================>
  // const handleDeleteRank = async () => {
  //   if (!editDialog.id) {
  //     toast.error("Rank id do not found!");
  //     throw new Error("Rank id do not found!");
  //   }

  //   setAdding(true);
  //   const delRankRes = await deleteRank(editDialog.id);
  //   setAdding(false);

  //   console.log(delRankRes);

  //   if (delRankRes && delRankRes.status === 200) {
  //     toast.success(delRankRes.data.message);
  //     handleSearch(searchText);
  //     closeEditDialog();
  //   }
  // };

  // useEffect(() => {
  //   if (editDialog && editDialog.status && editDialog.id) {
  //     switch (editDialog.actionType) {
  //       case "edit": {
  //         openEditDialog(editDialog.id);
  //         break;
  //       }
  //       case "delete": {
  //         break;
  //       }
  //     }
  //   }
  // }, [editDialog]);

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
          <p className="text-xl font-bold">Custom Rooms</p>
          <p>Manage your custom rooms and player results</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer p-2 rounded-sm text-white flex items-center gap-1"
          >
            <LuFilter />
            <span>Filter</span>
          </button>
        </div>
      </div>

      {/* Room Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search room.. */}
        <div className="relative m-4 ms-0">
          <input
            type="text"
            value={searchText}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setSearchText(event.target.value)
            }
            className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
            placeholder="Search for room id/match id/user id..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
          </button>
        </div>

        {/* Room Data grid */}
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
      </div>
    </div>
  );
};

export default CustomRoom;
