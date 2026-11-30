import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../store/store";
import { canAccess, StaffRole } from "../lib/access/permissions";
import { editUser, searchUsers } from "../features/user/services/user.service";
import {
  CAPTAIN_REASONS,
  REASON_LABELS,
  type CaptainReportReason,
} from "../features/report/report.type";
import MyDialog from "../components/ui/MyDialog";
import ReasonDialog from "../components/ui/ReasonDialog";
import type { UserDoc } from "../features/user/user.type";
import {
  apiError,
  formatPushDate,
} from "../features/push-notification/push-notification.type";
import {
  fetchPlayerLookup,
  fetchSuspensions,
  type PlayerLookup as Lookup,
  type Section,
} from "../features/support/services/support.service";
import {
  lengthOf,
  SUSPENSION_LABELS,
  SUSPENSION_REASON_LABELS,
  type SuspensionView,
} from "../features/support/support.type";
import InboxNoticeDialog from "../features/support/components/InboxNoticeDialog";
import TestAccountCard from "../features/test-accounts/TestAccountCard";

/** ADM-17b Block / Unblock copy (Customer Support #17; reply #16). */
const BLOCK_COPY = {
  blockTitle: "Block player",
  blockHelp:
    "Block is a suspension with no end date (Permanent). The Captain is signed out and sees the suspension screen, and can appeal once (Ban Appeals). Logged in the audit log.",
  unblockTitle: "Unblock player",
  unblockHelp:
    "Unblock needs a reason. It is kept in the audit log. A Captain who is still under an active suspension stays blocked until it ends or is reversed on appeal.",
};

const BlockDialog = ({ open, busy, onClose, onConfirm }: {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: CaptainReportReason, note: string) => void;
}) => {
  const [reason, setReason] = useState<CaptainReportReason | "">("");
  const [note, setNote] = useState("");
  return (
    <MyDialog open={open} onClose={() => !busy && onClose()} headerText={BLOCK_COPY.blockTitle}>
      {open && (
        <div className="w-[min(560px,92vw)] p-6 flex flex-col gap-4">
          <p className="text-sm text-slate-600">{BLOCK_COPY.blockHelp}</p>
          <div className="flex flex-col gap-1">
            <span className="text-sm text-slate-500">Reason category (required)</span>
            <div className="flex flex-wrap gap-2">
              {CAPTAIN_REASONS.map((r) => (
                <Chip key={r} label={REASON_LABELS[r]} color={reason === r ? "primary" : "default"}
                  variant={reason === r ? "filled" : "outlined"} onClick={() => setReason(r)} />
              ))}
            </div>
          </div>
          <TextField label="Note (optional)" multiline minRows={2} value={note}
            onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          <div className="flex justify-end gap-2">
            <Button disabled={busy} onClick={onClose}>Cancel</Button>
            <Button variant="contained" color="error" disabled={busy || !reason}
              onClick={() => reason && onConfirm(reason, note.trim())}>
              Block
            </Button>
          </div>
        </div>
      )}
    </MyDialog>
  );
};

const AUTH_TYPES = ["Google", "Facebook", "Apple", "Guest", "Email"];

const Card = <T,>({
  title,
  section,
  children,
}: {
  title: string;
  section: Section<T>;
  children: (data: T) => ReactNode;
}) => (
  <Paper className="p-4 flex flex-col gap-2">
    <p className="font-semibold">{title}</p>
    {section.error ? (
      <Alert severity="warning">{section.error}</Alert>
    ) : section.data === null ||
      (Array.isArray(section.data) && section.data.length === 0) ? (
      <p className="text-sm text-slate-500">Nothing yet.</p>
    ) : (
      children(section.data)
    )}
  </Paper>
);

const Json = ({ value }: { value: unknown }) => (
  <pre className="text-xs bg-slate-50 border border-slate-200 rounded-md p-2 overflow-auto max-h-64">
    {JSON.stringify(value, null, 2)}
  </pre>
);

/**
 * Read-only support view of one player (Customer Support, Player Profile).
 * `?player=<Player ID>` (from a support ticket) searches and opens that player.
 */
const PlayerLookup = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canWrite = canAccess(role, "players", "write");
  // ADM-17b Moderation (M13): the game serves suspensions to Support and Admin only.
  const canModerate = role === StaffRole.ADMIN || role === StaffRole.SUPPORT;
  // ADM-17b Test account (M26d): Admin sets the flag; Admin and QA give.
  const canGiveTest = canAccess(role, "testAccounts", "read");
  const [params] = useSearchParams();
  const playerParam = params.get("player") ?? "";
  const [text, setText] = useState(playerParam);
  const [results, setResults] = useState<UserDoc[]>([]);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [loading, setLoading] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [blockDialog, setBlockDialog] = useState<"block" | "unblock" | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);
  const currentAdminId = useSelector((state: RootState) => state.user.data?.id);
  const [suspensions, setSuspensions] = useState<Section<SuspensionView[]>>({ data: null, error: null });
  // The player last opened, so a slow answer for an earlier one is dropped.
  const openedRef = useRef("");

  const open = useCallback(async (userId: string) => {
    openedRef.current = userId;
    setLoading(true);
    try {
      const res = await fetchPlayerLookup(userId);
      if (openedRef.current !== userId) return;
      setLookup(res.data.data);
      setSuspensions({ data: null, error: null });
      if (!canModerate) return;
      fetchSuspensions(res.data.data.profile.playerId)
        .then((s) => openedRef.current === userId && setSuspensions({ data: s.data.data.suspensions, error: null }))
        .catch((error) => openedRef.current === userId && setSuspensions({ data: null, error: apiError(error) }));
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  }, [canModerate]);

  const runSearch = useCallback(async (value: string): Promise<UserDoc[]> => {
    if (!value.trim()) return [];
    setLoading(true);
    try {
      const res = await searchUsers(encodeURIComponent(value.trim()), 10, 0);
      const rows = res.data.data ?? [];
      setResults(rows);
      return rows;
    } catch (error) {
      toast.error(apiError(error));
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const search = () => {
    openedRef.current = "";
    setLookup(null);
    void runSearch(text);
  };

  useEffect(() => {
    if (!playerParam) return;
    void runSearch(playerParam).then((rows) => {
      const match = rows.filter((u) => u.playerId === playerParam);
      if (match.length === 1) void open(match[0].id);
    });
  }, [playerParam, runSearch, open]);

  const p = lookup?.profile;

  /** Same admin call the old Users page made: PATCH /admin/user/update/:id with accStatus (+ ban_reason, ban_note). */
  const setBlocked = async (blocked: boolean, reason: CaptainReportReason | undefined, note: string, auditReason?: string) => {
    if (!p) return;
    setBlockBusy(true);
    try {
      const res = await editUser(
        p.id,
        blocked
          ? { accStatus: 0, ban_reason: reason, ...(note ? { ban_note: note } : {}) }
          : { accStatus: 1 },
        blocked ? [reason ? REASON_LABELS[reason] : "", note].filter(Boolean).join(": ") : auditReason,
      );
      // An unblock of a still-suspended Captain keeps the account blocked: the message says so.
      const stillBlocked = !blocked && res.data.data?.accStatus === 0;
      if (stillBlocked) toast(res.data.message, { icon: "⚠️", duration: 10000 });
      else toast.success(res.data.message);
      setBlockDialog(null);
      void open(p.id);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBlockBusy(false);
    }
  };
  // Staff accounts (role set) are deactivated on the Staff page; you cannot block yourself.
  const canBlock = canWrite && !!p && p.role == null && p.id !== currentAdminId;

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-xl font-bold">Player lookup</p>
        <p>Everything support needs about one player, read-only.</p>
      </div>

      <div className="flex gap-2">
        <TextField size="small" label="Name, player ID or user id" value={text}
          onChange={(e) => setText(e.target.value)} sx={{ minWidth: 320 }}
          onKeyDown={(e) => { if (e.key === "Enter") search(); }} />
        <Button variant="contained" disabled={loading} onClick={search}>Search</Button>
      </div>

      {results.length > 0 && !lookup && (
        <Paper className="p-2">
          {results.map((user) => (
            <button key={user.id} type="button"
              className="w-full text-left p-2 hover:bg-slate-50 rounded flex justify-between"
              onClick={() => void open(user.id)}>
              <span className="font-semibold">
                {[user.firstName, user.lastName].filter(Boolean).join(" ") || "(no name)"}
              </span>
              <span className="text-slate-500 text-sm">{user.playerId}</span>
            </button>
          ))}
        </Paper>
      )}

      {lookup && p && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <p className="text-lg font-bold">
                {[p.firstName, p.lastName].filter(Boolean).join(" ") || "(no name)"}
              </p>
              <p className="text-sm text-slate-600">
                Player ID {p.playerId} · user id {p.id}
              </p>
            </div>
            <div className="flex gap-2 items-center">
              <Chip color={p.accStatus === 1 ? "success" : "error"}
                label={p.accStatus === 1 ? "Active" : "Blocked"} />
              {canWrite && (
                <Button variant="outlined" onClick={() => setNoticeOpen(true)}>Send Inbox notice</Button>
              )}
              {canBlock && (p.accStatus === 1 ? (
                <Button variant="outlined" color="error" onClick={() => setBlockDialog("block")}>Block</Button>
              ) : (
                <Button variant="outlined" onClick={() => setBlockDialog("unblock")}>Unblock</Button>
              ))}
              <Button onClick={() => setLookup(null)}>Back to results</Button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Linked sign-ins" section={lookup.signIns}>
              {(rows) => (
                <ul className="text-sm">
                  {rows.map((row) => (
                    <li key={`${row.authType}-${row.authId}`}>
                      {AUTH_TYPES[row.authType] ?? row.authType} · {row.authId} · linked{" "}
                      {formatPushDate(row.linkedAt)}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Wallet" section={lookup.balances}>{(data) => <Json value={data} />}</Card>
            <Card title="Crew" section={lookup.crew}>{(data) => <Json value={data} />}</Card>
            <Card title="Rank by season" section={lookup.ranks}>{(data) => <Json value={data} />}</Card>
            <Card title="Mission progress" section={lookup.missions}>{(data) => <Json value={data} />}</Card>
            <Card title="Deletion requests" section={lookup.deletionRequests}>
              {(data) => <Json value={data} />}
            </Card>
            {canModerate && (
            <Card title="Suspensions" section={suspensions}>
              {(rows) => (
                <ul className="text-sm">
                  {rows.map((s) => (
                    <li key={s.suspension_id}>
                      {s.case_no} · {SUSPENSION_REASON_LABELS[s.reason]} · {lengthOf(s)} · {SUSPENSION_LABELS[s.status]} · since{" "}
                      {formatPushDate(s.starts_at)}
                      {s.appeal ? ` · appeal ${s.appeal.status}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            )}
          </div>

          {canGiveTest && (
            <TestAccountCard key={p.id} userId={p.id} isAdmin={role === StaffRole.ADMIN} />
          )}

          <Card title="Inbox (latest 100)" section={lookup.inbox}>
            {(rows) => (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th>When</th><th>Type</th><th>Text</th><th>Read</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100 align-top">
                      <td className="py-1">{formatPushDate(row.createdAt)}</td>
                      <td className="py-1">{row.type}</td>
                      <td className="py-1">{row.text?.en ?? "—"}</td>
                      <td className="py-1">{row.readAt ? formatPushDate(row.readAt) : "Unread"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Last 50 matches" section={lookup.recentMatches}>
            {(rows) => (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th>When</th><th>Position</th><th>Drift score</th><th>XP</th><th>RankXP</th><th>Settled</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={String(row._id)} className="border-t border-slate-100">
                      <td className="py-1">{formatPushDate(row.createdAt as string)}</td>
                      <td className="py-1">{String(row.position ?? "—")}</td>
                      <td className="py-1">{String(row.driftScore ?? "—")}</td>
                      <td className="py-1">{String(row.xp ?? "—")}</td>
                      <td className="py-1">{String(row.rankXP ?? "—")}</td>
                      <td className="py-1">{row.settled ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Inventory" section={lookup.inventory}>{(data) => <Json value={data} />}</Card>
        </div>
      )}

      <BlockDialog open={blockDialog === "block"} busy={blockBusy} onClose={() => setBlockDialog(null)}
        onConfirm={(reason, note) => void setBlocked(true, reason, note)} />
      <ReasonDialog open={blockDialog === "unblock"} title={BLOCK_COPY.unblockTitle} confirmLabel="Unblock"
        busy={blockBusy} reasonRequired onClose={() => setBlockDialog(null)}
        onConfirm={(reason) => void setBlocked(false, undefined, "", reason)}>
        <p className="text-sm text-slate-600">{BLOCK_COPY.unblockHelp}</p>
      </ReasonDialog>
      <InboxNoticeDialog open={noticeOpen} userIds={p ? [p.id] : []}
        onClose={() => setNoticeOpen(false)} onSent={() => p && void open(p.id)} />
    </div>
  );
};

export default PlayerLookup;
