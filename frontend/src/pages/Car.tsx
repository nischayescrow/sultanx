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
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import CircularProgress from "@mui/material/CircularProgress";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import {
  addCar,
  deleteCar,
  editCar,
  fetchCarById,
  searchCars,
} from "../features/car/services/car.service";
import {
  AddCarSchema,
  CarStatusOptions,
  EditCarSchema,
  type AddCarSchemaType,
  type EditCarSchemaType,
} from "../features/car/schemas/car.schema";
import type { CarDoc, CarFullDoc } from "../features/car/car.type";
import { PaginationOption } from "../components/common/Constants";
import TranslationsBox from "../components/ui/TranslationsBox";

const Car = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingCar, setFetchingCar] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalCars, setTotalCars] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [cars, setCars] = useState<CarDoc[]>([]);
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
  const [fetchedDoc, setFetchedDoc] = useState<CarFullDoc | null>(null);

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
      headerName: "Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "assetId",
      headerName: "Asset Id",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 110,
    },
    {
      field: "topSpeed",
      headerName: "Top speed",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "breaking",
      headerName: "Breaking",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "fuel",
      headerName: "Fuel",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "unlockedAtLevel",
      headerName: "Unlocked at level",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 150,
    },
    {
      field: "status",
      headerName: "Car status",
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

  const searchCar = async (text: string = "") => {
    setLoading(true);
    try {
      const getAllCarsRes = await searchCars(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );

      setTotalCars(getAllCarsRes.data.total);
      setCars(getAllCarsRes.data.data);
    } catch (error: any) {
      setCars([]);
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

  const handleCarSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchCar(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchCar(searchText);
  };

  useEffect(() => {
    handleCarSearch(searchText);
  }, [paginationModel, searchText]);

  const {
    control: addCarControl,
    handleSubmit: addCarSubmit,
    reset: addCarReset,
    formState: { errors: addCarError },
  } = useForm({
    resolver: zodResolver(AddCarSchema),
    defaultValues: {
      name: "",
      topSpeed: "" as unknown as number,
      breaking: "" as unknown as number,
      fuel: "" as unknown as number,
      unlockedAtLevel: "" as unknown as number,
      assetId: "" as unknown as number,
    },
  });

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addCarReset();
    }
  };

  const handleAddCar = async (data: AddCarSchemaType) => {
    setAdding(true);
    try {
      const addRes = await addCar(data);

      if (addRes && addRes.status === 201) {
        toast.success(addRes.data.message);
        handleCarSearch(searchText);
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
    control: editCarControl,
    handleSubmit: editCarSubmit,
    reset: editCarReset,
    setValue: editCarSetVal,
    formState: { errors: editCarError },
  } = useForm({
    resolver: zodResolver(EditCarSchema),
    defaultValues: {
      name: "",
      topSpeed: 0,
      breaking: 0,
      fuel: 0,
      unlockedAtLevel: 0,
      assetId: 0,
      status: 1,
    },
  });

  const openEditDialog = async (carId: string) => {
    setFetchingCar(true);
    try {
      if (carId) {
        const fetchCar = await fetchCarById(carId);

        if (fetchCar && fetchCar.data.data) {
          const doc: CarFullDoc = fetchCar.data.data;
          setFetchedDoc(doc);

          editCarSetVal(
            "name",
            typeof doc.name === "string" ? doc.name : doc.name.en,
          );
          editCarSetVal("topSpeed", doc.topSpeed);
          editCarSetVal("breaking", doc.breaking);
          editCarSetVal("fuel", doc.fuel);
          editCarSetVal("unlockedAtLevel", doc.unlockedAtLevel);
          editCarSetVal("assetId", doc.assetId);
          editCarSetVal("status", doc.status);
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingCar(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editCarReset();
      setFetchedDoc(null);
    }
  };

  const handleSaveCar = async (data: EditCarSchemaType) => {
    if (!editDialog.id) {
      toast.error("Car id not found!");
      return;
    }

    setAdding(true);
    try {
      const editCarRes = await editCar(editDialog.id, data);

      if (editCarRes && editCarRes.status === 200) {
        toast.success(editCarRes.data.message);
        handleCarSearch(searchText);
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

  const handleDeleteCar = async () => {
    if (!editDialog.id) {
      toast.error("Car id not found!");
      return;
    }

    setAdding(true);
    try {
      const delCarRes = await deleteCar(editDialog.id);

      if (delCarRes && delCarRes.status === 200) {
        toast.success(delCarRes.data.message);
        handleCarSearch(searchText);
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
          <p className="text-xl font-bold">Cars</p>
          <p>Manage your player cars</p>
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
              placeholder="Search for cars..."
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
            <span>Add Car</span>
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
                rows={cars}
                rowCount={totalCars}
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

      {/* Add Car Dialog */}
      <MyDialog onClose={closeAddDialog} open={addDialog} headerText="Add Car">
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addCarSubmit(handleAddCar)}
        >
          <div className="mb-3">
            <Controller
              name="name"
              control={addCarControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="string"
                    fullWidth
                    size="small"
                    label="Name"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCarError.name ? addCarError.name.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="assetId"
              control={addCarControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Asset Id"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                    helperText="Must match an AssetData with type car_model"
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCarError.assetId ? addCarError.assetId.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="topSpeed"
              control={addCarControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Top speed"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCarError.topSpeed ? addCarError.topSpeed.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="breaking"
              control={addCarControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Breaking"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCarError.breaking ? addCarError.breaking.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="fuel"
              control={addCarControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Fuel"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCarError.fuel ? addCarError.fuel.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="unlockedAtLevel"
              control={addCarControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Unlocked at level"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCarError.unlockedAtLevel
                      ? addCarError.unlockedAtLevel.message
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
                {adding ? "Adding..." : "Add Car"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit Car Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Car"
      >
        <div className="relative">
          {fetchingCar && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editCarSubmit(handleSaveCar)}
          >
            <div className="mb-3">
              <Controller
                name="name"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="string"
                      fullWidth
                      size="small"
                      label="Name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.name ? editCarError.name.message : ""}
                    </p>
                    <TranslationsBox
                      data={
                        fetchedDoc && typeof fetchedDoc.name !== "string"
                          ? fetchedDoc.name
                          : null
                      }
                    />
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="assetId"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Asset Id"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                      helperText="Must match an AssetData with type car_model"
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.assetId ? editCarError.assetId.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="topSpeed"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Top speed"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.topSpeed
                        ? editCarError.topSpeed.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="breaking"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Breaking"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.breaking
                        ? editCarError.breaking.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="fuel"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Fuel"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.fuel ? editCarError.fuel.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="unlockedAtLevel"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Unlocked at level"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.unlockedAtLevel
                        ? editCarError.unlockedAtLevel.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="status"
                control={editCarControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="car-status-select-label">Status</InputLabel>
                    <Select
                      name={name}
                      labelId="car-status-select-label"
                      value={value}
                      label="Status"
                      onChange={onChange}
                      disabled={adding}
                    >
                      {CarStatusOptions.map((opt) => (
                        <MenuItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editCarError.status ? editCarError.status.message : ""}
                    </p>
                  </FormControl>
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
                  {adding ? "Saving..." : "Save Car"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete Car Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Car"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>

          <p className="mb-7 text-sm text-red-600">
            <span className="font-semibold text-red-600 mr-2">Warning:</span>
            This action is irreversible. If user own this car or AssetData with
            type car_model is in use, it will break the game.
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
              onClick={handleDeleteCar}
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
                {adding ? "Deleting..." : "Delete Car"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default Car;
