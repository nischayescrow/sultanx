import { LuRefreshCcw } from "react-icons/lu";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import { IoSearch } from "react-icons/io5";
import { useEffect, useRef, useState } from "react";
import BlockLoader from "../components/common/loader/BlockLoader";
import { PaginationOption } from "../components/common/Constants";
import { ConvertSeconds, FormateDate } from "../utils/helperFunctions";
import { searchRooms } from "../features/custom-room/services/custom-room.service";
import type { CustomRoomDocType } from "../features/custom-room/custom-room.type";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import { fetchAllMode } from "../features/gamemode/services/gameMode.service";
import toast from "react-hot-toast";

dayjs.extend(utc);

const CustomRoom = () => {
  let debounceTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState<string | undefined>(undefined);
  const [totalRooms, setTotalRooms] = useState<number>(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 20,
  });
  const [rooms, setRooms] = useState<CustomRoomDocType[]>([]);
  const [filters, setFilters] = useState<Record<string, any>>({});
  const [gameModes, setGameModes] = useState<{ id: string; name: string }[]>(
    [],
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
      field: "roomId",
      headerName: "Room Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "roomType",
      headerName: "Room Type",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 150,
      renderCell: ({ value }) => (
        <p>
          {value === 0 && "ONLINE ROOM"}
          {value === 1 && "CREATED ROOM"}
          {value === 2 && "JOIN ROOM"}
          {value === 3 && "TRAINING"}
        </p>
      ),
    },
    {
      field: "roomStatus",
      headerName: "Room status",
      type: "number",
      headerAlign: "center",
      width: 130,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value === 0 && (
            <p className="max-h-6 px-4 bg-blue-100 flex items-center justify-center rounded-sm">
              <span className="text-blue-600 font-semibold">OPEN</span>
            </p>
          )}
          {value === 1 && (
            <p className="max-h-6 px-4 bg-red-100 flex items-center justify-center rounded-sm">
              <span className="text-red-600 font-semibold">CLOSED</span>
            </p>
          )}
          {value === 2 && (
            <p className="max-h-6 px-4 bg-purple-100 flex items-center justify-center rounded-sm">
              <span className="text-purple-600 font-semibold">ABORTED</span>
            </p>
          )}
        </div>
      ),
    },
    {
      field: "isPrivateRoom",
      headerName: "Is Private Room",
      headerAlign: "left",
      align: "left",
      width: 130,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value && (
            <p className="max-h-6 px-4 bg-green-100 flex items-center justify-center rounded-sm">
              <span className="text-green-600 font-semibold">Yes</span>
            </p>
          )}
          {!value && (
            <p className="max-h-6 px-4 bg-red-100 flex items-center justify-center rounded-sm">
              <span className="text-red-600 font-semibold">No</span>
            </p>
          )}
        </div>
      ),
    },
    {
      field: "startedAt",
      headerName: "Start Date",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        `${new Date(params.value).toLocaleString("en-IN")}`,
    },
    {
      field: "endedAt",
      headerName: "End Date",
      type: "string",
      width: 180,
      headerAlign: "left",
      align: "left",
      renderCell: (params) =>
        `${new Date(params.value).toLocaleString("en-IN")}`,
    },
    {
      field: "matchId",
      headerName: "Match Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "gameModeName",
      headerName: "Game Mode",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "userId",
      headerName: "User Id",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "firstName",
      headerName: "First name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "lastName",
      headerName: "Last name",
      type: "string",
      headerAlign: "left",
      align: "left",
      width: 210,
    },
    {
      field: "position",
      headerName: "Position",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 80,
    },
    {
      field: "settled",
      headerName: "Settled",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value && (
            <p className="max-h-6 px-4 bg-green-100 flex items-center justify-center rounded-sm">
              <span className="text-green-600 font-semibold">Yes</span>
            </p>
          )}
          {!value && (
            <p className="max-h-6 px-4 bg-red-100 flex items-center justify-center rounded-sm">
              <span className="text-red-600 font-semibold">No</span>
            </p>
          )}
        </div>
      ),
    },
    {
      field: "finishTimeSec",
      headerName: "Play Time",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 120,
      renderCell: ({ value }) => <p className="">{ConvertSeconds(value)}</p>,
    },
    {
      field: "xp",
      headerName: "XP",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 80,
    },
    {
      field: "coins",
      headerName: "Coins",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 80,
    },
    {
      field: "driftScore",
      headerName: "Drift score",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 120,
    },
    {
      field: "stayTop2",
      headerName: "Stay In Top 2",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value && (
            <p className="max-h-6 px-4 bg-green-100 flex items-center justify-center rounded-sm">
              <span className="text-green-600 font-semibold">Yes</span>
            </p>
          )}
          {!value && (
            <p className="max-h-6 px-4 bg-red-100 flex items-center justify-center rounded-sm">
              <span className="text-red-600 font-semibold">No</span>
            </p>
          )}
        </div>
      ),
    },
    {
      field: "photoSnaps",
      headerName: "Photo Snap",
      headerAlign: "left",
      align: "left",
      width: 100,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value && (
            <p className="max-h-6 px-4 bg-green-100 flex items-center justify-center rounded-sm">
              <span className="text-green-600 font-semibold">Yes</span>
            </p>
          )}
          {!value && (
            <p className="max-h-6 px-4 bg-red-100 flex items-center justify-center rounded-sm">
              <span className="text-red-600 font-semibold">No</span>
            </p>
          )}
        </div>
      ),
    },
    {
      field: "reachedFinal3",
      headerName: "Reached Final 3",
      headerAlign: "left",
      align: "left",
      width: 130,
      renderCell: ({ value }) => (
        <div className="w-full h-full flex justify-start items-center">
          {value && (
            <p className="max-h-6 px-4 bg-green-100 flex items-center justify-center rounded-sm">
              <span className="text-green-600 font-semibold">Yes</span>
            </p>
          )}
          {!value && (
            <p className="max-h-6 px-4 bg-red-100 flex items-center justify-center rounded-sm">
              <span className="text-red-600 font-semibold">No</span>
            </p>
          )}
        </div>
      ),
    },
    {
      field: "microChlWon",
      headerName: "Micro Challenges",
      headerAlign: "left",
      align: "left",
      width: 220,
      renderCell: ({ value }) => {
        const items = Array.isArray(value) ? value : [];
        if (items.length === 0) return <span>0</span>;
        return (
          <span>
            {items
              .map(
                (item: { challenge_code?: string; challenge_position?: number }) =>
                  `${item.challenge_code ?? "?"}#${item.challenge_position ?? "?"}`,
              )
              .join(", ")}
          </span>
        );
      },
    },
    {
      field: "dnfReason",
      headerName: "Do not finish Reason",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 180,
      renderCell: ({ value }) => (
        <p className="text-red-600">
          {value === 0 && "NONE"}
          {value === 1 && "DISCONNECTED"}
          {value === 2 && "QUIT"}
        </p>
      ),
    },
    {
      field: "topSpeed",
      headerName: "Top speed",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 120,
    },
    {
      field: "longestDriftTime",
      headerName: "Longest drift",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 130,
    },
    {
      field: "highestSingleDriftScore",
      headerName: "Highest single drift",
      type: "number",
      headerAlign: "left",
      align: "left",
      width: 160,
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
  ];

  const searchRoom = async (text?: string) => {
    setLoading(true);
    try {
      const getAllRes = await searchRooms({
        limit: paginationModel.pageSize,
        page: paginationModel.page,
        text: text && text.length > 1 ? text : undefined,
        ...filters,
      });
      setTotalRooms(getAllRes.data.total);
      setRooms(getAllRes.data.data);
    } catch (error: any) {
      setRooms([]);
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
      await searchRoom(text);
    }, 500);
  };

  const handleRefresh = async () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    await searchRoom(searchText);
  };

  const fetchGameModes = async () => {
    try {
      const modeRes = await fetchAllMode(10, 0);
      if (modeRes?.data?.data) {
        const modeArr = modeRes.data.data.map((md: Record<string, string>) => ({
          id: md.id,
          name: md.name,
        }));
        setGameModes(modeArr);
      }
    } catch (error: any) {
      if (error?.status !== 401 && error?.response?.status !== 401) {
        toast.error(
          error.response ? error.response.data.message : error.message,
        );
      }
    }
  };

  useEffect(() => {
    fetchGameModes();
  }, []);

  useEffect(() => {
    handleSearch(searchText);
  }, [paginationModel, searchText, filters]);

  useEffect(() => {
    setPaginationModel({
      page: 0,
      pageSize: 20,
    });
  }, [searchText, filters]);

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
          <p className="text-xl font-bold">Custom Rooms</p>
          <p>Manage your custom rooms and player results</p>
        </div>

        <div className="flex items-center gap-3">
          {/* Start Date picker */}
          <div className="max-w-45">
            <LocalizationProvider dateAdapter={AdapterDayjs}>
              <DatePicker
                value={filters.startDate ? dayjs(filters.startDate) : null}
                format="DD/MM/YYYY"
                label="Start date"
                onChange={(newValue) => {
                  if (
                    filters.endDate &&
                    newValue &&
                    dayjs(newValue).toDate().getTime() >
                      new Date(filters.endDate).getTime()
                  ) {
                    toast.error("Start date must be smaller then end date!");
                    return;
                  }

                  setFilters((prev) => ({
                    ...prev,
                    startDate: FormateDate(
                      dayjs(newValue).toDate(),
                      "YYYY/MM/DD",
                    ),
                  }));
                }}
              />
            </LocalizationProvider>
          </div>

          {/* End Date picker */}
          <div className="max-w-45">
            <LocalizationProvider dateAdapter={AdapterDayjs}>
              <DatePicker
                value={filters.endDate ? dayjs(filters.endDate) : null}
                format="DD/MM/YYYY"
                label="End date"
                onChange={(newValue) => {
                  if (
                    filters.startDate &&
                    newValue &&
                    dayjs(newValue).toDate().getTime() <
                      new Date(filters.startDate).getTime()
                  ) {
                    toast.error("End date must be bigger then start date!");
                    return;
                  }

                  setFilters((prev) => ({
                    ...prev,
                    endDate: FormateDate(
                      dayjs(newValue).toDate(),
                      "YYYY/MM/DD",
                    ),
                  }));
                }}
              />
            </LocalizationProvider>
          </div>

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

      {/* Room Table */}
      <div className={`flex-1 flex flex-col px-6 pb-6`}>
        <div className="">
          {/* Search room.. */}
          <div className="relative w-full min-w-[280px] max-w-[480px]">
            <input
              type="text"
              value={searchText ?? ""}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                setSearchText(event.target.value)
              }
              className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
              placeholder="Search for room id/match id/user id..."
            />

            <button
              type="button"
              className="h-10 px-2.5 rounded-sm absolute left-0 top-0 cursor-pointer hover:scale-105 flex items-center"
            >
              <IoSearch className="text-lg" />
            </button>
          </div>

          <div className="flex justify-between items-center gap-x-5 my-5">
            <div className="flex gap-x-5">
              {/* Game mode select */}
              <div className="min-w-45">
                <FormControl fullWidth>
                  <InputLabel id="game-mode-select-label">Game Mode</InputLabel>
                  <Select
                    size="small"
                    labelId="game-mode-select-label"
                    id="game-mode-select"
                    label="Game Mode"
                    value={filters.gameMode ?? "all"}
                    onChange={(newValue) => {
                      setFilters((prev) => ({
                        ...prev,
                        gameMode: newValue.target.value,
                      }));
                    }}
                  >
                    <MenuItem value={"all"}>All</MenuItem>
                    {gameModes.map((mode) => (
                      <MenuItem value={mode.id}>{mode.name}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </div>

              {/* Room status select */}
              <div className="min-w-36">
                <FormControl fullWidth>
                  <InputLabel id="room-status-select-label">
                    Room Status
                  </InputLabel>
                  <Select
                    size="small"
                    labelId="room-status-select-label"
                    id="room-status-select"
                    label="Room status"
                    value={filters.status ?? "all"}
                    onChange={(newValue) => {
                      setFilters((prev) => ({
                        ...prev,
                        status: newValue.target.value,
                      }));
                    }}
                  >
                    <MenuItem value={"all"}>All</MenuItem>
                    <MenuItem value={0}>Open</MenuItem>
                    <MenuItem value={1}>Closed</MenuItem>
                    <MenuItem value={2}>Aborted</MenuItem>
                  </Select>
                </FormControl>
              </div>

              {/* Room type select */}
              <div className="min-w-45">
                <FormControl fullWidth>
                  <InputLabel id="room-type-select-label">Room Type</InputLabel>
                  <Select
                    size="small"
                    labelId="room-type-select-label"
                    id="room-type-select"
                    label="Room type"
                    value={filters.roomType ?? "all"}
                    onChange={(newValue) => {
                      setFilters((prev) => ({
                        ...prev,
                        roomType: newValue.target.value,
                      }));
                    }}
                  >
                    <MenuItem value={"all"}>All</MenuItem>
                    <MenuItem value={0}>Online Room</MenuItem>
                    <MenuItem value={1}>Created Room</MenuItem>
                    <MenuItem value={2}>Joined Room</MenuItem>
                    <MenuItem value={3}>Training</MenuItem>
                  </Select>
                </FormControl>
              </div>

              {/* Fininshed select */}
              <div className="min-w-30">
                <FormControl fullWidth>
                  <InputLabel id="finished-select-label">Settled</InputLabel>
                  <Select
                    size="small"
                    labelId="finished-select-label"
                    id="finished-select"
                    label="Settled"
                    value={filters.finished ?? "all"}
                    onChange={(newValue) => {
                      setFilters((prev) => ({
                        ...prev,
                        finished: newValue.target.value,
                      }));
                    }}
                  >
                    <MenuItem value={"all"}>All</MenuItem>
                    <MenuItem value={"true"}>Yes</MenuItem>
                    <MenuItem value={"false"}>No</MenuItem>
                  </Select>
                </FormControl>
              </div>

              {/* Is Private Room */}
              <div className="min-w-30">
                <FormControl fullWidth>
                  <InputLabel id="is-private-room-select-label">
                    Is Private Room
                  </InputLabel>
                  <Select
                    size="small"
                    labelId="is-private-room-select-label"
                    id="is-private-room-select"
                    label="is-private-room"
                    value={filters.isPrivateRoom ?? "all"}
                    onChange={(newValue) => {
                      setFilters((prev) => ({
                        ...prev,
                        isPrivateRoom: newValue.target.value,
                      }));
                    }}
                  >
                    <MenuItem value={"all"}>All</MenuItem>
                    <MenuItem value={"true"}>Yes</MenuItem>
                    <MenuItem value={"false"}>No</MenuItem>
                  </Select>
                </FormControl>
              </div>
            </div>

            <button
              type="button"
              className="bg-primary text-center cursor-pointer px-2 py-1 rounded-sm text-white text-lg"
              onClick={() => {
                setFilters({});
                setSearchText(undefined);
              }}
            >
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Room Data grid */}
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
                rows={rooms}
                rowCount={totalRooms}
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
    </div>
  );
};

export default CustomRoom;
