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
import {
  Controller,
  type Control,
  type FieldErrors,
  useForm,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import CircularProgress from "@mui/material/CircularProgress";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import { PaginationOption } from "../components/common/Constants";
import {
  CrewConfigFormSchema,
  parseEmblemIds,
  type CrewConfigFormType,
} from "../features/crew-config/schemas/crew-config.schema";
import type { CrewConfigDoc } from "../features/crew-config/types/crew-config.type";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { canAccess } from "../lib/access/permissions";
import { applyNumberBox, numberBoxShown } from "../features/game-config/numberBox";
import {
  addCrewConfig,
  deleteCrewConfig,
  editCrewConfig,
  fetchCrewConfigById,
  searchCrewConfigs,
} from "../features/crew-config/services/crew-config.service";

const defaultFormValues: CrewConfigFormType = {
  status: "active",
  maxMembers: 30,
  maxOfficers: 3,
  nameMinLength: 1,
  nameMaxLength: 20,
  tagMinLength: 3,
  tagMaxLength: 4,
  maxOpenJoinRequests: 5,
  maxInvitesPerCrewPerDay: 30,
  emblemIds: "1, 2, 3, 4, 5, 6, 7, 8",
};

const toPayload = (data: CrewConfigFormType) => ({
  status: data.status,
  maxMembers: data.maxMembers,
  maxOfficers: data.maxOfficers,
  nameMinLength: data.nameMinLength,
  nameMaxLength: data.nameMaxLength,
  tagMinLength: data.tagMinLength,
  tagMaxLength: data.tagMaxLength,
  maxOpenJoinRequests: data.maxOpenJoinRequests,
  maxInvitesPerCrewPerDay: data.maxInvitesPerCrewPerDay,
  emblemIds: parseEmblemIds(data.emblemIds) ?? [],
});

const NumberField = ({
  name,
  label,
  control,
  error,
  disabled,
}: {
  name: keyof CrewConfigFormType;
  label: string;
  control: Control<CrewConfigFormType>;
  error?: string;
  disabled: boolean;
}) => (
  <div className="mb-3">
    <Controller
      name={name}
      control={control}
      render={({ field: { onChange, value, name: fieldName } }) => (
        <>
          <TextField
            type="number"
            fullWidth
            size="small"
            label={label}
            variant="outlined"
            name={fieldName}
            value={numberBoxShown(value)}
            onChange={(event) =>
              // BF68: an emptied box stays empty and blocks Save; a typed 0 stays 0.
              applyNumberBox(event.target.value, false, (v) => onChange(v))
            }
            disabled={disabled}
          />
          <p className="min-h-5 text-sm text-red-600">{error ?? ""}</p>
        </>
      )}
    />
  </div>
);

const CrewConfigFields = ({
  control,
  errors,
  disabled,
  idPrefix,
}: {
  control: Control<CrewConfigFormType>;
  errors: FieldErrors<CrewConfigFormType>;
  disabled: boolean;
  idPrefix: string;
}) => (
  <>
    <div className="mb-3">
      <Controller
        name="status"
        control={control}
        render={({ field: { onChange, value, name } }) => (
          <FormControl fullWidth size="small">
            <InputLabel id={`${idPrefix}-status-label`}>Status</InputLabel>
            <Select
              name={name}
              labelId={`${idPrefix}-status-label`}
              value={value}
              label="Status"
              onChange={onChange}
              disabled={disabled}
            >
              <MenuItem value="active">
                <p className="text-green-600 font-semibold">Active</p>
              </MenuItem>
              <MenuItem value="inactive">
                <p className="text-slate-500 font-semibold">Inactive</p>
              </MenuItem>
            </Select>
            <p className="min-h-5 text-sm text-red-600">
              {errors.status ? errors.status.message : ""}
            </p>
          </FormControl>
        )}
      />
    </div>

    <NumberField
      name="maxMembers"
      label="Max members"
      control={control}
      error={errors.maxMembers?.message}
      disabled={disabled}
    />
    <NumberField
      name="maxOfficers"
      label="Max officers"
      control={control}
      error={errors.maxOfficers?.message}
      disabled={disabled}
    />
    <NumberField
      name="nameMinLength"
      label="Name min length"
      control={control}
      error={errors.nameMinLength?.message}
      disabled={disabled}
    />
    <NumberField
      name="nameMaxLength"
      label="Name max length"
      control={control}
      error={errors.nameMaxLength?.message}
      disabled={disabled}
    />
    <NumberField
      name="tagMinLength"
      label="Tag min length"
      control={control}
      error={errors.tagMinLength?.message}
      disabled={disabled}
    />
    <NumberField
      name="tagMaxLength"
      label="Tag max length"
      control={control}
      error={errors.tagMaxLength?.message}
      disabled={disabled}
    />
    <NumberField
      name="maxOpenJoinRequests"
      label="Open join requests per Captain"
      control={control}
      error={errors.maxOpenJoinRequests?.message}
      disabled={disabled}
    />
    <NumberField
      name="maxInvitesPerCrewPerDay"
      label="Invites per crew per day"
      control={control}
      error={errors.maxInvitesPerCrewPerDay?.message}
      disabled={disabled}
    />

    <div className="mb-3">
      <Controller
        name="emblemIds"
        control={control}
        render={({ field: { onChange, value, name } }) => (
          <>
            <TextField
              type="text"
              fullWidth
              size="small"
              label="Emblem ids"
              variant="outlined"
              name={name}
              value={value}
              onChange={onChange}
              disabled={disabled}
              placeholder="1, 2, 3"
            />
            <p className="min-h-5 text-sm text-red-600">
              {errors.emblemIds ? errors.emblemIds.message : ""}
            </p>
          </>
        )}
      />
    </div>
  </>
);

const CrewConfig = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  // ADMIN, DESIGN, LIVE_OPS (user 2026-12-08); the backend refuses everyone else.
  const canWrite = canAccess(role, "crewConfig", "write");
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingConfig, setFetchingConfig] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalConfigs, setTotalConfigs] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [configs, setConfigs] = useState<CrewConfigDoc[]>([]);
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

  const {
    control: addControl,
    handleSubmit: addSubmit,
    reset: addReset,
    formState: { errors: addErrors },
  } = useForm({
    resolver: zodResolver(CrewConfigFormSchema),
    defaultValues: defaultFormValues,
  });

  const {
    control: editControl,
    handleSubmit: editSubmit,
    reset: editReset,
    setValue: editSetValue,
    formState: { errors: editErrors },
  } = useForm({
    resolver: zodResolver(CrewConfigFormSchema),
    defaultValues: defaultFormValues,
  });

  const columns: GridColDef[] = [
    {
      field: "status",
      headerName: "Status",
      width: 120,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {value === "active" && (
            <p className="text-green-600 font-semibold">Active</p>
          )}
          {value === "inactive" && (
            <p className="text-slate-500 font-semibold">Inactive</p>
          )}
        </>
      ),
    },
    {
      field: "maxMembers",
      headerName: "Max members",
      type: "number",
      width: 130,
      headerAlign: "center",
      align: "center",
    },
    {
      field: "maxOfficers",
      headerName: "Max officers",
      type: "number",
      width: 130,
      headerAlign: "center",
      align: "center",
    },
    {
      // Crew #5 limits (older configs read as the 5 / 30 defaults from the API).
      field: "maxOpenJoinRequests",
      headerName: "Open requests",
      description: "Open join requests per Captain",
      type: "number",
      width: 160,
      headerAlign: "center",
      align: "center",
    },
    {
      field: "maxInvitesPerCrewPerDay",
      headerName: "Invites / day",
      description: "Invites per crew per Riyadh day",
      type: "number",
      width: 150,
      headerAlign: "center",
      align: "center",
    },
    {
      field: "nameLength",
      headerName: "Name length",
      width: 130,
      headerAlign: "center",
      align: "center",
      sortable: false,
      renderCell: ({ row }) => (
        <span>
          {row.nameMinLength}-{row.nameMaxLength}
        </span>
      ),
    },
    {
      field: "tagLength",
      headerName: "Tag length",
      width: 120,
      headerAlign: "center",
      align: "center",
      sortable: false,
      renderCell: ({ row }) => (
        <span>
          {row.tagMinLength}-{row.tagMaxLength}
        </span>
      ),
    },
    {
      field: "emblemIds",
      headerName: "Emblem ids",
      width: 220,
      headerAlign: "left",
      align: "left",
      sortable: false,
      renderCell: ({ value }) => (
        <span>{Array.isArray(value) ? value.join(", ") : ""}</span>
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
        <ActionButtons rowId={params.row.id} method={setEditDialog} />
      ),
    },
  ];

  const searchConfig = async (text: string = "") => {
    setLoading(true);
    try {
      const res = await searchCrewConfigs(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalConfigs(res.data.total ?? 0);
      setConfigs(res.data.data ?? []);
    } catch (error: any) {
      setConfigs([]);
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

  const handleConfigSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(async () => {
      await searchConfig(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchConfig(searchText);
  };

  useEffect(() => {
    handleConfigSearch(searchText);
  }, [paginationModel, searchText]);

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addReset(defaultFormValues);
    }
  };

  const handleAddConfig = async (data: CrewConfigFormType) => {
    if (!canWrite) return;
    setAdding(true);
    try {
      const res = await addCrewConfig(toPayload(data));
      if (res.status === 201) {
        toast.success(res.data.message);
        handleConfigSearch(searchText);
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

  const openEditDialog = async (configId: string) => {
    setFetchingConfig(true);
    try {
      const res = await fetchCrewConfigById(configId);
      const doc = res.data.data as CrewConfigDoc;
      editSetValue("status", doc.status);
      editSetValue("maxMembers", doc.maxMembers);
      editSetValue("maxOfficers", doc.maxOfficers);
      editSetValue("nameMinLength", doc.nameMinLength);
      editSetValue("nameMaxLength", doc.nameMaxLength);
      editSetValue("tagMinLength", doc.tagMinLength);
      editSetValue("tagMaxLength", doc.tagMaxLength);
      editSetValue("maxOpenJoinRequests", doc.maxOpenJoinRequests ?? 5);
      editSetValue(
        "maxInvitesPerCrewPerDay",
        doc.maxInvitesPerCrewPerDay ?? 30,
      );
      editSetValue("emblemIds", (doc.emblemIds ?? []).join(", "));
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
      setEditDialog({ status: false, actionType: null, id: null });
    } finally {
      setTimeout(() => {
        setFetchingConfig(false);
      }, 300);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
      editReset(defaultFormValues);
    }
  };

  const handleSaveConfig = async (data: CrewConfigFormType) => {
    if (!editDialog.id || !canWrite) return;
    setAdding(true);
    try {
      const res = await editCrewConfig(editDialog.id, toPayload(data));
      toast.success(res.data.message);
      handleConfigSearch(searchText);
      closeEditDialog();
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

  const handleDeleteConfig = async () => {
    if (!editDialog.id || !canWrite) return;
    setAdding(true);
    try {
      const res = await deleteCrewConfig(editDialog.id);
      toast.success(res.data.message);
      handleConfigSearch(searchText);
      closeEditDialog();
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

  useEffect(() => {
    if (editDialog.status && editDialog.id && editDialog.actionType === "edit") {
      openEditDialog(editDialog.id);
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
          <p className="text-xl font-bold">Crew Config</p>
          <p>Manage your crew config</p>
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
              placeholder="Search status or a number..."
            />
            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>

          {canWrite ? (
            <button
              type="button"
              className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1 shrink-0"
              onClick={() => setAddDialog(true)}
            >
              <FiPlus />
              <span>Add Config</span>
            </button>
          ) : (
            <p className="text-sm text-slate-500">
              Your role can view Crew Config but not change it.
            </p>
          )}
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
                rows={configs}
                rowCount={totalConfigs}
                columns={
                  canWrite
                    ? columns
                    : columns.filter((column) => column.field !== "actions")
                }
                paginationMode="server"
                paginationModel={paginationModel}
                onPaginationModelChange={setPaginationModel}
                pageSizeOptions={PaginationOption}
                disableRowSelectionOnClick
                sx={{ border: 0 }}
              />
            </Paper>
          )}
        </div>
      </div>

      <MyDialog
        onClose={closeAddDialog}
        open={addDialog}
        headerText="Add Crew Config"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          noValidate
          onSubmit={addSubmit(handleAddConfig)}
        >
          <CrewConfigFields
            control={addControl}
            errors={addErrors}
            disabled={adding}
            idPrefix="add-crew-config"
          />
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
              disabled={adding || !canWrite}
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
                {adding ? "Adding..." : "Add Config"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Crew Config"
      >
        <div className="relative">
          {fetchingConfig && <BlockLoader />}
          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            noValidate
            onSubmit={editSubmit(handleSaveConfig)}
          >
            <CrewConfigFields
              control={editControl}
              errors={editErrors}
              disabled={adding}
              idPrefix="edit-crew-config"
            />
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
                disabled={adding || !canWrite}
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
                  {adding ? "Saving..." : "Save Config"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Crew Config"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>
          <p className="font-bold text-red-700">Warning:</p>
          <p className="mb-7 text-sm font-semibold text-red-700">
            This action will delete this crew config. Crew rules use the active
            config.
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
              disabled={adding || !canWrite}
              onClick={handleDeleteConfig}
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
                {adding ? "Deleting..." : "Delete Config"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default CrewConfig;
