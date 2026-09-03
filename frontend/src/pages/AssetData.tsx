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
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import CircularProgress from "@mui/material/CircularProgress";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import {
  addAssetData,
  deleteAssetData,
  editAssetData,
  fetchAssetDataById,
  searchAssetData,
} from "../features/asset-data/services/asset-data.service";
import {
  AddAssetDataSchema,
  AssetRarity,
  AssetType,
  CurrencyTypeOptions,
  EditAssetDataSchema,
  PlateDistribution,
  PlateOwnershipModel,
  PlateTier,
  emptyAssetMetaData,
  type AddAssetDataSchemaType,
  type EditAssetDataSchemaType,
} from "../features/asset-data/schemas/asset-data.schema";
import { CapitalizeIt } from "../utils/helperFunctions";
import Switch from "@mui/material/Switch";
import type {
  AssetDataDoc,
  AssetDataFullDoc,
} from "../features/asset-data/asset-data.type";
import { PaginationOption } from "../components/common/Constants";
import TranslationsBox from "../components/ui/TranslationsBox";

const formatCurrencyType = (assetType: string, currencyType?: number) => {
  if (assetType !== "currency") return "-";
  if (currencyType === 0) return "Coin";
  if (currencyType === 1) return "Ticket";
  return "-";
};

const AssetData = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingAsset, setFetchingAsset] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState<Record<string, any>>({});

  const [totalAssets, setTotalAssets] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [assets, setAssets] = useState<AssetDataDoc[]>([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<AssetDataFullDoc | null>(null);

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
      renderCell: (params) =>
        CapitalizeIt(String(params.value).replaceAll("_", " ")),
    },
    {
      field: "assetId",
      headerName: "Asset ID",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "currencyType",
      headerName: "Currency",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: (params) =>
        formatCurrencyType(params.row.assetType, params.value),
    },
    {
      field: "rarity",
      headerName: "Rarity",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: (params) =>
        params.value ? CapitalizeIt(String(params.value)) : "-",
    },
    {
      field: "description",
      headerName: "Description",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 250,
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
      field: "isActive",
      headerName: "Status",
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

  const searchAsset = async (text: string = "") => {
    setLoading(true);
    const searchRes = await searchAssetData({
      text: text || undefined,
      limit: paginationModel.pageSize,
      page: paginationModel.page,
      ...filters,
    });

    setTimeout(() => {
      setLoading(false);
    }, 300);

    if (searchRes) {
      setTotalAssets(searchRes.data.total);
      setAssets(searchRes.data.data);
    } else {
      setAssets([]);
    }
  };

  const handleAssetSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchAsset(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchAsset(searchText);
  };

  const handleResetFilters = () => {
    setFilters({});
    setSearchText("");
  };

  useEffect(() => {
    handleAssetSearch(searchText);
  }, [paginationModel, searchText, filters]);

  useEffect(() => {
    setPaginationModel((prev) => ({ ...prev, page: 0 }));
  }, [searchText, filters]);

  const {
    control: addAssetControl,
    handleSubmit: addAssetSubmit,
    reset: addAssetReset,
    setValue: addAssetSetVal,
    formState: { errors: addAssetError },
  } = useForm({
    resolver: zodResolver(AddAssetDataSchema),
    defaultValues: {
      assetName: "",
      assetType: "",
      assetId: 0,
      rarity: "",
      description: "",
      metaData: { ...emptyAssetMetaData },
    },
  });

  const addAssetType = useWatch({
    control: addAssetControl,
    name: "assetType",
  });

  useEffect(() => {
    if (addAssetType && addAssetType !== "currency") {
      addAssetSetVal("currencyType", undefined);
    }
    if (addAssetType && addAssetType !== "number_plate_number") {
      addAssetSetVal("metaData.plateTier", "");
      addAssetSetVal("metaData.plateDistribution", "");
      addAssetSetVal("metaData.plateOwnershipModel", "");
      addAssetSetVal("metaData.displayNumber", "");
      addAssetSetVal("metaData.globalSupply", undefined);
    }
  }, [addAssetType, addAssetSetVal]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addAssetReset();
    }
  };

  const handleAddAsset = async (data: AddAssetDataSchemaType) => {
    setAdding(true);
    const addRes = await addAssetData(data);
    setTimeout(() => {
      setAdding(false);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
        handleAssetSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  const {
    control: editAssetControl,
    handleSubmit: editAssetSubmit,
    reset: editAssetReset,
    setValue: editAssetSetVal,
    formState: { errors: editAssetError },
  } = useForm({
    resolver: zodResolver(EditAssetDataSchema),
    defaultValues: {
      assetName: "",
      assetType: "",
      assetId: 0,
      rarity: "",
      description: "",
      metaData: { ...emptyAssetMetaData },
    },
  });

  const editAssetType = useWatch({
    control: editAssetControl,
    name: "assetType",
  });

  useEffect(() => {
    if (editAssetType && editAssetType !== "currency") {
      editAssetSetVal("currencyType", undefined);
    }
    if (editAssetType && editAssetType !== "number_plate_number") {
      editAssetSetVal("metaData.plateTier", "");
      editAssetSetVal("metaData.plateDistribution", "");
      editAssetSetVal("metaData.plateOwnershipModel", "");
      editAssetSetVal("metaData.displayNumber", "");
      editAssetSetVal("metaData.globalSupply", undefined);
    }
  }, [editAssetType, editAssetSetVal]);

  const openEditDialog = async (assetDataId: string) => {
    setFetchingAsset(true);
    if (assetDataId) {
      const fetchRes = await fetchAssetDataById(assetDataId);

      if (fetchRes && fetchRes.data.data) {
        const doc = fetchRes.data.data;
        setFetchedDoc(doc);

        // Atomic reset so nested metaData Controllers pick up plate fields
        // (setValue before mount was dropping them on submit).
        editAssetReset({
          assetName: doc.assetName.en,
          assetType: doc.assetType,
          assetId: doc.assetId,
          currencyType:
            doc.assetType === "currency" ? doc.currencyType : undefined,
          rarity: doc.rarity ?? "",
          description: doc.description?.en ?? "",
          metaData: {
            parentAssetId: doc.metaData?.parentAssetId,
            plateTier: doc.metaData?.plateTier ?? "",
            plateDistribution: doc.metaData?.plateDistribution ?? "",
            plateOwnershipModel: doc.metaData?.plateOwnershipModel ?? "",
            displayNumber: doc.metaData?.displayNumber ?? "",
            globalSupply: doc.metaData?.globalSupply,
          },
          isActive: doc.isActive,
        });
      }
    }
    setFetchingAsset(false);
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      setFetchedDoc(null);
      editAssetReset();
    }
  };

  const handleSaveAsset = async (data: EditAssetDataSchemaType) => {
    if (!editDialog.id) {
      toast.error("Asset id not found!");
      throw new Error("Asset id not found!");
    }

    setAdding(true);
    const editRes = await editAssetData(editDialog.id, data);
    setAdding(false);

    if (editRes && editRes.status === 200) {
      toast.success(editRes.data.message);
      handleAssetSearch(searchText);
      closeEditDialog();
    }
  };

  const handleDeleteAsset = async () => {
    if (!editDialog.id) {
      toast.error("Asset id not found!");
      return;
    }

    setAdding(true);
    try {
      const delRes = await deleteAssetData(editDialog.id);

      if (delRes && delRes.status === 200) {
        toast.success(delRes.data.message);
        handleAssetSearch(searchText);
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
      {/* Header Section */}
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{
          boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
        }}
      >
        <div>
          <p className="text-xl font-bold">Asset Data</p>
          <p>Manage game asset definitions</p>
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

      {/* Search Section */}
      <div className="flex-1 flex flex-col px-6 pb-6">
        <div className="flex items-center justify-between gap-3 m-4 ms-0">
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search assets..."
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
            <span>Add Asset</span>
          </button>
        </div>

        <div className="flex justify-between items-center gap-x-5 my-5">
          <div className="flex gap-x-5 flex-wrap">
            <div className="min-w-45">
              <FormControl fullWidth>
                <InputLabel id="asset-type-filter-label">Asset Type</InputLabel>
                <Select
                  size="small"
                  labelId="asset-type-filter-label"
                  id="asset-type-filter"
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

            <div className="min-w-36">
              <FormControl fullWidth>
                <InputLabel id="currency-filter-label">Currency</InputLabel>
                <Select
                  size="small"
                  labelId="currency-filter-label"
                  id="currency-filter"
                  label="Currency"
                  value={filters.currencyType ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      currencyType: event.target.value,
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  {CurrencyTypeOptions.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </div>

            <div className="min-w-36">
              <FormControl fullWidth>
                <InputLabel id="rarity-filter-label">Rarity</InputLabel>
                <Select
                  size="small"
                  labelId="rarity-filter-label"
                  id="rarity-filter"
                  label="Rarity"
                  value={filters.rarity ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      rarity: event.target.value,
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
                <InputLabel id="status-filter-label">Status</InputLabel>
                <Select
                  size="small"
                  labelId="status-filter-label"
                  id="status-filter"
                  label="Status"
                  value={filters.isActive ?? "all"}
                  onChange={(event) => {
                    setFilters((prev) => ({
                      ...prev,
                      isActive: event.target.value,
                    }));
                  }}
                >
                  <MenuItem value="all">All</MenuItem>
                  <MenuItem value="true">Active</MenuItem>
                  <MenuItem value="false">Not Active</MenuItem>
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
                rows={assets}
                rowCount={totalAssets}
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

      {/* Add Asset Dialog */}
      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Asset Data"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addAssetSubmit(handleAddAsset)}
        >
          <div className="mb-3">
            <Controller
              name="assetName"
              control={addAssetControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Asset Name"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addAssetError.assetName
                      ? addAssetError.assetName.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="assetType"
              control={addAssetControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="asset-type-select-label">
                    Asset Type
                  </InputLabel>
                  <Select
                    name={name}
                    labelId="asset-type-select-label"
                    id="asset-type-select"
                    value={value}
                    label="Asset Type"
                    onChange={onChange}
                    disabled={adding}
                  >
                    {AssetType.map((typ) => (
                      <MenuItem key={typ} value={typ}>
                        {CapitalizeIt(typ.replaceAll("_", " "))}
                      </MenuItem>
                    ))}
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addAssetError.assetType
                      ? addAssetError.assetType.message
                      : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="assetId"
              control={addAssetControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Asset ID"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addAssetError.assetId ? addAssetError.assetId.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {addAssetType === "currency" && (
            <div className="mb-3">
              <Controller
                name="currencyType"
                control={addAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="currency-type-select-label">
                      Currency Type
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="currency-type-select-label"
                      id="currency-type-select"
                      value={value ?? ""}
                      label="Currency Type"
                      onChange={onChange}
                      disabled={adding}
                    >
                      {CurrencyTypeOptions.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {addAssetError.currencyType
                        ? addAssetError.currencyType.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>
          )}

          <div className="mb-3">
            <Controller
              name="rarity"
              control={addAssetControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="asset-rarity-select-label">Rarity</InputLabel>
                  <Select
                    name={name}
                    labelId="asset-rarity-select-label"
                    id="asset-rarity-select"
                    value={value}
                    label="Rarity"
                    onChange={onChange}
                    disabled={adding}
                  >
                    <MenuItem value="">
                      <em>None</em>
                    </MenuItem>
                    {AssetRarity.map((rrt) => (
                      <MenuItem key={rrt} value={rrt}>
                        {CapitalizeIt(rrt)}
                      </MenuItem>
                    ))}
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addAssetError.rarity ? addAssetError.rarity.message : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="description"
              control={addAssetControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    multiline
                    minRows={3}
                    size="small"
                    label="Description"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addAssetError.description
                      ? addAssetError.description.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="metaData.parentAssetId"
              control={addAssetControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Meta: Parent Asset Id (optional)"
                    variant="outlined"
                    name={name}
                    value={value ?? ""}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addAssetError.metaData?.parentAssetId
                      ? String(addAssetError.metaData.parentAssetId.message)
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div
            className={
              addAssetType === "number_plate_number" ? "contents" : "hidden"
            }
          >
              <div className="mb-3">
                <Controller
                  name="metaData.displayNumber"
                  control={addAssetControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="text"
                        fullWidth
                        size="small"
                        label="Meta: Display Number (optional)"
                        variant="outlined"
                        name={name}
                        value={value ?? ""}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {addAssetError.metaData?.displayNumber
                          ? String(addAssetError.metaData.displayNumber.message)
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="metaData.plateTier"
                  control={addAssetControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="add-plate-tier-label">
                        Meta: Plate Tier
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="add-plate-tier-label"
                        id="add-plate-tier-select"
                        value={value ?? ""}
                        label="Meta: Plate Tier"
                        onChange={onChange}
                        disabled={adding}
                      >
                        <MenuItem value="">
                          <em>None</em>
                        </MenuItem>
                        {PlateTier.map((tier) => (
                          <MenuItem key={tier} value={tier}>
                            {CapitalizeIt(tier.replaceAll("_", " "))}
                          </MenuItem>
                        ))}
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {addAssetError.metaData?.plateTier
                          ? String(addAssetError.metaData.plateTier.message)
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="metaData.plateDistribution"
                  control={addAssetControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="add-plate-distribution-label">
                        Meta: Plate Distribution
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="add-plate-distribution-label"
                        id="add-plate-distribution-select"
                        value={value ?? ""}
                        label="Meta: Plate Distribution"
                        onChange={onChange}
                        disabled={adding}
                      >
                        <MenuItem value="">
                          <em>None</em>
                        </MenuItem>
                        {PlateDistribution.map((item) => (
                          <MenuItem key={item} value={item}>
                            {CapitalizeIt(item.replaceAll("_", " "))}
                          </MenuItem>
                        ))}
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {addAssetError.metaData?.plateDistribution
                          ? String(
                              addAssetError.metaData.plateDistribution.message,
                            )
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="metaData.plateOwnershipModel"
                  control={addAssetControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="add-plate-ownership-label">
                        Meta: Plate Ownership
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="add-plate-ownership-label"
                        id="add-plate-ownership-select"
                        value={value ?? ""}
                        label="Meta: Plate Ownership"
                        onChange={onChange}
                        disabled={adding}
                      >
                        <MenuItem value="">
                          <em>None</em>
                        </MenuItem>
                        {PlateOwnershipModel.map((item) => (
                          <MenuItem key={item} value={item}>
                            {CapitalizeIt(item.replaceAll("_", " "))}
                          </MenuItem>
                        ))}
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {addAssetError.metaData?.plateOwnershipModel
                          ? String(
                              addAssetError.metaData.plateOwnershipModel
                                .message,
                            )
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>

              <div className="mb-3">
                <Controller
                  name="metaData.globalSupply"
                  control={addAssetControl}
                  render={({ field: { onChange, value, name } }) => (
                    <>
                      <TextField
                        type="number"
                        fullWidth
                        size="small"
                        label="Meta: Global Supply (optional)"
                        variant="outlined"
                        name={name}
                        value={value ?? ""}
                        onChange={onChange}
                        disabled={adding}
                      />
                      <p className="min-h-5 text-sm text-red-600">
                        {addAssetError.metaData?.globalSupply
                          ? String(addAssetError.metaData.globalSupply.message)
                          : ""}
                      </p>
                    </>
                  )}
                />
              </div>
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
                {adding ? "Adding..." : "Add Asset"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit Asset Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Asset Data"
      >
        <div className="relative">
          {fetchingAsset && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editAssetSubmit(handleSaveAsset)}
          >
            <div className="mb-3">
              <Controller
                name="assetName"
                control={editAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Asset Name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="text-sm text-red-600">
                      {editAssetError.assetName
                        ? editAssetError.assetName.message
                        : ""}
                    </p>
                    <TranslationsBox
                      data={fetchedDoc ? fetchedDoc.assetName : null}
                    />
                  </>
                )}
              />
            </div>

            <div className="mb-5 flex items-center gap-3">
              <p>IsActive:</p>
              <Controller
                name="isActive"
                control={editAssetControl}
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
                      {editAssetError.isActive
                        ? editAssetError.isActive.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="assetType"
                control={editAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="edit-asset-type-select-label">
                      Asset Type
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="edit-asset-type-select-label"
                      id="edit-asset-type-select"
                      value={value}
                      label="Asset Type"
                      onChange={onChange}
                      disabled={adding}
                    >
                      {AssetType.map((typ) => (
                        <MenuItem key={typ} value={typ}>
                          {CapitalizeIt(typ.replaceAll("_", " "))}
                        </MenuItem>
                      ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editAssetError.assetType
                        ? editAssetError.assetType.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="assetId"
                control={editAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Asset ID"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editAssetError.assetId
                        ? editAssetError.assetId.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {editAssetType === "currency" && (
              <div className="mb-3">
                <Controller
                  name="currencyType"
                  control={editAssetControl}
                  render={({ field: { onChange, value, name } }) => (
                    <FormControl fullWidth size="small">
                      <InputLabel id="edit-currency-type-select-label">
                        Currency Type
                      </InputLabel>
                      <Select
                        name={name}
                        labelId="edit-currency-type-select-label"
                        id="edit-currency-type-select"
                        value={value ?? ""}
                        label="Currency Type"
                        onChange={onChange}
                        disabled={adding}
                      >
                        {CurrencyTypeOptions.map((option) => (
                          <MenuItem key={option.value} value={option.value}>
                            {option.label}
                          </MenuItem>
                        ))}
                      </Select>
                      <p className="min-h-5 text-sm text-red-600">
                        {editAssetError.currencyType
                          ? editAssetError.currencyType.message
                          : ""}
                      </p>
                    </FormControl>
                  )}
                />
              </div>
            )}

            <div className="mb-3">
              <Controller
                name="rarity"
                control={editAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="edit-asset-rarity-select-label">
                      Rarity
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="edit-asset-rarity-select-label"
                      id="edit-asset-rarity-select"
                      value={value}
                      label="Rarity"
                      onChange={onChange}
                      disabled={adding}
                    >
                      <MenuItem value="">
                        <em>None</em>
                      </MenuItem>
                      {AssetRarity.map((rrt) => (
                        <MenuItem key={rrt} value={rrt}>
                          {CapitalizeIt(rrt)}
                        </MenuItem>
                      ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editAssetError.rarity
                        ? editAssetError.rarity.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="description"
                control={editAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      multiline
                      minRows={3}
                      size="small"
                      label="Description"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="text-sm text-red-600">
                      {editAssetError.description
                        ? editAssetError.description.message
                        : ""}
                    </p>
                    <TranslationsBox
                      data={fetchedDoc ? fetchedDoc.description : null}
                    />
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="metaData.parentAssetId"
                control={editAssetControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Meta: Parent Asset Id (optional)"
                      variant="outlined"
                      name={name}
                      value={value ?? ""}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editAssetError.metaData?.parentAssetId
                        ? String(editAssetError.metaData.parentAssetId.message)
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div
              className={
                editAssetType === "number_plate_number" ? "contents" : "hidden"
              }
            >
                <div className="mb-3">
                  <Controller
                    name="metaData.displayNumber"
                    control={editAssetControl}
                    render={({ field: { onChange, value, name } }) => (
                      <>
                        <TextField
                          type="text"
                          fullWidth
                          size="small"
                          label="Meta: Display Number (optional)"
                          variant="outlined"
                          name={name}
                          value={value ?? ""}
                          onChange={onChange}
                          disabled={adding}
                        />
                        <p className="min-h-5 text-sm text-red-600">
                          {editAssetError.metaData?.displayNumber
                            ? String(
                                editAssetError.metaData.displayNumber.message,
                              )
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>

                <div className="mb-3">
                  <Controller
                    name="metaData.plateTier"
                    control={editAssetControl}
                    render={({ field: { onChange, value, name } }) => (
                      <FormControl fullWidth size="small">
                        <InputLabel id="edit-plate-tier-label">
                          Meta: Plate Tier
                        </InputLabel>
                        <Select
                          name={name}
                          labelId="edit-plate-tier-label"
                          id="edit-plate-tier-select"
                          value={value ?? ""}
                          label="Meta: Plate Tier"
                          onChange={onChange}
                          disabled={adding}
                        >
                          <MenuItem value="">
                            <em>None</em>
                          </MenuItem>
                          {PlateTier.map((tier) => (
                            <MenuItem key={tier} value={tier}>
                              {CapitalizeIt(tier.replaceAll("_", " "))}
                            </MenuItem>
                          ))}
                        </Select>
                        <p className="min-h-5 text-sm text-red-600">
                          {editAssetError.metaData?.plateTier
                            ? String(editAssetError.metaData.plateTier.message)
                            : ""}
                        </p>
                      </FormControl>
                    )}
                  />
                </div>

                <div className="mb-3">
                  <Controller
                    name="metaData.plateDistribution"
                    control={editAssetControl}
                    render={({ field: { onChange, value, name } }) => (
                      <FormControl fullWidth size="small">
                        <InputLabel id="edit-plate-distribution-label">
                          Meta: Plate Distribution
                        </InputLabel>
                        <Select
                          name={name}
                          labelId="edit-plate-distribution-label"
                          id="edit-plate-distribution-select"
                          value={value ?? ""}
                          label="Meta: Plate Distribution"
                          onChange={onChange}
                          disabled={adding}
                        >
                          <MenuItem value="">
                            <em>None</em>
                          </MenuItem>
                          {PlateDistribution.map((item) => (
                            <MenuItem key={item} value={item}>
                              {CapitalizeIt(item.replaceAll("_", " "))}
                            </MenuItem>
                          ))}
                        </Select>
                        <p className="min-h-5 text-sm text-red-600">
                          {editAssetError.metaData?.plateDistribution
                            ? String(
                                editAssetError.metaData.plateDistribution
                                  .message,
                              )
                            : ""}
                        </p>
                      </FormControl>
                    )}
                  />
                </div>

                <div className="mb-3">
                  <Controller
                    name="metaData.plateOwnershipModel"
                    control={editAssetControl}
                    render={({ field: { onChange, value, name } }) => (
                      <FormControl fullWidth size="small">
                        <InputLabel id="edit-plate-ownership-label">
                          Meta: Plate Ownership
                        </InputLabel>
                        <Select
                          name={name}
                          labelId="edit-plate-ownership-label"
                          id="edit-plate-ownership-select"
                          value={value ?? ""}
                          label="Meta: Plate Ownership"
                          onChange={onChange}
                          disabled={adding}
                        >
                          <MenuItem value="">
                            <em>None</em>
                          </MenuItem>
                          {PlateOwnershipModel.map((item) => (
                            <MenuItem key={item} value={item}>
                              {CapitalizeIt(item.replaceAll("_", " "))}
                            </MenuItem>
                          ))}
                        </Select>
                        <p className="min-h-5 text-sm text-red-600">
                          {editAssetError.metaData?.plateOwnershipModel
                            ? String(
                                editAssetError.metaData.plateOwnershipModel
                                  .message,
                              )
                            : ""}
                        </p>
                      </FormControl>
                    )}
                  />
                </div>

                <div className="mb-3">
                  <Controller
                    name="metaData.globalSupply"
                    control={editAssetControl}
                    render={({ field: { onChange, value, name } }) => (
                      <>
                        <TextField
                          type="number"
                          fullWidth
                          size="small"
                          label="Meta: Global Supply (optional)"
                          variant="outlined"
                          name={name}
                          value={value ?? ""}
                          onChange={onChange}
                          disabled={adding}
                        />
                        <p className="min-h-5 text-sm text-red-600">
                          {editAssetError.metaData?.globalSupply
                            ? String(
                                editAssetError.metaData.globalSupply.message,
                              )
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>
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
                  {adding ? "Saving..." : "Save Asset"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete Asset Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Asset Data"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>

          <p className="mb-7 text-sm text-red-600">
            <span className="font-semibold mr-2">Warning:</span>
            This action is irreversible! If any game data is linked to this
            asset and user has that asset then deleting assetdata will break the
            game!
          </p>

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
              onClick={handleDeleteAsset}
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
                {adding ? "Deleting..." : "Delete Asset"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default AssetData;
