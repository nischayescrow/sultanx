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
import Switch from "@mui/material/Switch";
import FormControlLabel from "@mui/material/FormControlLabel";
import { CapitalizeIt } from "../utils/helperFunctions";
import { PaginationOption } from "../components/common/Constants";
import {
  addStore,
  deleteStore,
  editStore,
  fetchStoreById,
  searchStore,
} from "../features/store/services/store.service";
import {
  AddStoreSchema,
  EditStoreSchema,
  type AddStoreSchemaType,
  type EditStoreSchemaType,
} from "../features/store/schemas/store.schema";
import type { StoreDoc, StoreFullDoc } from "../features/store/store.type";
import { searchGameDataDocs } from "../features/game-data/services/game-data.service";

const Store = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingStore, setFetchingStore] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalItems, setTotalItems] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [items, setItems] = useState<StoreDoc[]>([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<StoreFullDoc | null>(null);
  const [addGameDataLabel, setAddGameDataLabel] = useState<string | null>(null);
  const [editGameDataLabel, setEditGameDataLabel] = useState<string | null>(
    null,
  );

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
      width: 200,
    },
    {
      field: "assetType",
      headerName: "Asset Type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 130,
      renderCell: (params) =>
        params.value && params.value !== "-"
          ? CapitalizeIt(String(params.value).replaceAll("_", " "))
          : "-",
    },
    {
      field: "rcPrice",
      headerName: "RC Price",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: (params) =>
        params.value === undefined || params.value === null
          ? "-"
          : params.value,
    },
    {
      field: "rgPrice",
      headerName: "RG Price",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: (params) =>
        params.value === undefined || params.value === null
          ? "-"
          : params.value,
    },
    {
      field: "discountPercent",
      headerName: "Discount %",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 110,
      renderCell: (params) =>
        params.value === undefined || params.value === null
          ? "-"
          : params.value,
    },
    {
      field: "sortOrder",
      headerName: "Sort",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 80,
    },
    {
      field: "isFree",
      headerName: "Free",
      type: "boolean",
      width: 90,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <p
          className={value ? "text-green-600 font-semibold" : "text-slate-500"}
        >
          {value ? "Yes" : "No"}
        </p>
      ),
    },
    {
      field: "isLimited",
      headerName: "Limited",
      type: "boolean",
      width: 100,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <p
          className={value ? "text-amber-600 font-semibold" : "text-slate-500"}
        >
          {value ? "Yes" : "No"}
        </p>
      ),
    },
    {
      field: "isActive",
      headerName: "Status",
      type: "boolean",
      width: 120,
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

  const resolveGameDataLabel = async (gameDataId: string) => {
    if (!gameDataId?.trim()) return null;

    try {
      const res = await searchGameDataDocs({
        text: gameDataId.trim(),
        limit: 10,
        page: 0,
      });
      const doc = res?.data?.data?.[0];
      if (!doc) return null;
      return `${doc.assetName}`;
    } catch {
      return null;
    }
  };

  const searchItems = async (text: string = "") => {
    setLoading(true);
    const searchRes = await searchStore(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    if (searchRes) {
      setTotalItems(searchRes.data.total);
      setItems(searchRes.data.data);
    } else {
      setItems([]);
    }
  };

  const handleItemSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchItems(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchItems(searchText);
  };

  useEffect(() => {
    handleItemSearch(searchText);
  }, [paginationModel, searchText]);

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    watch: addWatch,
    formState: { errors: addError },
  } = useForm({
    resolver: zodResolver(AddStoreSchema),
    defaultValues: {
      gameDataId: "",
      rcPrice: undefined,
      rgPrice: undefined,
      isFree: false,
      isLimited: false,
      discountPercent: undefined,
      sortOrder: 0,
      isActive: false,
    },
  });

  const addGameDataId = addWatch("gameDataId");

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!addGameDataId?.trim()) {
        setAddGameDataLabel(null);
        return;
      }
      setAddGameDataLabel(await resolveGameDataLabel(addGameDataId));
    }, 400);

    return () => clearTimeout(timer);
  }, [addGameDataId]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      setAddGameDataLabel(null);
      addReset();
    }
  };

  const handleAddItem = async (data: AddStoreSchemaType) => {
    setAdding(true);
    const addRes = await addStore(data);
    setTimeout(() => {
      setAdding(false);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
        handleItemSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    setValue: editSetVal,
    watch: editWatch,
    formState: { errors: editError },
  } = useForm({
    resolver: zodResolver(EditStoreSchema),
    defaultValues: {
      gameDataId: "",
      rcPrice: undefined,
      rgPrice: undefined,
      isFree: false,
      isLimited: false,
      discountPercent: undefined,
      sortOrder: 0,
      isActive: false,
    },
  });

  const editGameDataId = editWatch("gameDataId");

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!editGameDataId?.trim()) {
        setEditGameDataLabel(null);
        return;
      }
      setEditGameDataLabel(await resolveGameDataLabel(editGameDataId));
    }, 400);

    return () => clearTimeout(timer);
  }, [editGameDataId]);

  const openEditDialog = async (storeId: string) => {
    setFetchingStore(true);
    if (storeId) {
      const fetchRes = await fetchStoreById(storeId);

      if (fetchRes && fetchRes.data.data) {
        const doc = fetchRes.data.data as StoreFullDoc;
        setFetchedDoc(doc);

        editSetVal("gameDataId", doc.gameDataId);
        editSetVal("rcPrice", doc.rcPrice);
        editSetVal("rgPrice", doc.rgPrice);
        editSetVal("isFree", doc.isFree);
        editSetVal("isLimited", doc.isLimited);
        editSetVal("discountPercent", doc.discountPercent);
        editSetVal("sortOrder", doc.sortOrder);
        editSetVal("isActive", doc.isActive);
        setEditGameDataLabel(`${doc.assetName} (${doc.gameDataId})`);
      }
    }
    setFetchingStore(false);
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      setFetchedDoc(null);
      setEditGameDataLabel(null);
      editReset();
    }
  };

  const handleSaveItem = async (data: EditStoreSchemaType) => {
    if (!editDialog.id) {
      toast.error("Store id not found!");
      throw new Error("Store id not found!");
    }

    setAdding(true);
    const editRes = await editStore(editDialog.id, data);
    setAdding(false);

    if (editRes && editRes.status === 200) {
      toast.success(editRes.data.message);
      handleItemSearch(searchText);
      closeEditDialog();
    }
  };

  const handleDeleteItem = async () => {
    if (!editDialog.id) {
      toast.error("Store id not found!");
      return;
    }

    setAdding(true);
    try {
      const delRes = await deleteStore(editDialog.id);

      if (delRes && delRes.status === 200) {
        toast.success(delRes.data.message);
        handleItemSearch(searchText);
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
      <div
        className="m-6 p-4 flex items-center justify-between mb-5 rounded-sm"
        style={{
          boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)",
        }}
      >
        <div>
          <p className="text-xl font-bold">Store</p>
          <p>Manage store catalog items</p>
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
              placeholder="Search store items..."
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
            <FiPlus className="text-lg" />
            <span>Add Store Item</span>
          </button>
        </div>

        <Paper sx={{ height: 500, width: "100%" }}>
          <DataGrid
            rows={items}
            columns={columns}
            getRowId={(row) => row.id}
            rowCount={totalItems}
            loading={loading}
            paginationMode="server"
            pageSizeOptions={PaginationOption}
            paginationModel={paginationModel}
            onPaginationModelChange={setPaginationModel}
            sx={{ border: 0 }}
            disableRowSelectionOnClick
          />
        </Paper>
      </div>

      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Store Item"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addSubmit(handleAddItem)}
        >
          <div className="mb-3">
            <Controller
              name="gameDataId"
              control={addControl}
              render={({ field }) => (
                <TextField
                  {...field}
                  type="text"
                  fullWidth
                  size="small"
                  label="Game Data Id"
                  variant="outlined"
                  disabled={adding}
                />
              )}
            />
            <p className="min-h-5 text-sm text-red-600">
              {addError.gameDataId?.message || ""}
            </p>
            {addGameDataLabel && (
              <p className="text-sm text-slate-600 mb-2">
                Matched: {addGameDataLabel}
              </p>
            )}
          </div>

          <div className="mb-3 grid grid-cols-2 gap-3">
            <div>
              <Controller
                name="rcPrice"
                control={addControl}
                render={({ field }) => (
                  <TextField
                    {...field}
                    value={field.value ?? ""}
                    type="number"
                    fullWidth
                    size="small"
                    label="RC Price"
                    variant="outlined"
                    disabled={adding}
                  />
                )}
              />
              <p className="min-h-5 text-sm text-red-600">
                {addError.rcPrice?.message || ""}
              </p>
            </div>
            <div>
              <Controller
                name="rgPrice"
                control={addControl}
                render={({ field }) => (
                  <TextField
                    {...field}
                    value={field.value ?? ""}
                    type="number"
                    fullWidth
                    size="small"
                    label="RG Price"
                    variant="outlined"
                    disabled={adding}
                  />
                )}
              />
              <p className="min-h-5 text-sm text-red-600">
                {addError.rgPrice?.message || ""}
              </p>
            </div>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-3">
            <div>
              <Controller
                name="discountPercent"
                control={addControl}
                render={({ field }) => (
                  <TextField
                    {...field}
                    value={field.value ?? ""}
                    type="number"
                    fullWidth
                    size="small"
                    label="Discount %"
                    variant="outlined"
                    disabled={adding}
                  />
                )}
              />
              <p className="min-h-5 text-sm text-red-600">
                {addError.discountPercent?.message || ""}
              </p>
            </div>
            <div>
              <Controller
                name="sortOrder"
                control={addControl}
                render={({ field }) => (
                  <TextField
                    {...field}
                    value={field.value ?? 0}
                    type="number"
                    fullWidth
                    size="small"
                    label="Sort Order"
                    variant="outlined"
                    disabled={adding}
                  />
                )}
              />
              <p className="min-h-5 text-sm text-red-600">
                {addError.sortOrder?.message || ""}
              </p>
            </div>
          </div>

          <div className="mb-5 flex flex-wrap gap-4">
            <Controller
              name="isFree"
              control={addControl}
              render={({ field }) => (
                <FormControlLabel
                  control={
                    <Switch
                      checked={Boolean(field.value)}
                      onChange={(e) => field.onChange(e.target.checked)}
                      disabled={adding}
                    />
                  }
                  label="Is Free"
                />
              )}
            />
            <Controller
              name="isLimited"
              control={addControl}
              render={({ field }) => (
                <FormControlLabel
                  control={
                    <Switch
                      checked={Boolean(field.value)}
                      onChange={(e) => field.onChange(e.target.checked)}
                      disabled={adding}
                    />
                  }
                  label="Is Limited"
                />
              )}
            />
            <Controller
              name="isActive"
              control={addControl}
              render={({ field }) => (
                <FormControlLabel
                  control={
                    <Switch
                      checked={Boolean(field.value)}
                      onChange={(e) => field.onChange(e.target.checked)}
                      disabled={adding}
                    />
                  }
                  label="Is Active"
                />
              )}
            />
          </div>

          <Button fullWidth type="submit" variant="contained" disabled={adding}>
            <div className="flex items-center gap-2">
              {adding && (
                <CircularProgress
                  size="20px"
                  sx={{
                    "&.MuiCircularProgress-root": {
                      animationDuration: "500ms",
                      color: "currentColor",
                    },
                  }}
                />
              )}
              <span>Create</span>
            </div>
          </Button>
        </form>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Store Item"
      >
        <div className="relative">
          {fetchingStore && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editSubmit(handleSaveItem)}
          >
            {fetchedDoc && (
              <p className="mb-3 text-sm text-slate-600">
                Current asset: <strong>{fetchedDoc.assetName}</strong> (
                {CapitalizeIt(fetchedDoc.assetType.replaceAll("_", " "))})
              </p>
            )}

            <div className="mb-3">
              <Controller
                name="gameDataId"
                control={editControl}
                render={({ field }) => (
                  <TextField
                    {...field}
                    type="text"
                    fullWidth
                    size="small"
                    label="Game Data Id"
                    variant="outlined"
                    disabled={adding}
                  />
                )}
              />
              <p className="min-h-5 text-sm text-red-600">
                {editError.gameDataId?.message || ""}
              </p>
              {editGameDataLabel && (
                <p className="text-sm text-slate-600 mb-2">
                  Matched: {editGameDataLabel}
                </p>
              )}
            </div>

            <div className="mb-3 grid grid-cols-2 gap-3">
              <div>
                <Controller
                  name="rcPrice"
                  control={editControl}
                  render={({ field }) => (
                    <TextField
                      {...field}
                      value={field.value ?? ""}
                      type="number"
                      fullWidth
                      size="small"
                      label="RC Price"
                      variant="outlined"
                      disabled={adding}
                    />
                  )}
                />
                <p className="min-h-5 text-sm text-red-600">
                  {editError.rcPrice?.message || ""}
                </p>
              </div>
              <div>
                <Controller
                  name="rgPrice"
                  control={editControl}
                  render={({ field }) => (
                    <TextField
                      {...field}
                      value={field.value ?? ""}
                      type="number"
                      fullWidth
                      size="small"
                      label="RG Price"
                      variant="outlined"
                      disabled={adding}
                    />
                  )}
                />
                <p className="min-h-5 text-sm text-red-600">
                  {editError.rgPrice?.message || ""}
                </p>
              </div>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-3">
              <div>
                <Controller
                  name="discountPercent"
                  control={editControl}
                  render={({ field }) => (
                    <TextField
                      {...field}
                      value={field.value ?? ""}
                      type="number"
                      fullWidth
                      size="small"
                      label="Discount %"
                      variant="outlined"
                      disabled={adding}
                    />
                  )}
                />
                <p className="min-h-5 text-sm text-red-600">
                  {editError.discountPercent?.message || ""}
                </p>
              </div>
              <div>
                <Controller
                  name="sortOrder"
                  control={editControl}
                  render={({ field }) => (
                    <TextField
                      {...field}
                      value={field.value ?? 0}
                      type="number"
                      fullWidth
                      size="small"
                      label="Sort Order"
                      variant="outlined"
                      disabled={adding}
                    />
                  )}
                />
                <p className="min-h-5 text-sm text-red-600">
                  {editError.sortOrder?.message || ""}
                </p>
              </div>
            </div>

            <div className="mb-5 flex flex-wrap gap-4">
              <Controller
                name="isFree"
                control={editControl}
                render={({ field }) => (
                  <FormControlLabel
                    control={
                      <Switch
                        checked={Boolean(field.value)}
                        onChange={(e) => field.onChange(e.target.checked)}
                        disabled={adding}
                      />
                    }
                    label="Is Free"
                  />
                )}
              />
              <Controller
                name="isLimited"
                control={editControl}
                render={({ field }) => (
                  <FormControlLabel
                    control={
                      <Switch
                        checked={Boolean(field.value)}
                        onChange={(e) => field.onChange(e.target.checked)}
                        disabled={adding}
                      />
                    }
                    label="Is Limited"
                  />
                )}
              />
              <Controller
                name="isActive"
                control={editControl}
                render={({ field }) => (
                  <FormControlLabel
                    control={
                      <Switch
                        checked={Boolean(field.value)}
                        onChange={(e) => field.onChange(e.target.checked)}
                        disabled={adding}
                      />
                    }
                    label="Is Active"
                  />
                )}
              />
            </div>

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
                        color: "currentColor",
                      },
                    }}
                  />
                )}
                <span>Save</span>
              </div>
            </Button>
          </form>
        </div>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Store Item"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>
          <p className="mb-7 text-sm text-red-600">
            <span className="font-semibold mr-2">Warning:</span>
            This action is irreversible!
          </p>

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
              type="button"
              variant="contained"
              disabled={adding}
              onClick={handleDeleteItem}
            >
              <div className="flex items-center gap-2">
                {adding && (
                  <CircularProgress
                    size="20px"
                    sx={{
                      "&.MuiCircularProgress-root": {
                        animationDuration: "500ms",
                        color: "currentColor",
                      },
                    }}
                  />
                )}
                <span>Delete</span>
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default Store;
