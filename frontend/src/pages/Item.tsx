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
import {
  addItem,
  deleteItem,
  editItem,
  fetchItemId,
  searchItems,
} from "../features/item/services/item.service";
import {
  AddItemSchema,
  EditItemSchema,
  ItemRarity,
  ItemType,
  type AddItemSchemaType,
} from "../features/item/schemas/item.schema";
import { CapitalizeIt } from "../utils/helperFunctions";
import Switch from "@mui/material/Switch";
import type { ItemDoc, ItemFullDoc } from "../features/item/item.type";
import { PaginationOption } from "../components/common/Constants";
import TranslationsBox from "../components/ui/TranslationsBox";

const Item = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingItem, setFetchingItem] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalItems, setTotalItems] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [items, setItems] = useState<ItemDoc[]>([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<ItemFullDoc | null>(null);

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
      headerName: "Item Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 150,
    },
    {
      field: "type",
      headerName: "Item Type",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "rarity",
      headerName: "Rarity",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 100,
    },
    {
      field: "description",
      headerName: "Description",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 200,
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
      headerName: "Item status",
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

  // <==================== GetAllUsers OR SearchUser ====================>
  const searchItem = async (text: string = "") => {
    setLoading(true);
    const getAllItemsRes = await searchItems(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );

    setTimeout(() => {
      setLoading(false);
    }, 300);

    console.log("getAllItemsRes: ", getAllItemsRes);

    if (getAllItemsRes) {
      setTotalItems(getAllItemsRes.data.total);
      setItems(getAllItemsRes.data.data);
    } else {
      setItems([]);
    }
  };

  const handleItemSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchItem(text);
    }, 500);
  };

  useEffect(() => {
    handleItemSearch(searchText);
  }, [paginationModel, searchText]);

  // <==================== Add user ====================>

  let {
    control: addItemControl,
    handleSubmit: addItemSubmit,
    reset: addItemReset,
    formState: { errors: addItemError },
  } = useForm({
    resolver: zodResolver(AddItemSchema),
    defaultValues: {
      name: "",
      type: "",
      rarity: "",
      description: "",
    },
  });

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addItemReset();
    }
  };

  const handleAddItem = async (data: AddItemSchemaType) => {
    console.log(data);
    setAdding(true);
    const addRes = await addItem(data);
    setTimeout(() => {
      setAdding(false);

      console.log(addRes);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
        handleItemSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  // <==================== Edit Mode ====================>
  let {
    control: editItemControl,
    handleSubmit: editItemSubmit,
    reset: editItemReset,
    setValue: editItemSetVal,
    formState: { errors: editItemError },
  } = useForm({
    resolver: zodResolver(EditItemSchema),
    defaultValues: {
      name: "",
      type: "",
      rarity: "",
      description: "",
    },
  });

  const openEditDialog = async (item_id: string) => {
    console.log("item_id: ", item_id);
    setFetchingItem(true);
    if (item_id) {
      const fetchItem = await fetchItemId(item_id);

      console.log("fetchItem: ", fetchItem);

      if (fetchItem && fetchItem.data.data) {
        setFetchedDoc(fetchItem.data.data);

        editItemSetVal("name", fetchItem.data.data.name.en);
        editItemSetVal("type", fetchItem.data.data.type);
        editItemSetVal("rarity", fetchItem.data.data.rarity);
        editItemSetVal("description", fetchItem.data.data.description.en);
        editItemSetVal("isActive", fetchItem.data.data.isActive);
      }
    }
    setFetchingItem(false);
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editItemReset();
    }
  };

  const handleSaveItem = async (data: any) => {
    if (!editDialog.id) {
      toast.error("Item id do not found!");
      throw new Error("Item id do not found!");
    }

    console.log(data);

    setAdding(true);
    const editRes = await editItem(editDialog.id, data);
    setAdding(false);

    console.log(editRes);

    if (editRes && editRes.status === 200) {
      toast.success(editRes.data.message);
      handleItemSearch(searchText);
      closeEditDialog();
    }
  };

  // <==================== Delete user ====================>
  const handleDeleteItem = async () => {
    if (!editDialog.id) {
      toast.error("Item id do not found!");
      throw new Error("Item id do not found!");
    }

    setAdding(true);
    const delRes = await deleteItem(editDialog.id);
    setAdding(false);

    console.log(delRes);

    if (delRes && delRes.status === 200) {
      toast.success(delRes.data.message);
      handleItemSearch(searchText);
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
          <p className="text-xl font-bold">Reward Items</p>
          <p>Manage your reward items</p>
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
            <span>Add Item</span>
          </button>
        </div>
      </div>

      {/* Items Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search item.. */}
        <div className="relative m-4 ms-0">
          <input
            type="text"
            value={searchText}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setSearchText(event.target.value)
            }
            className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
            placeholder="Search for item..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
          </button>
        </div>

        {/* Items Data grid */}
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
                rows={items}
                rowCount={totalItems}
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
          onSubmit={addItemSubmit(handleAddItem)}
        >
          {/* Item Name. */}
          <div className="mb-3">
            <Controller
              name="name"
              control={addItemControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Item Name"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addItemError.name ? addItemError.name.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Item Type */}
          <div className="mb-3">
            <Controller
              name="type"
              control={addItemControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="item-type-select-label">Item Type</InputLabel>
                  <Select
                    name={name}
                    labelId="item-type-select-label"
                    id="reward-item-select"
                    value={value}
                    label="Item Type"
                    onChange={onChange}
                    disabled={adding}
                  >
                    {ItemType &&
                      ItemType.map((typ) => (
                        <MenuItem value={typ}>
                          {CapitalizeIt(typ.replaceAll("_", " "))}
                        </MenuItem>
                      ))}
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addItemError.type ? addItemError.type.message : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          {/* Item Rarity */}
          <div className="mb-3">
            <Controller
              name="rarity"
              control={addItemControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="item-rarity-select-label">
                    Item rarity
                  </InputLabel>
                  <Select
                    name={name}
                    labelId="item-rarity-select-label"
                    id="item-rarity-select"
                    value={value}
                    label="Item Rarity"
                    onChange={onChange}
                    disabled={adding}
                  >
                    {ItemRarity &&
                      ItemRarity.map((rrt) => (
                        <MenuItem value={rrt}>{CapitalizeIt(rrt)}</MenuItem>
                      ))}
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addItemError.rarity ? addItemError.rarity.message : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          {/* Item Description */}
          <div className="mb-3">
            <Controller
              name="description"
              control={addItemControl}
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
                    {addItemError.description
                      ? addItemError.description.message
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
                {adding ? "Adding..." : "Add Item"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit Item dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Reward Item"
      >
        <div className="relative">
          {fetchingItem && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editItemSubmit(handleSaveItem)}
          >
            {/* Item Name. */}
            <div className="mb-3">
              <Controller
                name="name"
                control={editItemControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Item Name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="text-sm text-red-600">
                      {editItemError.name ? editItemError.name.message : ""}
                    </p>

                    <TranslationsBox
                      data={fetchedDoc ? fetchedDoc.name : null}
                    />
                  </>
                )}
              />
            </div>

            {/* Item IsActive */}
            <div className="mb-5 flex items-center gap-3">
              <p className="">IsActive:</p>
              <Controller
                name="isActive"
                control={editItemControl}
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
                      {editItemError.isActive
                        ? editItemError.isActive.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Item Type */}
            <div className="mb-3">
              <Controller
                name="type"
                control={editItemControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="item-type-select-label">
                      Item Type
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="item-type-select-label"
                      id="reward-item-select"
                      value={value}
                      label="Item Type"
                      onChange={onChange}
                      disabled={adding}
                    >
                      {ItemType &&
                        ItemType.map((typ) => (
                          <MenuItem value={typ}>
                            {CapitalizeIt(typ.replaceAll("_", " "))}
                          </MenuItem>
                        ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editItemError.type ? editItemError.type.message : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {/* Item Rarity */}
            <div className="mb-3">
              <Controller
                name="rarity"
                control={editItemControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="item-rarity-select-label">
                      Item rarity
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="item-rarity-select-label"
                      id="item-rarity-select"
                      value={value}
                      label="Item Rarity"
                      onChange={onChange}
                      disabled={adding}
                    >
                      {ItemRarity &&
                        ItemRarity.map((rrt) => (
                          <MenuItem value={rrt}>{CapitalizeIt(rrt)}</MenuItem>
                        ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editItemError.rarity ? editItemError.rarity.message : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {/* Item Description */}
            <div className="mb-3">
              <Controller
                name="description"
                control={editItemControl}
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
                      {editItemError.description
                        ? editItemError.description.message
                        : ""}
                    </p>
                    <TranslationsBox
                      data={fetchedDoc ? fetchedDoc.description : null}
                    />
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
                  {adding ? "Saving..." : "Save Item"}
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
        headerText="Delete Reward Item"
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
              onClick={handleDeleteItem}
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
                {adding ? "Deleting..." : "Delete Item"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default Item;
