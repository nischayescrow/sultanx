import { FiPlus } from "react-icons/fi";
import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Avatar from "@mui/material/Avatar";
import { IoSearch } from "react-icons/io5";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import {
  addUser,
  deleteUser,
  editUser,
  fetchUserById,
  searchUsers,
} from "../features/user/services/user.service";
import type { RootState } from "../store/store";
import BlockLoader from "../components/common/loader/BlockLoader";
import type { UserDoc } from "../features/user/user.type";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Controller, useForm } from "react-hook-form";
import {
  SignUpSchema,
  type SignUpSchemaType,
} from "../features/auth/schemas/auth.schema";
import { zodResolver } from "@hookform/resolvers/zod";
import InputAdornment from "@mui/material/InputAdornment";
import { IoEye, IoEyeOff } from "react-icons/io5";
import CircularProgress from "@mui/material/CircularProgress";
import toast from "react-hot-toast";
import MyDialog from "../components/ui/MyDialog";
import ActionButtons from "../components/ui/ActionButtons";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import {
  EditUserSchema,
  type EditUserSchemaType,
} from "../features/user/schemas/user.schema";
import { FaCircle } from "react-icons/fa";
import { PaginationOption } from "../components/common/Constants";
import { REASON_LABELS } from "../features/report/report.type";

const Users = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const currentAdminId = useSelector((state: RootState) => state.user.data?.id);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [fetchingUser, setFetchingUser] = useState(false);
  const [searchText, setSearchText] = useState("");

  const [totalUsers, setTotalUsers] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 5,
  });
  const [users, setUsers] = useState<UserDoc[]>([]);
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
  const [passEye, setPassEye] = useState(true);
  // The account as loaded: blocking an active Captain needs a reason (rule 17).
  const [editTarget, setEditTarget] = useState<{
    accStatus: number;
    staff: boolean;
  } | null>(null);

  const columns: GridColDef[] = useMemo(
    () => [
      { field: "id", headerName: "Id", width: 210 },
      { field: "playerId", headerName: "Player Id", width: 130 },
      {
        field: "picture",
        headerName: "Picture",
        type: "string",
        width: 70,
        align: "center",
        renderCell: (params) => (
          <div className="p-4 w-full h-full flex justify-center items-center">
            <Avatar
              alt="User picture"
              src={params.value}
              style={{
                width: 32,
                height: 32,
              }}
            />
          </div>
        ),
      },
      { field: "firstName", headerName: "First name", width: 130 },
      { field: "lastName", headerName: "Last name", width: 130 },
      {
        field: "totalCoins",
        headerName: "Coins",
        type: "number",
        width: 100,
      },
      {
        field: "totalTickets",
        headerName: "Tickets",
        type: "number",
        width: 100,
      },
      {
        field: "totalXp",
        headerName: "XP",
        type: "number",
        width: 100,
      },
      {
        field: "totalDriftScore",
        headerName: "Drift Score",
        type: "number",
        width: 120,
      },
      {
        field: "rank",
        headerName: "Rank",
        type: "number",
        width: 70,
      },
      {
        field: "rankText",
        headerName: "Rank Text",
        type: "string",
        width: 120,
      },
      {
        field: "level",
        headerName: "Level",
        type: "number",
        width: 70,
      },
      {
        field: "liveStatus",
        headerName: "Live status",
        type: "number",
        width: 150,
        align: "center",
        headerAlign: "center",
        renderCell: ({ value }) => (
          <>
            {value === 0 && (
              <p className="text-gray-400 font-semibold flex justify-center items-center gap-1.5">
                <FaCircle className="w-3 h-3 text-sm text-gray-400" />
                <span>Offline</span>
              </p>
            )}
            {value === 1 && (
              <p className="text-green-600 font-semibold flex justify-center items-center gap-1.5">
                <FaCircle className="w-3 h-3 text-sm text-green-600" />
                <span>Online</span>
              </p>
            )}
            {value === 2 && (
              <p className="text-blue-600 font-semibold flex justify-center items-center gap-1.5">
                <FaCircle className="w-3 h-3 text-sm text-blue-600" />
                <span>In Game</span>
              </p>
            )}
            {value === 3 && (
              <p className="text-orange-600 font-semibold flex justify-center items-center gap-1.5">
                <FaCircle className="w-3 h-3 text-sm text-orange-600" />
                <span>In Private Room</span>
              </p>
            )}
            {value === 4 && (
              <p className="text-purple-600 font-semibold flex justify-center items-center gap-1.5">
                <FaCircle className="w-3 h-3 text-sm text-purple-600" />
                <span>In Room</span>
              </p>
            )}
          </>
        ),
      },
      {
        field: "accStatus",
        headerName: "Account status",
        type: "number",
        width: 130,
        align: "center",
        renderCell: ({ value }) => (
          <>
            {value === 0 && (
              <p className="text-red-600 font-semibold">Blocked</p>
            )}
            {value === 1 && (
              <p className="text-green-600 font-semibold">Active</p>
            )}
          </>
        ),
      },
      {
        field: "actions",
        headerName: "Actions",
        width: 70,
        align: "center",
        sortable: false,
        filterable: false,
        renderCell: (params) => {
          if (currentAdminId && params.row.id === currentAdminId) {
            return null;
          }
          return <ActionButtons rowId={params.row.id} method={setEditDialog} />;
        },
      },
    ],
    [currentAdminId],
  );

  const searchUser = async (text: string = "") => {
    setLoading(true);
    try {
      const getAllUsersRes = await searchUsers(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setTotalUsers(getAllUsersRes.data.total);
      const rows = getAllUsersRes.data.data ?? [];
      setUsers(
        currentAdminId
          ? rows.filter((user: UserDoc) => user.id !== currentAdminId)
          : rows,
      );
    } catch (error: any) {
      setUsers([]);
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

  const handleUserSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchUser(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchUser(searchText);
  };

  useEffect(() => {
    handleUserSearch(searchText);
  }, [paginationModel, searchText]);

  const {
    control: addUserControl,
    handleSubmit: addUserSubmit,
    reset: addUserReset,
    formState: { errors: addUserError },
  } = useForm<SignUpSchemaType>({
    resolver: zodResolver(SignUpSchema),
    defaultValues: {
      first_name: "",
      last_name: "",
      email: "",
      password: "",
    },
  });

  const openAddDialog = () => {
    setAddDialog(true);
  };

  const closeAddDialog = () => {
    if (!adding) {
      setAddDialog(false);
      addUserReset();
    }
  };

  const handlePassEye = () => {
    setPassEye(!passEye);
  };

  const handleAddUser = async (data: SignUpSchemaType) => {
    setAdding(true);
    try {
      const addUserRes = await addUser(data);
      if (addUserRes.status === 201) {
        toast.success(addUserRes.data.message);
        handleUserSearch(searchText);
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
    control: editUserControl,
    handleSubmit: editUserSubmit,
    reset: editUserReset,
    setValue: editUserSetVal,
    setError: editUserSetError,
    watch: editUserWatch,
    formState: { errors: editUserError },
  } = useForm<EditUserSchemaType>({
    resolver: zodResolver(EditUserSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      accStatus: 1,
      ban_reason: undefined,
      ban_note: "",
    },
  });

  const editAccStatus = editUserWatch("accStatus");
  const banningCaptain =
    editTarget !== null &&
    !editTarget.staff &&
    editTarget.accStatus === 1 &&
    editAccStatus === 0;

  const openEditDialog = async (userId: string) => {
    if (currentAdminId && userId === currentAdminId) {
      toast.error("You cannot edit your own account!");
      closeEditDialog();
      return;
    }

    setFetchingUser(true);
    try {
      if (userId) {
        const fetchUser = await fetchUserById(userId);
        if (fetchUser?.data?.data) {
          const doc = fetchUser.data.data;
          editUserSetVal("firstName", doc.firstName ?? "");
          editUserSetVal("lastName", doc.lastName ?? "");
          editUserSetVal("accStatus", doc.accStatus);
          setEditTarget({
            accStatus: doc.accStatus,
            staff: doc.role != null,
          });
        }
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    } finally {
      setFetchingUser(false);
    }
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editUserReset();
      setEditTarget(null);
    }
  };

  const handleSaveUser = async (data: EditUserSchemaType) => {
    if (!editDialog.id) {
      toast.error("User id do not found!");
      return;
    }

    if (currentAdminId && editDialog.id === currentAdminId) {
      toast.error("You cannot edit your own account!");
      return;
    }

    // Only a new block on a Captain carries the reason and note.
    const { ban_reason, ban_note, ...fields } = data;
    if (banningCaptain && !ban_reason) {
      editUserSetError("ban_reason", {
        message: "Pick a reason category to block a Captain.",
      });
      return;
    }
    const body: EditUserSchemaType = banningCaptain
      ? { ...fields, ban_reason, ...(ban_note ? { ban_note } : {}) }
      : fields;

    setAdding(true);
    try {
      const editUserRes = await editUser(editDialog.id, body);
      if (editUserRes.status === 200) {
        // Unblocking a player who is still suspended (M13) removes the ban but keeps the account blocked.
        if (data.accStatus === 1 && editUserRes.data.data?.accStatus === 0) {
          toast(editUserRes.data.message, { icon: "⚠️", duration: 10000 });
        } else {
          toast.success(editUserRes.data.message);
        }
        handleUserSearch(searchText);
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

  const handleDeleteUser = async () => {
    if (!editDialog.id) {
      toast.error("User id do not found!");
      return;
    }

    if (currentAdminId && editDialog.id === currentAdminId) {
      toast.error("You cannot delete your own account!");
      return;
    }

    setAdding(true);
    try {
      const delUserRes = await deleteUser(editDialog.id);
      if (delUserRes.status === 200) {
        toast.success(delUserRes.data.message);
        handleUserSearch(searchText);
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
          <p className="text-xl font-bold">Users</p>
          <p>Manage your users</p>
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
              placeholder="Search for user / player id..."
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
            <span>Add User</span>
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
                rows={users}
                rowCount={totalUsers}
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

      {/* Add User Dialog */}
      <MyDialog onClose={closeAddDialog} open={addDialog} headerText="Add User">
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addUserSubmit(handleAddUser)}
        >
          <div className="mb-3">
            <Controller
              name="first_name"
              control={addUserControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="First name"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addUserError.first_name
                      ? addUserError.first_name.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="last_name"
              control={addUserControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Last name"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addUserError.last_name
                      ? addUserError.last_name.message
                      : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-3">
            <Controller
              name="email"
              control={addUserControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="email"
                    fullWidth
                    size="small"
                    label="Email"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addUserError.email ? addUserError.email.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          <div className="mb-5">
            <Controller
              name="password"
              control={addUserControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    fullWidth
                    size="small"
                    label="Password"
                    type={passEye ? "text" : "password"}
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                    autoComplete="new-password"
                    slotProps={{
                      input: {
                        endAdornment: (
                          <InputAdornment position="start">
                            <button
                              type="button"
                              className="block p-2 text-xl text-black cursor-pointer disabled:text-[#e0e0e0]"
                              onClick={handlePassEye}
                              disabled={adding}
                            >
                              {passEye ? <IoEyeOff /> : <IoEye />}
                            </button>
                          </InputAdornment>
                        ),
                      },
                    }}
                    sx={{
                      "& .MuiOutlinedInput-root": {
                        paddingRight: 0,
                      },
                    }}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addUserError.password ? addUserError.password.message : ""}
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
                {adding ? "Adding..." : "Add User"}
              </div>
            </Button>
          </div>
        </form>
      </MyDialog>

      {/* Edit User Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "edit"}
        headerText="Edit User"
      >
        <div className="relative">
          {fetchingUser && <BlockLoader />}

          <form
            className="w-lg p-7 bg-white rounded-sm shadow-md"
            onSubmit={editUserSubmit(handleSaveUser)}
          >
            <div className="mb-3">
              <Controller
                name="firstName"
                control={editUserControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="First name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editUserError.firstName
                        ? editUserError.firstName.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="lastName"
                control={editUserControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Last name"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {editUserError.lastName
                        ? editUserError.lastName.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            <div className="mb-3">
              <Controller
                name="accStatus"
                control={editUserControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="user-status-select-label">
                      Account Status
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="user-status-select-label"
                      id="user-status-select"
                      value={value}
                      label="Account Status"
                      onChange={onChange}
                      disabled={adding}
                    >
                      <MenuItem value={0}>
                        <p className="text-red-600 font-semibold">Blocked</p>
                      </MenuItem>
                      <MenuItem value={1}>
                        <p className="text-green-600 font-semibold">Active</p>
                      </MenuItem>
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editUserError.accStatus
                        ? editUserError.accStatus.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {banningCaptain && (
              <>
                <div className="mb-3">
                  <Controller
                    name="ban_reason"
                    control={editUserControl}
                    render={({ field: { onChange, value, name } }) => (
                      <FormControl fullWidth size="small">
                        <InputLabel id="ban-reason-select-label">
                          Reason category
                        </InputLabel>
                        <Select
                          name={name}
                          labelId="ban-reason-select-label"
                          id="ban-reason-select"
                          value={value ?? ""}
                          label="Reason category"
                          onChange={onChange}
                          disabled={adding}
                        >
                          {(
                            Object.keys(REASON_LABELS) as Array<
                              keyof typeof REASON_LABELS
                            >
                          ).map((reason) => (
                            <MenuItem key={reason} value={reason}>
                              {REASON_LABELS[reason]}
                            </MenuItem>
                          ))}
                        </Select>
                        <p className="min-h-5 text-sm text-red-600">
                          {editUserError.ban_reason
                            ? editUserError.ban_reason.message
                            : ""}
                        </p>
                      </FormControl>
                    )}
                  />
                </div>

                <div className="mb-3">
                  <Controller
                    name="ban_note"
                    control={editUserControl}
                    render={({ field: { onChange, value, name } }) => (
                      <>
                        <TextField
                          type="text"
                          fullWidth
                          size="small"
                          multiline
                          minRows={2}
                          label="Note (optional)"
                          variant="outlined"
                          name={name}
                          value={value ?? ""}
                          onChange={onChange}
                          disabled={adding}
                        />
                        <p className="min-h-5 text-sm text-red-600">
                          {editUserError.ban_note
                            ? editUserError.ban_note.message
                            : ""}
                        </p>
                      </>
                    )}
                  />
                </div>

                <p className="mb-3 text-sm text-gray-600">
                  Blocking opens a permanent suspension case. The Captain sees
                  the suspension screen and can appeal once (Ban Appeals).
                </p>
              </>
            )}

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
                  {adding ? "Saving..." : "Save User"}
                </div>
              </Button>
            </div>
          </form>
        </div>
      </MyDialog>

      {/* Delete User Dialog */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete User"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>

          <p className="font-bold text-red-700">Warning:</p>
          <p className="text-sm font-semibold text-red-700">
            Before deleting the user, please make sure to block their account
            first.
          </p>
          <p className="mb-7 text-sm font-semibold text-red-700">
            This action will delete the user and all of their related data from
            all the modules!!!.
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
              onClick={handleDeleteUser}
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
                {adding ? "Deleting..." : "Delete User"}
              </div>
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default Users;
