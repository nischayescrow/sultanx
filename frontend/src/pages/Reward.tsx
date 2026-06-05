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
import Switch from "@mui/material/Switch";
import { PaginationOption } from "../components/common/Constants";
import {
  addMainReward,
  deleteMainReward,
  editMainReward,
  fetchMainReward,
  searchRewardDocs,
} from "../features/reward/services/reward.service";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";
import {
  AddMainRewardSchema,
  EditMainRewardSchema,
  RewardCurrType,
  type AddMainRewardSchemaType,
  type EditMainRewardSchemaType,
} from "../features/reward/schemas/reward.schema";
import type {
  RewardDocType,
  RewardFullDocType,
} from "../features/reward/reward.type";
import { CapitalizeIt } from "../utils/helperFunctions";
import TranslationsBox from "../components/ui/TranslationsBox";

const Reward = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingReward, setFetchingReward] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalRewards, setTotalRewards] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rewards, setRewards] = useState([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<RewardFullDocType | null>(null);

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
      field: "reward_type",
      headerName: "Reward Type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: ({ value }) => (
        <>
          {value === 0 && <p>Item</p>}

          {value === 1 && <p>Currency</p>}
        </>
      ),
    },
    {
      field: "image_no",
      headerName: "Image No.",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "item_id",
      headerName: "Item id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "item_name",
      headerName: "Item Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "item_type",
      headerName: "Item Type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "currency_name",
      headerName: "Currency Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 150,
    },
    {
      field: "currency_type",
      headerName: "Currency Type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 150,
    },
    {
      field: "quantity",
      headerName: "Quantity",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "isConsumable",
      headerName: "Is Consumable",
      type: "boolean",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {!value && <p className="text-red-600 font-semibold">No</p>}

          {value && <p className="text-green-600 font-semibold">Yes</p>}
        </>
      ),
    },
    {
      field: "isTradable",
      headerName: "Is Tradable",
      type: "boolean",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {!value && <p className="text-red-600 font-semibold">No</p>}

          {value && <p className="text-green-600 font-semibold">Yes</p>}
        </>
      ),
    },
    {
      field: "expiresAt",
      headerName: "Expires At",
      type: "string",
      width: 150,
      headerAlign: "left",
      align: "center",
      renderCell: ({ value }) => (
        <>{value ? `${new Date(value).toLocaleDateString("en-IN")}` : "-"}</>
      ),
    },
    {
      field: "isActive",
      headerName: "Is Active",
      type: "boolean",
      width: 130,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {!value && <p className="text-red-600 font-semibold">Not Active</p>}

          {value && <p className="text-green-600 font-semibold">Active</p>}
        </>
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
    const getAllRes = await searchRewardDocs(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    console.log("getAllRes: ", getAllRes);

    if (getAllRes) {
      setTotalRewards(getAllRes.data.total);
      setRewards(getAllRes.data.data);
    } else {
      setRewards([]);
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
    watch: watchAddReward,
    setValue: addRewardSetVal,
    reset: addRewardReset,
    formState: { errors: addRewardError },
  } = useForm({
    resolver: zodResolver(AddMainRewardSchema),
    defaultValues: {
      reward_type: -1,
      item_id: "",
      currency_name: "",
      currency_type: "",
      image_no: "",
      quantity: "",
      isConsumable: false,
      isTradable: false,
      expiresAt: null,
    },
  });

  const rewardType = watchAddReward("reward_type");

  useEffect(() => {
    if (rewardType === 0) {
      addRewardSetVal("currency_name", "");
      addRewardSetVal("currency_type", "");
    } else {
      addRewardSetVal("item_id", "");
    }
  }, [rewardType]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addRewardReset();
    }
  };

  const handleAddReward = async (data: AddMainRewardSchemaType) => {
    // console.log(data);

    const payload: RewardDocType = {
      reward_type: data.reward_type,
      image_no: data.image_no,
      quantity: data.quantity,
      isConsumable: data.isConsumable,
      isTradable: data.isTradable,
      expiresAt: data.expiresAt,
    };

    if (payload.reward_type === 0) {
      payload.item_id = data.item_id;
    }

    if (payload.reward_type === 1) {
      payload.currency = {
        name: data.currency_name as string,
        type: data.currency_type as string,
      };
    }

    if (payload.expiresAt) {
      payload.expiresAt.setUTCHours(0, 0, 0, 0);
    }

    console.log(payload);

    setAdding(true);
    const addRes = await addMainReward(payload);
    setTimeout(() => {
      setAdding(false);

      console.log(addRes);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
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
    watch: editRewardWatch,
    setValue: editRewardSetVal,
    formState: { errors: editRewardError },
  } = useForm({
    resolver: zodResolver(EditMainRewardSchema),
    defaultValues: {
      reward_type: -1,
      item_id: "",
      currency_name: "",
      currency_type: "",
      image_no: "",
      quantity: "",
      isConsumable: false,
      isTradable: false,
      expiresAt: null,
      isActive: false,
    },
  });

  const editRewardType = editRewardWatch("reward_type");

  useEffect(() => {
    if (editRewardType === 0) {
      editRewardSetVal("currency_name", "");
      editRewardSetVal("currency_type", "");
    } else {
      editRewardSetVal("item_id", "");
    }
  }, [editRewardType]);

  const openEditDialog = async (item_id: string) => {
    setFetchingReward(true);
    if (item_id) {
      const fetchItem = await fetchMainReward(item_id);

      console.log("fetchItem: ", fetchItem);

      if (fetchItem && fetchItem.data.data) {
        setFetchedDoc(fetchItem.data.data);

        editRewardSetVal("reward_type", fetchItem.data.data.reward_type);

        if (fetchItem.data.data.reward_type === 0) {
          editRewardSetVal("item_id", fetchItem.data.data.item_id);
        } else {
          editRewardSetVal(
            "currency_name",
            fetchItem.data.data.currency_name.en,
          );
          editRewardSetVal("currency_type", fetchItem.data.data.currency_type);
        }

        editRewardSetVal("image_no", fetchItem.data.data.image_no);
        editRewardSetVal("quantity", fetchItem.data.data.quantity);
        editRewardSetVal("isConsumable", fetchItem.data.data.isConsumable);
        editRewardSetVal("isTradable", fetchItem.data.data.isTradable);
        if (fetchItem.data.data.expiresAt) {
          editRewardSetVal(
            "expiresAt",
            new Date(fetchItem.data.data.expiresAt),
          );
        }
        editRewardSetVal("isActive", fetchItem.data.data.isActive);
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

  const handleSaveReward = async (data: EditMainRewardSchemaType) => {
    if (!editDialog.id) {
      toast.error("Item id do not found!");
      throw new Error("Item id do not found!");
    }

    console.log(data);

    const payload: RewardDocType = {
      reward_type: data.reward_type,
      image_no: data.image_no as number,
      quantity: data.quantity,
      isConsumable: data.isConsumable,
      isTradable: data.isTradable,
      expiresAt: data.expiresAt,
      isActive: data.isActive,
    };

    if (payload.reward_type === 0) {
      payload.item_id = data.item_id;
    }

    if (payload.reward_type === 1) {
      payload.currency = {
        name: data.currency_name as string,
        type: data.currency_type as string,
      };
    }

    if (payload.expiresAt) {
      console.log(payload.expiresAt);
      payload.expiresAt.setUTCHours(0, 0, 0, 0);
    }

    setAdding(true);
    const editRes = await editMainReward(editDialog.id, payload);
    setAdding(false);

    console.log(editRes);

    if (editRes && editRes.status === 200) {
      toast.success(editRes.data.message);
      handleRewardSearch(searchText);
      closeEditDialog();
    }
  };

  // // <==================== Delete user ====================>
  const handleDeleteReward = async () => {
    if (!editDialog.id) {
      toast.error("Reward id do not found!");
      throw new Error("Reward id do not found!");
    }

    setAdding(true);
    const delRes = await deleteMainReward(editDialog.id);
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
          <p className="text-xl font-bold">Rewards</p>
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
            <span>Add Reward</span>
          </button>
        </div>
      </div>

      {/* Rewards Table */}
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
            placeholder="Search for reward..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
          </button>
        </div>

        {/* Rewards Data grid */}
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
                rows={rewards}
                rowCount={totalRewards}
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

      {/* Add Item dialog */}
      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Rward Item"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addRewardSubmit(handleAddReward)}
        >
          {/* Reward Type */}
          <div className="mb-3">
            <Controller
              name="reward_type"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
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
                    <MenuItem value={-1}>Select Reward Type</MenuItem>
                    <MenuItem value={0}>Item</MenuItem>
                    <MenuItem value={1}>Currency</MenuItem>
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.reward_type
                      ? addRewardError.reward_type.message
                      : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          {rewardType === 0 && (
            <div className="mb-3">
              <Controller
                name="item_id"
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
                      {addRewardError.item_id
                        ? addRewardError.item_id.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>
          )}

          {rewardType === 1 && (
            <>
              <div className="mb-3">
                <Controller
                  name="currency_name"
                  control={addRewardControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Currency Name"
                        variant="outlined"
                        name={name}
                        value={value}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {addRewardError.currency_name
                          ? addRewardError.currency_name.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="currency_type"
                  control={addRewardControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="currency-type-select-label">
                        Currency Type
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="currency-type-select-label"
                        id="currency-type-select"
                        value={value}
                        label="Currency Type"
                        onChange={onChange}
                        disabled={adding}
                      >
                        <MenuItem value={""}>Select Currency Type</MenuItem>
                        {RewardCurrType &&
                          RewardCurrType.map((ct) => (
                            <MenuItem value={ct}>{CapitalizeIt(ct)}</MenuItem>
                          ))}
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {addRewardError.currency_type
                          ? addRewardError.currency_type.message
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>
            </>
          )}

          {/* Image no. */}
          <div className="mb-3">
            <Controller
              name="image_no"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Image No."
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.image_no
                      ? addRewardError.image_no.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Quantity. */}
          <div className="mb-3">
            <Controller
              name="quantity"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Quantity"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addRewardError.quantity
                      ? addRewardError.quantity.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Is Consumable */}
          <div className="flex flex-col">
            <p className="">Is Consumable:</p>
            <Controller
              name="isConsumable"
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
                    {addRewardError.isConsumable
                      ? addRewardError.isConsumable.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Is Tradable */}
          <div className="flex flex-col">
            <p className="">Is Tradable:</p>
            <Controller
              name="isTradable"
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
                    {addRewardError.isTradable
                      ? addRewardError.isTradable.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Expiry Date */}
          <div className="flex flex-col justify-center mb-3">
            <Controller
              name="expiresAt"
              control={addRewardControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <LocalizationProvider dateAdapter={AdapterDayjs}>
                    <DatePicker
                      label="Expiry Date"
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
                    {addRewardError.expiresAt
                      ? addRewardError.expiresAt.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3 flex gap-7">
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
          {fetchingReward && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editRewardSubmit(handleSaveReward)}
          >
            {/* Reward Type */}
            <div className="mb-3">
              <Controller
                name="reward_type"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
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
                      <MenuItem value={-1}>Select Reward Type</MenuItem>
                      <MenuItem value={0}>Item</MenuItem>
                      <MenuItem value={1}>Currency</MenuItem>
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.reward_type
                        ? editRewardError.reward_type.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {editRewardType === 0 && (
              <div className="mb-3">
                <Controller
                  name="item_id"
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
                        {editRewardError.item_id
                          ? editRewardError.item_id.message
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>
            )}

            {editRewardType === 1 && (
              <>
                <div className="mb-3">
                  <Controller
                    name="currency_name"
                    control={editRewardControl}
                    render={({ field: { onChange, value, name } }) => (
                      <>
                        <TextField
                          type="text"
                          fullWidth
                          size="small"
                          label="Currency Name"
                          variant="outlined"
                          name={name}
                          value={value}
                          onChange={onChange}
                          disabled={adding}
                        />
                        <p className="text-sm text-red-600">
                          {editRewardError.currency_name
                            ? editRewardError.currency_name.message
                            : ""}
                        </p>

                        <TranslationsBox
                          data={
                            fetchedDoc && fetchedDoc.currency_name
                              ? fetchedDoc.currency_name
                              : null
                          }
                        />
                      </>
                    )}
                  />
                </div>

                <div className="mb-3">
                  <Controller
                    name="currency_type"
                    control={editRewardControl}
                    render={({ field: { onChange, value, name } }) => (
                      <FormControl fullWidth size="small">
                        <InputLabel id="currency-type-select-label">
                          Currency Type
                        </InputLabel>
                        <Select
                          name={name}
                          labelId="currency-type-select-label"
                          id="currency-type-select"
                          value={value}
                          label="Currency Type"
                          onChange={onChange}
                          disabled={adding}
                        >
                          <MenuItem value={-1}>Select Currency Type</MenuItem>
                          {RewardCurrType &&
                            RewardCurrType.map((ct) => (
                              <MenuItem value={ct}>{CapitalizeIt(ct)}</MenuItem>
                            ))}
                        </Select>
                        <p className="min-h-5 text-sm text-red-600">
                          {editRewardError.currency_type
                            ? editRewardError.currency_type.message
                            : ""}
                        </p>
                      </FormControl>
                    )}
                  />
                </div>
              </>
            )}

            {/* Image No. */}
            <div className="mb-3">
              <Controller
                name="image_no"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Image No."
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.image_no
                        ? editRewardError.image_no.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Quantity. */}
            <div className="mb-3">
              <Controller
                name="quantity"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Quantity"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editRewardError.quantity
                        ? editRewardError.quantity.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Is Consumable */}
            <div className="flex flex-col">
              <p className="">Is Consumable:</p>
              <Controller
                name="isConsumable"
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
                      {editRewardError.isConsumable
                        ? editRewardError.isConsumable.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Is Tradable */}
            <div className="flex flex-col">
              <p className="">Is Tradable:</p>
              <Controller
                name="isTradable"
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
                      {editRewardError.isTradable
                        ? editRewardError.isTradable.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Is Active */}
            <div className="flex flex-col">
              <p className="">Is Active:</p>
              <Controller
                name="isActive"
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
                      {editRewardError.isTradable
                        ? editRewardError.isTradable.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Expiry Date */}
            <div className="flex flex-col justify-center mb-3">
              <Controller
                name="expiresAt"
                control={editRewardControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <LocalizationProvider dateAdapter={AdapterDayjs}>
                      <DatePicker
                        label="Expiry Date"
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
                      {editRewardError.expiresAt
                        ? editRewardError.expiresAt.message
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
                  {adding ? "Saving..." : "Save Reward"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete Item confirmation */}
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

export default Reward;
