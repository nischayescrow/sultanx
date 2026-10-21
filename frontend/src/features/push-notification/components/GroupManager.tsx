import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../../../store/store";
import { canPush } from "../push-access";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { FiPlus } from "react-icons/fi";
import { IoSearch } from "react-icons/io5";
import { PaginationOption } from "../../../components/common/Constants";
import ActionButtons from "../../../components/ui/ActionButtons";
import MyDialog from "../../../components/ui/MyDialog";
import { searchUsers } from "../../user/services/user.service";
import type { UserDoc } from "../../user/user.type";
import {
  addGroupMembers,
  createGroup,
  deleteGroup,
  listGroupMembers,
  removeGroupMember,
  searchGroups,
  updateGroup,
} from "../services/push-notification.service";
import {
  apiError,
  playerLabel,
  type NotificationGroup,
} from "../push-notification.type";

type SelectedPlayer = {
  id: string;
  playerId: string;
  label: string;
  hasToken: boolean;
};

type RowAction = {
  status: boolean;
  actionType: "view" | "edit" | "delete" | null;
  id: string | null;
};

const emptyAction = (): RowAction => ({
  status: false,
  actionType: null,
  id: null,
});

const GroupManager = () => {
  // Custom groups are not in the GDD; only ADMIN creates or edits them.
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canEdit = canPush(role, "groupWrite");
  const [groups, setGroups] = useState<NotificationGroup[]>([]);
  const [total, setTotal] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 10,
  });
  const [searchText, setSearchText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [action, setAction] = useState<RowAction>(emptyAction());
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [players, setPlayers] = useState<SelectedPlayer[]>([]);
  const [originalIds, setOriginalIds] = useState<string[]>([]);
  const [playerQuery, setPlayerQuery] = useState("");
  const [playerHits, setPlayerHits] = useState<UserDoc[]>([]);
  const [loadingPlayers, setLoadingPlayers] = useState(false);

  const load = async (text = searchText) => {
    setLoading(true);
    try {
      const res = await searchGroups(
        text,
        paginationModel.pageSize,
        paginationModel.page,
      );
      setGroups(res.data.data ?? []);
      setTotal(res.data.total ?? 0);
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize]);

  const resetForm = () => {
    setName("");
    setNote("");
    setPlayers([]);
    setOriginalIds([]);
    setPlayerQuery("");
    setPlayerHits([]);
  };

  const closeAdd = () => {
    setAddOpen(false);
    resetForm();
  };

  const closeAction = () => {
    setAction(emptyAction());
    resetForm();
  };

  const openAdd = () => {
    resetForm();
    setAddOpen(true);
  };

  const loadAllMembers = async (groupId: string) => {
    const pageSize = 100;
    const collected: SelectedPlayer[] = [];
    let page = 0;
    let fetched = 0;
    let memberTotal = 0;

    do {
      const res = await listGroupMembers(groupId, pageSize, page);
      const rows = res.data.data ?? [];
      memberTotal = res.data.total ?? rows.length;
      collected.push(
        ...rows.map((member: {
          userId: string;
          playerId: string;
          firstName: string | null;
          lastName: string | null;
          hasToken: boolean;
        }) => ({
          id: member.userId,
          playerId: member.playerId,
          label: playerLabel(member),
          hasToken: member.hasToken,
        })),
      );
      fetched += rows.length;
      page += 1;
      if (!rows.length) break;
    } while (fetched < memberTotal);

    return collected;
  };

  useEffect(() => {
    if (!action.status || action.actionType !== "edit" || !action.id) return;
    const group = groups.find((item) => item.id === action.id);
    if (!group) return;

    setName(group.name);
    setNote(group.note ?? "");
    setLoadingPlayers(true);
    void loadAllMembers(group.id)
      .then((members) => {
        setPlayers(members);
        setOriginalIds(members.map((member) => member.id));
      })
      .catch((error) => toast.error(apiError(error)))
      .finally(() => setLoadingPlayers(false));
  }, [action.status, action.actionType, action.id]);

  const columns: GridColDef[] = [
    { field: "name", headerName: "Name", flex: 1, minWidth: 160 },
    { field: "note", headerName: "Note", flex: 1, minWidth: 160 },
    { field: "memberCount", headerName: "Players", width: 110 },
    { field: "deliverable", headerName: "With device", width: 120 },
    {
      field: "actions",
      headerName: "Actions",
      width: 70,
      headerAlign: "center",
      align: "center",
      sortable: false,
      filterable: false,
      renderCell: (params) => (
        canEdit ? <ActionButtons rowId={params.row.id} method={setAction} /> : null
      ),
    },
  ];

  const addPlayer = (user: UserDoc) => {
    setPlayers((current) => {
      if (current.some((item) => item.id === user.id)) return current;
      return [
        ...current,
        {
          id: user.id,
          playerId: user.playerId,
          label: playerLabel(user),
          hasToken: false,
        },
      ];
    });
    setPlayerQuery("");
    setPlayerHits([]);
  };

  const removePlayer = (id: string) => {
    setPlayers((current) => current.filter((item) => item.id !== id));
  };

  const onSearchPlayers = (value: string) => {
    setPlayerQuery(value);
    if (value.trim().length < 1) {
      setPlayerHits([]);
      return;
    }
    searchUsers(value.trim(), 8, 0)
      .then((res) => setPlayerHits(res.data.data ?? []))
      .catch(() => setPlayerHits([]));
  };

  const onCreate = async () => {
    if (!name.trim()) {
      toast.error("Group name is required");
      return;
    }
    setSaving(true);
    try {
      const res = await createGroup({ name: name.trim(), note: note.trim() });
      const groupId = res.data.data?.id as string;
      if (players.length && groupId) {
        await addGroupMembers(
          groupId,
          players.map((player) => player.id),
        );
      }
      toast.success(res.data.message);
      closeAdd();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const onUpdate = async () => {
    if (!action.id) return;
    if (!name.trim()) {
      toast.error("Group name is required");
      return;
    }
    setSaving(true);
    try {
      const res = await updateGroup(action.id, {
        name: name.trim(),
        note: note.trim(),
      });
      const nextIds = new Set(players.map((player) => player.id));
      const previousIds = new Set(originalIds);
      const toAdd = [...nextIds].filter((id) => !previousIds.has(id));
      const toRemove = [...previousIds].filter((id) => !nextIds.has(id));

      if (toAdd.length) await addGroupMembers(action.id, toAdd);
      await Promise.all(toRemove.map((id) => removeGroupMember(action.id!, id)));

      toast.success(res.data.message);
      closeAction();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (!action.id) return;
    setSaving(true);
    try {
      const res = await deleteGroup(action.id);
      toast.success(res.data.message);
      closeAction();
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    } finally {
      setSaving(false);
    }
  };

  const playerFields = (
    <div className="flex flex-col gap-2">
      <TextField
        size="small"
        fullWidth
        label="Add player"
        value={playerQuery}
        onChange={(event) => onSearchPlayers(event.target.value)}
        disabled={saving}
      />
      {playerHits.length > 0 && (
        <div className="border border-slate-200 rounded-md max-h-40 overflow-y-auto">
          {playerHits.map((user) => (
            <button
              key={user.id}
              type="button"
              className="w-full text-left px-3 py-2 hover:bg-slate-50 text-sm"
              onClick={() => addPlayer(user)}
            >
              {playerLabel(user)} · {user.playerId}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
        {players.map((player) => (
          <div
            key={player.id}
            className="flex items-center justify-between gap-2 px-2 py-1 border border-slate-200 rounded-md text-sm"
          >
            <span>
              {player.label} · {player.playerId}
            </span>
            <button
              type="button"
              className="text-red-600 font-semibold cursor-pointer"
              onClick={() => removePlayer(player.id)}
              disabled={saving}
            >
              Remove
            </button>
          </div>
        ))}
        {!loadingPlayers && players.length === 0 && (
          <p className="text-sm text-slate-500">No players in this group.</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full min-w-[280px] max-w-[480px]">
          <input
            type="text"
            value={searchText}
            placeholder="Search groups"
            className="border border-slate-200 rounded-sm h-10 px-10 w-full placeholder:font-semibold placeholder:text-sm"
            onChange={(event) => {
              const value = event.target.value;
              setSearchText(value);
              setPaginationModel((current) => ({ ...current, page: 0 }));
              void load(value);
            }}
          />
          <span className="h-10 px-2.5 absolute left-0 top-0 flex items-center">
            <IoSearch className="text-lg" />
          </span>
        </div>
        {canEdit ? (
          <button
            type="button"
            className="bg-primary text-center cursor-pointer h-10 px-3 rounded-sm text-white flex items-center gap-1 shrink-0"
            onClick={openAdd}
          >
            <FiPlus />
            <span>Add Group</span>
          </button>
        ) : (
          <p className="text-sm text-slate-600">
            Groups are managed by an admin. Use GDD segments for targeting.
          </p>
        )}
      </div>

      <Paper sx={{ width: "100%" }}>
        <DataGrid
          rows={groups}
          columns={columns}
          loading={loading}
          rowCount={total}
          paginationMode="server"
          paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel}
          pageSizeOptions={PaginationOption}
          disableRowSelectionOnClick
        />
      </Paper>

      <MyDialog open={addOpen} onClose={closeAdd} headerText="Add Group">
        <div className="w-[min(36rem,92vw)] p-7 flex flex-col gap-3">
          <TextField
            size="small"
            fullWidth
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={saving}
          />
          <TextField
            size="small"
            fullWidth
            label="Note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={saving}
          />
          {playerFields}
          <div className="flex gap-4 mt-2">
            <Button fullWidth variant="outlined" onClick={closeAdd} disabled={saving}>
              Cancel
            </Button>
            <Button fullWidth variant="contained" onClick={() => void onCreate()} disabled={saving}>
              {saving ? <CircularProgress size={18} color="inherit" /> : "Create"}
            </Button>
          </div>
        </div>
      </MyDialog>

      <MyDialog
        open={action.status && action.actionType === "edit"}
        onClose={closeAction}
        headerText="Edit Group"
      >
        <div className="w-[min(36rem,92vw)] p-7 flex flex-col gap-3">
          <TextField
            size="small"
            fullWidth
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={saving}
          />
          <TextField
            size="small"
            fullWidth
            label="Note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            disabled={saving}
          />
          {loadingPlayers ? (
            <div className="flex justify-center py-4">
              <CircularProgress size={24} />
            </div>
          ) : (
            playerFields
          )}
          <div className="flex gap-4 mt-2">
            <Button fullWidth variant="outlined" onClick={closeAction} disabled={saving}>
              Cancel
            </Button>
            <Button fullWidth variant="contained" onClick={() => void onUpdate()} disabled={saving}>
              {saving ? <CircularProgress size={18} color="inherit" /> : "Save"}
            </Button>
          </div>
        </div>
      </MyDialog>

      <MyDialog
        open={action.status && action.actionType === "delete"}
        onClose={closeAction}
        headerText="Delete Group"
      >
        <div className="w-lg p-7">
          <p className="mb-4 text-lg font-semibold">Are you sure?</p>
          <p className="mb-7 text-sm font-semibold text-red-700">
            This deletes the group and removes its player list. Sent notifications stay in history.
          </p>
          <div className="flex gap-7">
            <Button
              fullWidth
              variant="contained"
              color="error"
              onClick={closeAction}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              fullWidth
              variant="contained"
              onClick={() => void onDelete()}
              disabled={saving}
            >
              {saving ? <CircularProgress size={18} color="inherit" /> : "Delete"}
            </Button>
          </div>
        </div>
      </MyDialog>
    </div>
  );
};

export default GroupManager;
