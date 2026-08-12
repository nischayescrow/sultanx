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
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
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
  addGameData,
  deleteGameData,
  editGameData,
  fetchGameDataById,
  searchGameDataDocs,
} from "../features/game-data/services/game-data.service";
import { fetchAssetDataById } from "../features/asset-data/services/asset-data.service";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";
import {
  AddGameDataSchema,
  EditGameDataSchema,
  GameDataSourceOptions,
  type AddGameDataSchemaType,
  type EditGameDataSchemaType,
} from "../features/game-data/schemas/game-data.schema";
import type {
  GameDataDoc,
  GameDataFullDoc,
} from "../features/game-data/game-data.type";
import {
  AssetRarity,
  AssetType,
} from "../features/asset-data/schemas/asset-data.schema";
import { CapitalizeIt } from "../utils/helperFunctions";

const formatSource = (source: number) => {
  const match = GameDataSourceOptions.find((opt) => opt.value === source);
  return match?.label ?? "-";
};

const resolveAssetName = async (assetRefId?: string) => {
  if (!assetRefId?.trim()) return null;

  const res = await fetchAssetDataById(assetRefId.trim());
  if (!res?.data?.data) return null;

  const name = res.data.data.assetName;
  return typeof name === "string" ? name : (name?.en ?? null);
};

const AssetRefNamePreview = ({ assetRefId }: { assetRefId?: string }) => {
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadPreview = async () => {
      if (!assetRefId?.trim()) {
        setPreview(null);
        return;
      }

      try {
        const name = await resolveAssetName(assetRefId);
        if (!cancelled) setPreview(name);
      } catch {
        if (!cancelled) setPreview(null);
      }
    };

    loadPreview();

    return () => {
      cancelled = true;
    };
  }, [assetRefId]);

  if (!preview) return null;

  return <p className="text-xs text-slate-600 mt-1 mb-1">Asset: {preview}</p>;
};

const GameData = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingDoc, setFetchingDoc] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState<Record<string, any>>({});

  const [totalRows, setTotalRows] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [rows, setRows] = useState<GameDataDoc[]>([]);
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
  const [addAssetPreview, setAddAssetPreview] = useState<string | null>(null);
  const [editAssetPreview, setEditAssetPreview] = useState<string | null>(null);

  const columns: GridColDef[] = [
    {
      field: "id",
      headerName: "Game Data Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "source",
      headerName: "Source",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 110,
      renderCell: ({ value }) => <>{formatSource(value)}</>,
    },
    {
      field: "assetRefId",
      headerName: "Asset Ref Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "assetName",
      headerName: "Asset Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 250,
    },
    {
      field: "assetType",
      headerName: "Asset Type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 130,
      valueGetter: (_value, row) => row.assetData?.assetType ?? null,
      renderCell: (params) =>
        params.value
          ? CapitalizeIt(String(params.value).replaceAll("_", " "))
          : "-",
    },
    {
      field: "assetId",
      headerName: "Asset ID",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
      valueGetter: (_value, row) => row.assetData?.assetId ?? null,
      renderCell: (params) =>
        params.value === undefined || params.value === null
          ? "-"
          : params.value,
    },
    {
      field: "assetRarity",
      headerName: "Asset Rarity",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 120,
      valueGetter: (_value, row) => row.assetData?.rarity ?? null,
      renderCell: (params) =>
        params.value ? CapitalizeIt(String(params.value)) : "-",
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
        params.value
          ? `${new Date(params.value).toLocaleString("en-IN")}`
          : "-",
    },
    {
      field: "updatedAt",
      headerName: "Updated At",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        params.value
          ? `${new Date(params.value).toLocaleString("en-IN")}`
          : "-",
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

  const searchRows = async (text: string = "") => {
    setLoading(true);
    try {
      const getAllRes = await searchGameDataDocs({
        text: text || undefined,
        limit: paginationModel.pageSize,
        page: paginationModel.page,
        ...filters,
      });

      setTotalRows(getAllRes.data.total);
      setRows(getAllRes.data.data);
    } catch (error: any) {
      setRows([]);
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
      await searchRows(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchRows(searchText);
  };

  const handleResetFilters = () => {
    setFilters({});
    setSearchText("");
  };

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText, filters]);

  useEffect(() => {
    setPaginationModel((prev) => ({ ...prev, page: 0 }));
  }, [searchText, filters]);

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addError },
  } = useForm({
    resolver: zodResolver(AddGameDataSchema),
    defaultValues: {
      source: -1,
      assetRefId: "",
      quantity: "" as unknown as number,
      isConsumable: false,
      isTradable: false,
      expiresAt: null,
      comboItems: [],
    },
  });

  const {
    fields: addComboFields,
    append: addComboAppend,
    remove: addComboRemove,
  } = useFieldArray({
    control: addControl,
    name: "comboItems",
  });

  const addAssetRefId = useWatch({ control: addControl, name: "assetRefId" });

  useEffect(() => {
    const loadPreview = async () => {
      if (!addAssetRefId || addAssetRefId.trim().length < 1) {
        setAddAssetPreview(null);
        return;
      }
      const res = await fetchAssetDataById(addAssetRefId.trim());
      if (res?.data?.data) {
        const name = res.data.data.assetName;
        setAddAssetPreview(
          typeof name === "string" ? name : (name?.en ?? null),
        );
      } else {
        setAddAssetPreview(null);
      }
    };
    loadPreview();
  }, [addAssetRefId]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset();
      setAddAssetPreview(null);
    }
  };

  const handleAdd = async (data: AddGameDataSchemaType) => {
    setAdding(true);
    try {
      const addRes = await addGameData(data);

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

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    setValue: editSetVal,
    formState: { errors: editError },
  } = useForm({
    resolver: zodResolver(EditGameDataSchema),
    defaultValues: {
      source: -1,
      assetRefId: "",
      quantity: "" as unknown as number,
      isConsumable: false,
      isTradable: false,
      expiresAt: null,
      comboItems: [],
      isActive: false,
    },
  });

  const {
    fields: editComboFields,
    append: editComboAppend,
    remove: editComboRemove,
    replace: editComboReplace,
  } = useFieldArray({
    control: editControl,
    name: "comboItems",
  });

  const editAssetRefId = useWatch({ control: editControl, name: "assetRefId" });

  useEffect(() => {
    const loadPreview = async () => {
      if (!editAssetRefId || editAssetRefId.trim().length < 1) {
        setEditAssetPreview(null);
        return;
      }
      const res = await fetchAssetDataById(editAssetRefId.trim());
      if (res?.data?.data) {
        const name = res.data.data.assetName;
        setEditAssetPreview(
          typeof name === "string" ? name : (name?.en ?? null),
        );
      } else {
        setEditAssetPreview(null);
      }
    };
    loadPreview();
  }, [editAssetRefId]);

  const openEditDialog = async (id: string) => {
    setFetchingDoc(true);
    try {
      if (id) {
        const fetchRes = await fetchGameDataById(id);

        if (fetchRes && fetchRes.data.data) {
          const doc: GameDataFullDoc = fetchRes.data.data;
          setEditAssetPreview(
            doc.assetData?.assetName
              ? typeof doc.assetData.assetName === "string"
                ? doc.assetData.assetName
                : doc.assetData.assetName.en
              : null,
          );
          editSetVal("source", doc.source);
          editSetVal("assetRefId", doc.assetRefId);
          editSetVal("quantity", doc.quantity);
          editSetVal("isConsumable", doc.isConsumable);
          editSetVal("isTradable", doc.isTradable);
          editSetVal(
            "expiresAt",
            doc.expiresAt ? new Date(doc.expiresAt) : null,
          );
          editSetVal("isActive", doc.isActive);
          editComboReplace(
            (doc.comboItems ?? []).map((item) => ({
              assetRefId: item.assetRefId,
              quantity: item.quantity,
            })),
          );
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingDoc(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editReset();
      setEditAssetPreview(null);
    }
  };

  const handleSave = async (data: EditGameDataSchemaType) => {
    if (!editDialog.id) {
      toast.error("Game data id not found!");
      return;
    }

    setAdding(true);
    try {
      const editRes = await editGameData(editDialog.id, data);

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

  const handleDelete = async () => {
    if (!editDialog.id) {
      toast.error("Game data id not found!");
      return;
    }

    setAdding(true);
    try {
      const delRes = await deleteGameData(editDialog.id);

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

  return (
    <div className="flex-1 flex flex-col">
      {/* Header */}
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{
          boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
        }}
      >
        <div>
          <p className="text-xl font-bold">Game Data</p>
          <p>Manage your game data</p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white flex items-center gap-1 text-lg"
            onClick={openAddDialog}
          >
            <FiPlus />
            <span>Add Game Data</span>
          </button>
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

      {/* Search and Data Grid */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search for game data..."
            />

            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>
        </div>

        <div className="flex justify-between items-center gap-x-5 my-5">
          <div className="flex gap-x-5 flex-wrap">
            <div className="min-w-36">
              <FormControl fullWidth>
                <InputLabel id="source-select-label">Source</InputLabel>
                <Select
                  size="small"
                  labelId="source-select-label"
                  id="source-select"
                  label="Source"
                  value={filters.source ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      source: event.target.value,
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {GameDataSourceOptions.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-45">
              <FormControl fullWidth>
                <InputLabel id="asset-type-select-label">Asset Type</InputLabel>
                <Select
                  size="small"
                  labelId="asset-type-select-label"
                  id="asset-type-select"
                  label="Asset Type"
                  value={filters.assetType ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      assetType: event.target.value,
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {AssetType.map((type) => (
                    <MenuItem key={type} value={type}>
                      {CapitalizeIt(type.replaceAll("_", " "))}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-40">
              <FormControl fullWidth>
                <InputLabel id="asset-rarity-select-label">
                  Asset Rarity
                </InputLabel>
                <Select
                  size="small"
                  labelId="asset-rarity-select-label"
                  id="asset-rarity-select"
                  label="Asset Rarity"
                  value={filters.assetRarity ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      assetRarity: event.target.value,
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {AssetRarity.map((rarity) => (
                    <MenuItem key={rarity} value={rarity}>
                      {CapitalizeIt(rarity)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-30">
              <FormControl fullWidth>
                <InputLabel id="is-active-select-label">Is Active</InputLabel>
                <Select
                  size="small"
                  labelId="is-active-select-label"
                  id="is-active-select"
                  label="Is Active"
                  value={filters.isActive ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      isActive: event.target.value,
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  <MenuItem value="true">Yes</MenuItem>
                  <MenuItem value="false">No</MenuItem>
                </Select>
              </FormControl>
            </div>
          </div>

          <button
            type="button"
            className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white text-lg shrink-0"
            onClick={handleResetFilters}
          >
            <span>Reset</span>
          </button>
        </div>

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
                rows={rows}
                rowCount={totalRows}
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

      {/* Add Game Data Dialog */}
      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Game Data"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addSubmit(handleAdd)}
        >
          <div className="mb-3">
            <Controller
              name="source"
              control={addControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="source-select-label">Source</InputLabel>
                  <Select
                    name={name}
                    labelId="source-select-label"
                    id="source-select"
                    value={value}
                    label="Source"
                    onChange={onChange}
                    disabled={adding}
                  >
                    <MenuItem value={-1}>Select Source</MenuItem>
                    {GameDataSourceOptions.map((opt) => (
                      <MenuItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </MenuItem>
                    ))}
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addError.source ? addError.source.message : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="assetRefId"
              control={addControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Asset Ref Id"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  {addAssetPreview && (
                    <p className="text-sm text-green-700 mt-1">
                      Asset: {addAssetPreview}
                    </p>
                  )}
                  <p className="min-h-5 text-sm text-red-600">
                    {addError.assetRefId ? addError.assetRefId.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="quantity"
              control={addControl}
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
                    {addError.quantity ? addError.quantity.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="flex flex-col">
            <p className="">Is Consumable:</p>
            <Controller
              name="isConsumable"
              control={addControl}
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
                    {addError.isConsumable ? addError.isConsumable.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="flex flex-col">
            <p className="">Is Tradable:</p>
            <Controller
              name="isTradable"
              control={addControl}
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
                    {addError.isTradable ? addError.isTradable.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="flex flex-col justify-center mb-3">
            <Controller
              name="expiresAt"
              control={addControl}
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
                        else onChange(null);
                      }}
                      disabled={adding}
                    />
                  </LocalizationProvider>
                  <p className="min-h-5 text-sm text-red-600">
                    {addError.expiresAt ? addError.expiresAt.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <div className="flex items-center justify-between mb-2">
              <p className="font-semibold text-sm">Combo Items (optional)</p>
              <Button
                type="button"
                size="small"
                variant="outlined"
                disabled={adding}
                onClick={() => addComboAppend({ assetRefId: "", quantity: 1 })}
              >
                Add Item
              </Button>
            </div>
            {addComboFields.map((field, index) => (
              <div key={field.id} className="mb-3">
                <div className="flex gap-2 items-start">
                  <Controller
                    name={`comboItems.${index}.assetRefId`}
                    control={addControl}
                    render={({ field: { onChange, value, name } }) => (
                      <div className="flex-1">
                        <TextField
                          type="text"
                          fullWidth
                          size="small"
                          label="Asset Ref Id"
                          variant="outlined"
                          name={name}
                          value={value ?? ""}
                          onChange={onChange}
                          disabled={adding}
                          error={Boolean(
                            addError.comboItems?.[index]?.assetRefId,
                          )}
                          helperText={
                            addError.comboItems?.[index]?.assetRefId?.message ||
                            ""
                          }
                        />
                        <AssetRefNamePreview assetRefId={value} />
                      </div>
                    )}
                  />
                  <Controller
                    name={`comboItems.${index}.quantity`}
                    control={addControl}
                    render={({ field: { onChange, value, name } }) => (
                      <TextField
                        type="number"
                        size="small"
                        label="Qty"
                        variant="outlined"
                        name={name}
                        value={value ?? 1}
                        onChange={onChange}
                        disabled={adding}
                        sx={{ width: 100 }}
                        error={Boolean(addError.comboItems?.[index]?.quantity)}
                      />
                    )}
                  />
                  <Button
                    type="button"
                    color="error"
                    disabled={adding}
                    onClick={() => addComboRemove(index)}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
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
                {adding ? "Adding..." : "Add Game Data"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit Game Data Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Game Data"
      >
        <div className="relative">
          {fetchingDoc && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editSubmit(handleSave)}
          >
            <div className="mb-3">
              <Controller
                name="source"
                control={editControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="edit-source-select-label">
                      Source
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="edit-source-select-label"
                      id="edit-source-select"
                      value={value}
                      label="Source"
                      onChange={onChange}
                      disabled={adding}
                    >
                      <MenuItem value={-1}>Select Source</MenuItem>
                      {GameDataSourceOptions.map((opt) => (
                        <MenuItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editError.source ? editError.source.message : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="assetRefId"
                control={editControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Asset Ref Id"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    {editAssetPreview && (
                      <p className="text-sm text-green-700 mt-1">
                        Asset: {editAssetPreview}
                      </p>
                    )}
                    <p className="min-h-5 text-sm text-red-600">
                      {editError.assetRefId ? editError.assetRefId.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="quantity"
                control={editControl}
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
                      {editError.quantity ? editError.quantity.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="flex flex-col">
              <p className="">Is Consumable:</p>
              <Controller
                name="isConsumable"
                control={editControl}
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
                      {editError.isConsumable
                        ? editError.isConsumable.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="flex flex-col">
              <p className="">Is Tradable:</p>
              <Controller
                name="isTradable"
                control={editControl}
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
                      {editError.isTradable ? editError.isTradable.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="flex flex-col">
              <p className="">Is Active:</p>
              <Controller
                name="isActive"
                control={editControl}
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
                      {editError.isActive ? editError.isActive.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="flex flex-col justify-center mb-3">
              <Controller
                name="expiresAt"
                control={editControl}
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
                          else onChange(null);
                        }}
                        disabled={adding}
                      />
                    </LocalizationProvider>
                    <p className="min-h-5 text-sm text-red-600">
                      {editError.expiresAt ? editError.expiresAt.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <div className="flex items-center justify-between mb-2">
                <p className="font-semibold text-sm">Combo Items (optional)</p>
                <Button
                  type="button"
                  size="small"
                  variant="outlined"
                  disabled={adding}
                  onClick={() =>
                    editComboAppend({ assetRefId: "", quantity: 1 })
                  }
                >
                  Add Item
                </Button>
              </div>
              {editComboFields.map((field, index) => (
                <div key={field.id} className="mb-3">
                  <div className="flex gap-2 items-start">
                    <Controller
                      name={`comboItems.${index}.assetRefId`}
                      control={editControl}
                      render={({ field: { onChange, value, name } }) => (
                        <div className="flex-1">
                          <TextField
                            type="text"
                            fullWidth
                            size="small"
                            label="Asset Ref Id"
                            variant="outlined"
                            name={name}
                            value={value ?? ""}
                            onChange={onChange}
                            disabled={adding}
                            error={Boolean(
                              editError.comboItems?.[index]?.assetRefId,
                            )}
                            helperText={
                              editError.comboItems?.[index]?.assetRefId
                                ?.message || ""
                            }
                          />
                          <AssetRefNamePreview assetRefId={value} />
                        </div>
                      )}
                    />
                    <Controller
                      name={`comboItems.${index}.quantity`}
                      control={editControl}
                      render={({ field: { onChange, value, name } }) => (
                        <TextField
                          type="number"
                          size="small"
                          label="Qty"
                          variant="outlined"
                          name={name}
                          value={value ?? 1}
                          onChange={onChange}
                          disabled={adding}
                          sx={{ width: 100 }}
                          error={Boolean(
                            editError.comboItems?.[index]?.quantity,
                          )}
                        />
                      )}
                    />
                    <Button
                      type="button"
                      color="error"
                      disabled={adding}
                      onClick={() => editComboRemove(index)}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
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
                  {adding ? "Saving..." : "Save Game Data"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Game Data"
      >
        <div className="w-lg p-7">
          <p className="mb-7 text-lg font-semibold">Are you sure?</p>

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
              onClick={handleDelete}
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
                {adding ? "Deleting..." : "Delete Game Data"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default GameData;
