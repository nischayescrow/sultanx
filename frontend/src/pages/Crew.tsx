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
import { PaginationOption } from "../components/common/Constants";
import {
  AddCrewSchema,
  EditCrewSchema,
  type AddCrewSchemaType,
  type EditCrewSchemaType,
} from "../features/crew/schemas/crew.schema";
import type { CrewDetailDoc, CrewDoc } from "../features/crew/types/crew.type";
import { applyNumberBox, numberBoxShown } from "../features/game-config/numberBox";
import {
  addCrew,
  deleteCrew,
  editCrew,
  fetchCrewById,
  searchCrews,
  updateCrewMember,
} from "../features/crew/services/crew.service";

const roleLabel = (role: number) => {
  if (role === 0) return "Leader";
  if (role === 1) return "Officer";
  return "Member";
};

const Crew = () => {
  const debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingCrew, setFetchingCrew] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [totalCrews, setTotalCrews] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [crews, setCrews] = useState<CrewDoc[]>([]);
  const [addDialog, setAddDialog] = useState(false);
  const [detail, setDetail] = useState<CrewDetailDoc | null>(null);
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
    control: addCrewControl,
    handleSubmit: addCrewSubmit,
    reset: addCrewReset,
    formState: { errors: addCrewError },
  } = useForm({
    resolver: zodResolver(AddCrewSchema),
    defaultValues: {
      name: "",
      tag: "",
      emblemId: 1,
      visibility: 0,
      leaderPlayerId: "",
    },
  });

  const {
    control: editCrewControl,
    handleSubmit: editCrewSubmit,
    reset: editCrewReset,
    setValue: editCrewSetVal,
    formState: { errors: editCrewError },
  } = useForm({
    resolver: zodResolver(EditCrewSchema),
    defaultValues: {
      name: "",
      tag: "",
      emblemId: 1,
      visibility: 0,
    },
  });

  const columns: GridColDef[] = [
    {
      field: "name",
      headerName: "Name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 180,
    },
    {
      field: "tag",
      headerName: "Tag",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 90,
    },
    {
      field: "crewCode",
      headerName: "Code",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "emblemId",
      headerName: "Emblem",
      type: "number",
      headerAlign: "left",
      align: "center",
      width: 90,
    },
    {
      field: "visibility",
      headerName: "Visibility",
      type: "number",
      width: 120,
      headerAlign: "center",
      align: "center",
      renderCell: ({ value }) => (
        <>
          {value === 0 && (
            <p className="text-green-600 font-semibold">Public</p>
          )}
          {value === 1 && (
            <p className="text-slate-500 font-semibold">Private</p>
          )}
        </>
      ),
    },
    {
      field: "leaderName",
      headerName: "Leader",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 180,
    },
    {
      field: "memberCount",
      headerName: "Members",
      type: "number",
      headerAlign: "left",
      align: "center",
      width: 100,
    },
    {
      field: "seasonScore",
      headerName: "Season score",
      type: "number",
      headerAlign: "left",
      align: "center",
      width: 130,
      renderCell: ({ value }) => (
        <span>{value === null || value === undefined ? "—" : value}</span>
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

  const searchCrew = async (text: string = "") => {
    setLoading(true);
    try {
      const res = await searchCrews(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalCrews(res.data.total ?? 0);
      setCrews(res.data.data ?? []);
    } catch (error: any) {
      setCrews([]);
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

  const handleCrewSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchCrew(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchCrew(searchText);
  };

  useEffect(() => {
    handleCrewSearch(searchText);
  }, [paginationModel, searchText]);

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addCrewReset();
    }
  };

  const handleAddCrew = async (data: AddCrewSchemaType) => {
    setAdding(true);
    try {
      const res = await addCrew({
        ...data,
        tag: data.tag.toUpperCase(),
      });
      if (res.status === 201) {
        toast.success(res.data.message);
        handleCrewSearch(searchText);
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

  const openEditDialog = async (crewId: string) => {
    setFetchingCrew(true);
    try {
      const res = await fetchCrewById(crewId);
      const doc = res.data.data as CrewDetailDoc;
      setDetail(doc);
      editCrewSetVal("name", doc.name);
      editCrewSetVal("tag", doc.tag);
      editCrewSetVal("emblemId", doc.emblemId);
      editCrewSetVal("visibility", doc.visibility);
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
      setEditDialog({ status: false, actionType: null, id: null });
    } finally {
      setTimeout(() => {
        setFetchingCrew(false);
      }, 300);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({ status: false, actionType: null, id: null });
      setDetail(null);
      editCrewReset();
    }
  };

  const handleSaveCrew = async (data: EditCrewSchemaType) => {
    if (!editDialog.id) return;
    setAdding(true);
    try {
      const res = await editCrew(editDialog.id, {
        ...data,
        tag: data.tag.toUpperCase(),
      });
      toast.success(res.data.message);
      handleCrewSearch(searchText);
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

  const handleDeleteCrew = async () => {
    if (!editDialog.id) return;
    setAdding(true);
    try {
      const res = await deleteCrew(editDialog.id);
      toast.success(res.data.message);
      handleCrewSearch(searchText);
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

  const handleMember = async (playerId: string, memberAction: number) => {
    if (!editDialog.id) return;
    setAdding(true);
    try {
      const res = await updateCrewMember(
        editDialog.id,
        playerId,
        memberAction,
      );
      toast.success(res.data.message);
      await openEditDialog(editDialog.id);
      handleCrewSearch(searchText);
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
    if (editDialog.status && editDialog.id) {
      switch (editDialog.actionType) {
        case "view": {
          break;
        }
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
          <p className="text-xl font-bold">Crews</p>
          <p>Manage your crews</p>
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
              placeholder="Search name, tag, or code..."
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
            <span>Add Crew</span>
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
                rows={crews}
                rowCount={totalCrews}
                columns={columns}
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
        headerText="Add Crew"
      >
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          noValidate
          onSubmit={addCrewSubmit(handleAddCrew)}
        >
          <div className="mb-3">
            <Controller
              name="name"
              control={addCrewControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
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
                    {addCrewError.name ? addCrewError.name.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="tag"
              control={addCrewControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Tag"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCrewError.tag ? addCrewError.tag.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="leaderPlayerId"
              control={addCrewControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Leader player id"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCrewError.leaderPlayerId
                      ? addCrewError.leaderPlayerId.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="emblemId"
              control={addCrewControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="number"
                    fullWidth
                    size="small"
                    label="Emblem"
                    variant="outlined"
                    name={name}
                    value={numberBoxShown(value)}
                    onChange={(event) =>
                      // BF68: an emptied box stays empty and blocks Save; a typed 0 stays 0.
                      applyNumberBox(event.target.value, false, (v) => onChange(v))
                    }
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addCrewError.emblemId ? addCrewError.emblemId.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="visibility"
              control={addCrewControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="add-crew-visibility-label">
                    Visibility
                  </InputLabel>
                  <Select
                    name={name}
                    labelId="add-crew-visibility-label"
                    value={value}
                    label="Visibility"
                    onChange={onChange}
                    disabled={adding}
                  >
                    <MenuItem value={0}>
                      <p className="text-green-600 font-semibold">Public</p>
                    </MenuItem>
                    <MenuItem value={1}>
                      <p className="text-slate-500 font-semibold">Private</p>
                    </MenuItem>
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addCrewError.visibility
                      ? addCrewError.visibility.message
                      : ""}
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
                        color: "currentColor",
                      },
                    }}
                  />
                )}
                {adding ? "Adding..." : "Add Crew"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit Crew"
      >
        <div className="relative">
          {fetchingCrew && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            noValidate
            onSubmit={editCrewSubmit(handleSaveCrew)}
          >
            <div className="mb-3">
              <Controller
                name="name"
                control={editCrewControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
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
                      {editCrewError.name ? editCrewError.name.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="tag"
                control={editCrewControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Tag"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCrewError.tag ? editCrewError.tag.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
                <Controller
                name="emblemId"
                control={editCrewControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="number"
                      fullWidth
                      size="small"
                      label="Emblem"
                      variant="outlined"
                      name={name}
                      value={numberBoxShown(value)}
                      onChange={(event) =>
                        // BF68: an emptied box stays empty and blocks Save; a typed 0 stays 0.
                        applyNumberBox(event.target.value, false, (v) => onChange(v))
                      }
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editCrewError.emblemId
                        ? editCrewError.emblemId.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="visibility"
                control={editCrewControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="edit-crew-visibility-label">
                      Visibility
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="edit-crew-visibility-label"
                      value={value}
                      label="Visibility"
                      onChange={onChange}
                      disabled={adding}
                    >
                      <MenuItem value={0}>
                        <p className="text-green-600 font-semibold">Public</p>
                      </MenuItem>
                      <MenuItem value={1}>
                        <p className="text-slate-500 font-semibold">Private</p>
                      </MenuItem>
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editCrewError.visibility
                        ? editCrewError.visibility.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            <p className="mb-2 font-semibold">
              Members
              {detail ? ` (${detail.memberCount}/${detail.maxMembers})` : ""}
            </p>
            <div className="mb-5 max-h-64 overflow-auto border border-slate-200 rounded-sm">
              {(detail?.members ?? []).map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {`${member.firstName ?? ""} ${member.lastName ?? ""}`.trim() ||
                        member.playerId}
                    </p>
                    <p className="text-slate-500">
                      {member.playerId} · {roleLabel(member.role)}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    {member.role === 2 && (
                      <Button
                        type="button"
                        size="small"
                        variant="contained"
                        disabled={adding}
                        onClick={() => handleMember(member.playerId, 0)}
                      >
                        Promote
                      </Button>
                    )}
                    {member.role !== 0 && (
                      <Button
                        type="button"
                        size="small"
                        variant="contained"
                        disabled={adding}
                        onClick={() => handleMember(member.playerId, 1)}
                      >
                        Make leader
                      </Button>
                    )}
                    {member.role !== 0 && (
                      <Button
                        type="button"
                        size="small"
                        variant="contained"
                        color="error"
                        disabled={adding}
                        onClick={() => handleMember(member.playerId, 2)}
                      >
                        Remove
                      </Button>
                    )}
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
                          color: "currentColor",
                        },
                      }}
                    />
                  )}
                  {adding ? "Saving..." : "Save Crew"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete Crew"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>
          <p className="font-bold text-red-700">Warning:</p>
          <p className="mb-7 text-sm font-semibold text-red-700">
            This action will delete the crew, its members, join requests, and
            season scores.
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
              onClick={handleDeleteCrew}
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
                {adding ? "Deleting..." : "Delete Crew"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default Crew;
