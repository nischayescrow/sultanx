import { FiPlus } from "react-icons/fi";
import { LuFilter } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import Avatar from "@mui/material/Avatar";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import {
  addUser,
  deleteUser,
  editUser,
  fetchUserById,
  searchUsers,
} from "../features/user/services/user.service";
import BlockLoader from "../components/common/loader/BlockLoader";
import type { UserDoc } from "../features/user/user.type";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Controller, useForm } from "react-hook-form";

import {
  AuthType,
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
import Switch from "@mui/material/Switch";
import { connectSocket, socket } from "../socket/socket";
import { useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { FaCircle } from "react-icons/fa";
import { PaginationOption } from "../components/common/Constants";

const Users = () => {
  //redux state
  const access_token = useSelector(
    (state: RootState) => state.user.access_token,
  );

  // component state
  let debounceTimerRef = useRef<number | null>(null);
  let liveStatusTimerRef: number | null = null;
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
  const [isConnected, setIsConnected] = useState(false);

  // User MUI table columns
  const columns: GridColDef[] = [
    { field: "id", headerName: "Id", width: 210 },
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

    { field: "first_name", headerName: "First name", width: 130 },
    { field: "last_name", headerName: "Last name", width: 130 },
    {
      field: "auth_id",
      headerName: "Auth Id",
      type: "string",
      width: 200,
    },
    {
      field: "auth_type",
      headerName: "Auth Type",
      width: 150,
      headerAlign: "left",
      align: "left",
      renderCell: ({ value }) => (
        <>
          {value === AuthType.GOOGLE && <p className="">Google Signup</p>}
          {value === AuthType.FACEBOOK && <p className="">Facebook Signup</p>}
          {value === AuthType.EMAIL && <p className="">Email Signup</p>}
        </>
      ),
    },
    {
      field: "auth_id_verified",
      headerName: "Auth Id verified",
      width: 130,
      renderCell: ({ value }) => (
        <>
          {value && <p className="text-green-600 font-semibold">Verified</p>}
          {!value && <p className="text-red-600 font-semibold">Not Verified</p>}
        </>
      ),
    },
    {
      field: "totalCoins",
      headerName: "Coins",
      type: "string",
      width: 150,
    },
    {
      field: "totalXp",
      headerName: "XP",
      type: "string",
      width: 150,
    },
    {
      field: "totalDriftScore",
      headerName: "Drift Score",
      type: "string",
      width: 150,
    },
    {
      field: "rank",
      headerName: "Rank",
      type: "string",
      width: 50,
    },
    {
      field: "level",
      headerName: "Level",
      type: "string",
      width: 50,
    },
    {
      field: "live_status",
      headerName: "Live status",
      type: "number",
      width: 130,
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
        </>
      ),
    },
    {
      field: "acc_status",
      headerName: "Account status",
      type: "number",
      width: 130,
      align: "center",
      renderCell: ({ value }) => (
        <>
          {value === 0 && <p className="text-red-600 font-semibold">Blocked</p>}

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
      align: "center",
      sortable: false,
      filterable: false,
      renderCell: (params) => {
        return <ActionButtons rowId={params.row.id} method={setEditDialog} />;
      },
    },
  ];

  // <==================== GetAllUsers OR SearchUser ====================>
  const searchUser = async (text: string = "") => {
    setLoading(true);
    const getAllUsersRes = await searchUsers(
      text,
      paginationModel.pageSize,
      paginationModel.page,
    );
    setTimeout(() => {
      setLoading(false);
    }, 300);
    console.log("getAllUsersRes: ", getAllUsersRes);

    if (getAllUsersRes) {
      setTotalUsers(getAllUsersRes.data.total);
      setUsers(getAllUsersRes.data.data);
    } else {
      setUsers([]);
    }
  };

  const handleUserSearch = (text: string = "") => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    debounceTimerRef.current = setTimeout(async () => {
      await searchUser(text);
    }, 500);
  };

  const updateUsersStatus = (response: {
    data: { user_id: string; live_status: number }[];
  }) => {
    // console.log("updateUsersStatus: ", response.data);

    setUsers((prev) => {
      let temp = [...prev];

      for (let usr of temp) {
        const usrStatus = response.data.filter((u) => u.user_id === usr.id);
        if (usrStatus && usrStatus.length > 0) {
          usr.live_status = usrStatus[0].live_status;
        }
      }

      return temp;
    });
  };

  useEffect(() => {
    console.log("Socket try to connect....");
    connectSocket(access_token as string);

    function onConnect() {
      console.log("Socket connected");
      setIsConnected(true);
    }
    function onDisconnect() {
      console.log("Socket disconnected");
      setIsConnected(false);
    }
    function onConnError(err: any) {
      console.log("Socket connection error: ", err);
      setIsConnected(false);
    }
    function onReconnFailed(err: any) {
      console.log("Socket re-connection error: ", err);
      setIsConnected(false);
    }

    if (socket) {
      socket.on("connect", onConnect);
      socket.on("disconnect", onDisconnect);
      socket.on("connect_error", onConnError);
      socket.on("reconnect_failed", onReconnFailed);
      socket.on("user:status:response", updateUsersStatus);
    }

    return () => {
      if (socket) {
        socket.off("connect", onConnect);
        socket.off("disconnect", onDisconnect);
        socket.off("connect_error", onConnError);
        socket.off("reconnect_failed", onReconnFailed);
        socket.off("user:status:response", updateUsersStatus);
        socket.disconnect();
      }

      if (liveStatusTimerRef) {
        clearInterval(liveStatusTimerRef);
      }
    };
  }, []);

  useEffect(() => {
    handleUserSearch(searchText);
  }, [paginationModel, searchText]);

  useEffect(() => {
    if (liveStatusTimerRef) {
      clearInterval(liveStatusTimerRef);
    }

    console.log("isConnected: ", isConnected);

    if (users.length > 0 && isConnected) {
      liveStatusTimerRef = setInterval(() => {
        if (socket) {
          const userIds = users.map((u) => u.id);
          socket.emit("user:status", {
            users: userIds,
          });
        } else {
          console.log("Socket-Error: ", users.length, isConnected);
        }
      }, 5000);
    }

    return () => {
      if (liveStatusTimerRef) {
        clearInterval(liveStatusTimerRef);
      }
    };
  }, [users, isConnected]);

  // <==================== Add user ====================>
  let {
    control: addUserControl,
    handleSubmit: addUserSubmit,
    reset: addUserReset,
    formState: { errors: addUserError },
  } = useForm<SignUpSchemaType>({
    resolver: zodResolver(SignUpSchema),
    defaultValues: {
      first_name: "",
      last_name: "",
      auth_type: -1,
      auth_id: "",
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
    console.log(data);
    setAdding(true);
    const addUserRes = await addUser(data);
    setTimeout(() => {
      setAdding(false);

      console.log(addUserRes);

      if (addUserRes && addUserRes.status === 201) {
        toast.success(addUserRes.data.message);
        handleUserSearch(searchText);
        closeAddDialog();
      }
    }, 300);
  };

  // <==================== Edit user ====================>
  let {
    control: editUserControl,
    handleSubmit: editUserSubmit,
    reset: editUserReset,
    setValue: editUserSetVal,
    formState: { errors: editUserError },
  } = useForm<EditUserSchemaType>({
    resolver: zodResolver(EditUserSchema),
    defaultValues: {
      first_name: "",
      last_name: "",
      auth_type: -1,
      auth_id: "",
      password: "",
      acc_status: 0,
    },
  });

  const openEditDialog = async (user_id: string) => {
    console.log("user_id: ", user_id);
    setFetchingUser(true);
    if (user_id) {
      const fetchUser = await fetchUserById(user_id);

      console.log("fetchUser: ", fetchUser);
      if (fetchUser && fetchUser.data) {
        editUserSetVal("first_name", fetchUser.data.data.first_name);
        editUserSetVal("last_name", fetchUser.data.data.last_name);
        editUserSetVal("auth_id", fetchUser.data.data.auth_id);
        editUserSetVal("auth_type", fetchUser.data.data.auth_type);
        editUserSetVal("password", fetchUser.data.data.password);
        editUserSetVal(
          "auth_id_verified",
          fetchUser.data.data.auth_id_verified,
        );
        editUserSetVal("acc_status", fetchUser.data.data.acc_status);
      }
    }
    setFetchingUser(false);
  };

  const closeEditDialog = () => {
    if (!adding) {
      setEditDialog({
        status: false,
        actionType: null,
        id: null,
      });
      editUserReset();
    }
  };

  const handleSaveUser = async (data: any) => {
    if (!editDialog.id) {
      toast.error("User id do not found!");
      throw new Error("User id do not found!");
    }

    console.log(data);
    setAdding(true);
    const editUserRes = await editUser(editDialog.id, data);
    setAdding(false);

    console.log(editUserRes);

    if (editUserRes && editUserRes.status === 200) {
      toast.success(editUserRes.data.message);
      handleUserSearch(searchText);
      closeEditDialog();
    }
  };

  // <==================== Delete user ====================>
  const handleDeleteUser = async () => {
    if (!editDialog.id) {
      toast.error("User id do not found!");
      throw new Error("User id do not found!");
    }

    setAdding(true);
    const delUserRes = await deleteUser(editDialog.id);
    setAdding(false);

    console.log(delUserRes);

    if (delUserRes && delUserRes.status === 200) {
      toast.success(delUserRes.data.message);
      handleUserSearch(searchText);
      closeEditDialog();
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
      {/* header */}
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
            <span>Add User</span>
          </button>
        </div>
      </div>

      {/* User Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        {/* Search */}
        <div className="relative m-4 ms-0">
          <input
            type="text"
            value={searchText}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              setSearchText(event.target.value)
            }
            className=" border border-slate-200 rounded-sm p-1.5 px-10 w-sm placeholder:font-semibold placeholder:text-sm"
            placeholder="Search for user..."
          />

          <button
            type="button"
            className="h-full px-2.5 rounded-sm absolute left-0 top-1/2 -translate-y-1/2 cursor-pointer hover:scale-105"
          >
            <IoSearch className="text-lg" />
          </button>
        </div>

        {/* User Data grid */}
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
                checkboxSelection
                sx={{ border: 0 }}
              />
            </Paper>
          )}
        </div>
      </div>

      {/* Add User dialog */}
      <MyDialog onClose={closeAddDialog} open={addDialog} headerText="Add User">
        <form
          className="w-lg p-7 bg-white rounded-sm shadow-md"
          onSubmit={addUserSubmit(handleAddUser)}
        >
          {/* First name */}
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

          {/* Last name */}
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

          {/* Auth Type */}
          <div className="mb-3">
            <Controller
              name="auth_type"
              control={addUserControl}
              render={({ field: { onChange, value, name } }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="auth-type-select-label">Auth Type</InputLabel>
                  <Select
                    name={name}
                    labelId="auth-type-select-label"
                    id="auth-type-select"
                    value={value}
                    label="Auth Type"
                    onChange={onChange}
                    disabled={adding}
                  >
                    <MenuItem value={-1}>None</MenuItem>
                    <MenuItem value={AuthType.GOOGLE}>Google Signup</MenuItem>
                    <MenuItem value={AuthType.FACEBOOK}>
                      Facebook Signup
                    </MenuItem>
                    <MenuItem value={AuthType.EMAIL}>Email Signup</MenuItem>
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {addUserError.auth_type
                      ? addUserError.auth_type.message
                      : ""}
                  </p>
                </FormControl>
              )}
            />
          </div>

          {/* Auth Id */}
          <div className="mb-3">
            <Controller
              name="auth_id"
              control={addUserControl}
              render={({ field: { onChange, value, name } }) => (
                <>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    label="Auth Id"
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    disabled={adding}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {addUserError.auth_id ? addUserError.auth_id.message : ""}
                  </p>
                </>
              )}
            />
          </div>

          {/* Password */}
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

      {/* Edit User dialog */}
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
            {/* First name */}
            <div className="mb-3">
              <Controller
                name="first_name"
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
                      {editUserError.first_name
                        ? editUserError.first_name.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Last name */}
            <div className="mb-3">
              <Controller
                name="last_name"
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
                      {editUserError.last_name
                        ? editUserError.last_name.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Auth Type */}
            <div className="mb-3">
              <Controller
                name="auth_type"
                control={editUserControl}
                render={({ field: { onChange, value, name } }) => (
                  <FormControl fullWidth size="small">
                    <InputLabel id="auth-type-select-label">
                      Auth Type
                    </InputLabel>
                    <Select
                      name={name}
                      labelId="auth-type-select-label"
                      id="auth-type-select"
                      value={value}
                      label="Auth Type"
                      onChange={onChange}
                      disabled={adding}
                    >
                      <MenuItem value={-1}>None</MenuItem>
                      <MenuItem value={AuthType.GOOGLE}>Google Signup</MenuItem>
                      <MenuItem value={AuthType.FACEBOOK}>
                        Facebook Signup
                      </MenuItem>
                      <MenuItem value={AuthType.EMAIL}>Email Signup</MenuItem>
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editUserError.auth_type
                        ? editUserError.auth_type.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {/* Auth Id */}
            <div className="mb-3">
              <Controller
                name="auth_id"
                control={editUserControl}
                render={({ field: { onChange, value, name } }) => (
                  <>
                    <TextField
                      type="text"
                      fullWidth
                      size="small"
                      label="Auth Id"
                      variant="outlined"
                      name={name}
                      value={value}
                      onChange={onChange}
                      disabled={adding}
                    />
                    <p className="min-h-5 text-sm text-red-600">
                      {addUserError.auth_id ? addUserError.auth_id.message : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Password */}
            <div className="mb-2">
              <Controller
                name="password"
                control={editUserControl}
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
                      {editUserError.password
                        ? editUserError.password.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Auth id Verified */}
            <div className="mb-5 flex items-center gap-3">
              <p className="">Auth id verification:</p>
              <Controller
                name="auth_id_verified"
                control={editUserControl}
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
                      {editUserError.auth_id_verified
                        ? editUserError.auth_id_verified.message
                        : ""}
                    </p>
                  </>
                )}
              />
            </div>

            {/* Account Status */}
            <div className="mb-3">
              <Controller
                name="acc_status"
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
                      <MenuItem value={2}>
                        <p className="text-orange-600 font-semibold">Deleted</p>
                      </MenuItem>
                    </Select>
                    <p className="min-h-5 text-sm text-red-600">
                      {editUserError.acc_status
                        ? editUserError.acc_status.message
                        : ""}
                    </p>
                  </FormControl>
                )}
              />
            </div>

            {/* Action buttons */}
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

      {/* Delete confirmation */}
      <MyDialog
        onClose={closeEditDialog}
        open={editDialog.status && editDialog.actionType === "delete"}
        headerText="Delete User"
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
