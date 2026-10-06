import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import { DataGrid, type GridColDef } from "@mui/x-data-grid";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import { PaginationOption } from "../../../components/common/Constants";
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
  type GroupMember,
  type NotificationGroup,
} from "../push-notification.type";

const GroupManager = () => {
  const [groups, setGroups] = useState<NotificationGroup[]>([]);
  const [total, setTotal] = useState(0);
  const [paginationModel, setPaginationModel] = useState({
    page: 0,
    pageSize: 10,
  });
  const [searchText, setSearchText] = useState("");
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<NotificationGroup | null>(null);
  const [membersOpen, setMembersOpen] = useState<NotificationGroup | null>(
    null,
  );
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [memberTotal, setMemberTotal] = useState(0);
  const [memberPage, setMemberPage] = useState({ page: 0, pageSize: 10 });
  const [playerQuery, setPlayerQuery] = useState("");
  const [playerHits, setPlayerHits] = useState<UserDoc[]>([]);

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

  const loadMembers = async (group: NotificationGroup) => {
    const res = await listGroupMembers(
      group.id,
      memberPage.pageSize,
      memberPage.page,
    );
    setMembers(res.data.data ?? []);
    setMemberTotal(res.data.total ?? 0);
  };

  useEffect(() => {
    void load();
  }, [paginationModel.page, paginationModel.pageSize]);

  useEffect(() => {
    if (!membersOpen) return;
    void loadMembers(membersOpen).catch((error) => toast.error(apiError(error)));
  }, [membersOpen, memberPage.page, memberPage.pageSize]);

  const columns: GridColDef[] = [
    { field: "name", headerName: "Name", flex: 1, minWidth: 160 },
    { field: "note", headerName: "Note", flex: 1, minWidth: 160 },
    { field: "memberCount", headerName: "Players", width: 110 },
    { field: "deliverable", headerName: "With token", width: 120 },
    {
      field: "actions",
      headerName: "Actions",
      width: 280,
      sortable: false,
      renderCell: (params) => (
        <div className="flex gap-1 items-center h-full">
          <Button
            size="small"
            onClick={() => {
              setEditing(params.row);
              setName(params.row.name);
              setNote(params.row.note ?? "");
            }}
          >
            Rename
          </Button>
          <Button
            size="small"
            onClick={() => {
              setMemberPage({ page: 0, pageSize: 10 });
              setMembersOpen(params.row);
            }}
          >
            Players
          </Button>
          <Button
            size="small"
            color="error"
            onClick={() => void onDelete(params.row.id)}
          >
            Delete
          </Button>
        </div>
      ),
    },
  ];

  const onSave = async () => {
    if (!name.trim()) {
      toast.error("Group name is required");
      return;
    }
    try {
      const res = editing
        ? await updateGroup(editing.id, { name: name.trim(), note: note.trim() })
        : await createGroup({ name: name.trim(), note: note.trim() });
      toast.success(res.data.message);
      setName("");
      setNote("");
      setEditing(null);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onDelete = async (id: string) => {
    try {
      const res = await deleteGroup(id);
      toast.success(res.data.message);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onAddPlayer = async (user: UserDoc) => {
    if (!membersOpen) return;
    try {
      const res = await addGroupMembers(membersOpen.id, [user.id]);
      toast.success(res.data.message);
      setPlayerQuery("");
      setPlayerHits([]);
      await loadMembers(membersOpen);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  const onRemove = async (userId: string) => {
    if (!membersOpen) return;
    try {
      const res = await removeGroupMember(membersOpen.id, userId);
      toast.success(res.data.message);
      await loadMembers(membersOpen);
      await load();
    } catch (error: any) {
      if (error?.response?.status !== 401) toast.error(apiError(error));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <TextField
          label={editing ? "Rename group" : "New group name"}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="Note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <div className="flex items-center gap-2">
          <Button variant="contained" onClick={() => void onSave()}>
            {editing ? "Save" : "Create group"}
          </Button>
          {editing && (
            <Button
              onClick={() => {
                setEditing(null);
                setName("");
                setNote("");
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </div>

      <div className="relative max-w-md">
        <input
          type="text"
          value={searchText}
          placeholder="Search groups"
          className="w-full border border-slate-300 rounded-md px-3 py-2"
          onChange={(event) => {
            const value = event.target.value;
            setSearchText(value);
            setPaginationModel((current) => ({ ...current, page: 0 }));
            void load(value);
          }}
        />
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

      <MyDialog
        open={!!membersOpen}
        onClose={() => setMembersOpen(null)}
        headerText={membersOpen ? membersOpen.name : "Players"}
      >
        <div className="p-4 w-[min(720px,90vw)] flex flex-col gap-3">
          <TextField
            label="Add player"
            value={playerQuery}
            onChange={(event) => {
              const value = event.target.value;
              setPlayerQuery(value);
              if (value.trim().length < 1) {
                setPlayerHits([]);
                return;
              }
              searchUsers(value.trim(), 8, 0)
                .then((res) => setPlayerHits(res.data.data ?? []))
                .catch(() => setPlayerHits([]));
            }}
          />
          {playerHits.map((user) => (
            <button
              key={user.id}
              type="button"
              className="text-left px-3 py-2 border border-slate-200 rounded-md"
              onClick={() => void onAddPlayer(user)}
            >
              {playerLabel(user)} · {user.playerId}
            </button>
          ))}
          <Paper>
            <DataGrid
              rows={members.map((member) => ({ ...member, id: member.userId }))}
              columns={[
                { field: "playerId", headerName: "Player id", width: 140 },
                {
                  field: "name",
                  headerName: "Name",
                  flex: 1,
                  valueGetter: (_value, row: GroupMember) => playerLabel(row),
                },
                {
                  field: "hasToken",
                  headerName: "Token",
                  width: 100,
                  valueGetter: (value) => (value ? "Yes" : "No"),
                },
                {
                  field: "remove",
                  headerName: "",
                  width: 110,
                  sortable: false,
                  renderCell: (params) => (
                    <Button
                      size="small"
                      color="error"
                      onClick={() => void onRemove(params.row.userId)}
                    >
                      Remove
                    </Button>
                  ),
                },
              ]}
              rowCount={memberTotal}
              paginationMode="server"
              paginationModel={memberPage}
              onPaginationModelChange={setMemberPage}
              pageSizeOptions={PaginationOption}
              disableRowSelectionOnClick
              autoHeight
            />
          </Paper>
        </div>
      </MyDialog>
    </div>
  );
};

export default GroupManager;
