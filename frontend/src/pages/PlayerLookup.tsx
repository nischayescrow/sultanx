import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { Link, useSearchParams } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../store/store";
import { canAccess, StaffRole } from "../lib/access/permissions";
import { deletePlayerAccount, editUser, searchUsers } from "../features/user/services/user.service";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import {
  CAPTAIN_REASONS,
  REASON_LABELS,
  type CaptainReportReason,
  type ReportReason,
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
import { historyAmountsText } from "../features/anti-cheat/reclaim-display";
import {
  fetchCaptainHistory,
  fetchPlayerRecord,
  fetchPlayerSummary,
  grantPlayerRenameCard,
  newGrantKey,
  unblockPlayer,
} from "../features/support/services/player-record.service";
import {
  ledgerChange,
  RECORD_COPY,
  signInText,
  type CaptainHistoryRow,
  captainHistoryLabel,
  reclaimText,
  voidNoticeText,
  type LedgerAsset,
  type LedgerRow,
  type PlayerRecord,
  type PlayerSummaryRow,
} from "../features/support/player-record.type";
import {
  lengthOf,
  SUSPENSION_LABELS,
  SUSPENSION_REASON_LABELS,
  type SuspensionView,
} from "../features/support/support.type";
import { fetchFlags } from "../features/anti-cheat/anti-cheat.type";
import InboxNoticeDialog from "../features/support/components/InboxNoticeDialog";
import TestAccountCard from "../features/test-accounts/TestAccountCard";
import RingLoader from "../components/common/loader/RingLoader";
import CircularProgress from "@mui/material/CircularProgress";

/** ADM-17b Block copy (Customer Support #17; reply #16). Unblock copy: RECORD_COPY.unblock (NEW-11). */
const BLOCK_COPY = {
  blockTitle: "Block player",
  blockHelp:
    "Block is a suspension with no end date (Permanent). The Captain is signed out and sees the suspension screen, and can appeal once (Ban Appeals). Logged in the audit log.",
};

const C = RECORD_COPY;
const PLAYER_ID = /^\d{10}$/;
const LEDGER_ASSETS: LedgerAsset[] = ["RC", "RG", "LXP", "RXP", "BPXP"];
type TabId = "overview" | "wallet" | "inventory" | "matches" | "reports" | "history";
const TABS: TabId[] = ["overview", "wallet", "inventory", "matches", "reports", "history"];
/** Rows 20–21: `?section=history` (ADM-18 / 18c "Captain's history") opens that tab. */
const tabFromSection = (section: string | null): TabId =>
  TABS.includes(section as TabId) ? (section as TabId) : "overview";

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

// Read by position (game authType). 1 is kept for old rows; Facebook sign-in is retired (Nischay 2026-12-01).
const AUTH_TYPES = ["Google", "Facebook (retired)", "Apple", "Guest", "Email"];

const Card = <T,>({
  title,
  section,
  hint,
  children,
}: {
  title: string;
  section: Section<T>;
  hint?: string;
  children: (data: T) => ReactNode;
}) => (
  <Paper className="p-4 flex flex-col gap-2">
    <div className="flex items-center">
      <p className="font-semibold">{title}</p>
      {hint && <span className="ml-auto text-sm text-slate-500">{hint}</span>}
    </div>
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

const Kv = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="flex justify-between gap-3 text-sm py-0.5">
    <span className="text-slate-500">{k}</span>
    <b className="text-right">{children}</b>
  </div>
);

const Kpi = ({ label, value, sub }: { label: string; value: ReactNode; sub: string }) => (
  <Paper className="p-4 flex flex-col gap-1">
    <span className="text-sm text-slate-500">{label}</span>
    <b className="text-2xl">{value}</b>
    <span className="text-xs text-slate-500">{sub}</span>
  </Paper>
);

const LedgerTable = ({ rows, withAsset }: { rows: LedgerRow[]; withAsset?: boolean }) =>
  rows.length === 0 ? (
    <p className="text-sm text-slate-500">{C.ledger.empty}</p>
  ) : (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-slate-500">
          <th className="py-1">{C.ledger.time}</th>
          {withAsset && <th className="py-1">{C.ledger.asset}</th>}
          <th className="py-1">{C.ledger.source}</th>
          <th className="py-1 text-right">{C.ledger.change}</th>
          <th className="py-1 text-right">{C.ledger.balance}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-t border-slate-100">
            <td className="py-1">{formatPushDate(row.createdAt)}</td>
            {withAsset && <td className="py-1">{row.asset}</td>}
            <td className="py-1">{row.source}</td>
            <td className={`py-1 text-right whitespace-nowrap ${row.direction === "DEBIT" ? "text-red-700" : "text-green-700"}`}>
              {ledgerChange(row)}{withAsset ? "" : ` ${row.asset}`}
            </td>
            <td className="py-1 text-right">{row.balanceAfter?.toLocaleString() ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

const num = (n: number | null | undefined) => (typeof n === "number" ? n.toLocaleString() : "—");
const dateOnly = (iso: string | null | undefined) => (iso ? formatPushDate(iso) : "—");

/**
 * ADM-17a Player lookup and ADM-17b Player record (Admin canvas, Players; BF34a #10 + NEW-9 + NEW-11).
 * `?player=<Player ID>` (from a support ticket) searches and opens that player; `&section=history`
 * (ADM-18 / 18c "Captain's history", Ashish rows 20–21) opens the Captain's history tab. The record (wallet
 * ledger, Fortune, refunds, names, Rename Cards, subscriptions, reports, viewer opt-out) is served by
 * DriftGame to Support and Admin; other roles keep the admin lookup sections.
 */
const PlayerLookup = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canWrite = canAccess(role, "players", "write");
  // ADM-17b Moderation + record (M13, BF34a #10): the game serves them to Support and Admin only.
  const canModerate = role === StaffRole.ADMIN || role === StaffRole.SUPPORT;
  // NEW-11: DriftGame lets Admin and Lead unblock.
  const canUnblockRole = role === StaffRole.ADMIN || role === StaffRole.LEAD;
  // ADM-17b Test account (M26d): Admin sets the flag; Admin and QA give.
  const canGiveTest = canAccess(role, "testAccounts", "read");
  const [params] = useSearchParams();
  const playerParam = params.get("player") ?? "";
  const [text, setText] = useState(playerParam);
  const [results, setResults] = useState<UserDoc[]>([]);
  const [summaries, setSummaries] = useState<Record<string, PlayerSummaryRow>>({});
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [loading, setLoading] = useState(false);
  /** QA-016: the query the shown results are for ("No players found" needs it). */
  const [searched, setSearched] = useState("");
  /** QA-016: the game's summary columns are still loading (not "—" yet). */
  const [summaryLoading, setSummaryLoading] = useState(false);
  const sectionParam = params.get("section");
  const [tab, setTab] = useState<TabId>(tabFromSection(sectionParam));
  const [history, setHistory] = useState<Section<CaptainHistoryRow[]> & { next: string | null; busy: boolean; for: string }>(
    { data: null, error: null, next: null, busy: false, for: "" },
  );
  const [noticeOpen, setNoticeOpen] = useState(false);
  /** Temporary ADMIN "Delete account" dialog. */
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [blockDialog, setBlockDialog] = useState<"block" | "unblock" | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);
  const currentAdminId = useSelector((state: RootState) => state.user.data?.id);
  const [suspensions, setSuspensions] = useState<Section<SuspensionView[]>>({ data: null, error: null });
  const [record, setRecord] = useState<Section<PlayerRecord>>({ data: null, error: null });
  const [openFlags, setOpenFlags] = useState<number | null>(null);
  const [ledger, setLedger] = useState<{ asset: LedgerAsset | ""; rows: LedgerRow[]; next: string | null; busy: boolean }>(
    { asset: "", rows: [], next: null, busy: false },
  );
  const [grantKey, setGrantKey] = useState<string | null>(null);
  const [granting, setGranting] = useState(false);
  // The player last opened, so a slow answer for an earlier one is dropped.
  const openedRef = useRef("");

  const loadRecord = useCallback((userId: string, playerId: string) => {
    if (!PLAYER_ID.test(playerId)) {
      setRecord({ data: null, error: C.recordError });
      return;
    }
    fetchPlayerRecord(playerId)
      .then((r) => {
        if (openedRef.current !== userId) return;
        setRecord({ data: r.data.data, error: null });
        setLedger({ asset: "", rows: r.data.data.wallet.ledger.data, next: r.data.data.wallet.ledger.next_cursor, busy: false });
      })
      .catch((error) => openedRef.current === userId && setRecord({ data: null, error: apiError(error) }));
  }, []);

  const open = useCallback(async (userId: string) => {
    openedRef.current = userId;
    setLoading(true);
    try {
      const res = await fetchPlayerLookup(userId);
      if (openedRef.current !== userId) return;
      const playerId = res.data.data.profile.playerId;
      setLookup(res.data.data);
      setSuspensions({ data: null, error: null });
      setRecord({ data: null, error: null });
      setOpenFlags(null);
      setLedger({ asset: "", rows: [], next: null, busy: false });
      if (!canModerate) return;
      fetchFlags({ status: "open", player_id: playerId, page: 1, limit: 1 })
        .then((f) => openedRef.current === userId && setOpenFlags(f.data.total))
        .catch(() => openedRef.current === userId && setOpenFlags(null));
      loadRecord(userId, playerId);
      fetchSuspensions(playerId)
        .then((s) => openedRef.current === userId && setSuspensions({ data: s.data.data.suspensions, error: null }))
        .catch((error) => openedRef.current === userId && setSuspensions({ data: null, error: apiError(error) }));
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  }, [canModerate, loadRecord]);

  /** Only the newest search may set results, summaries or the loaders (two quick searches can finish out of order). */
  const searchSeq = useRef(0);
  const runSearch = useCallback(async (value: string): Promise<UserDoc[]> => {
    if (!value.trim()) return [];
    const seq = ++searchSeq.current;
    const latest = () => seq === searchSeq.current;
    setLoading(true);
    // QA-016: old results go while the new search runs.
    setResults([]);
    setSearched("");
    setSummaries({});
    setSummaryLoading(false);
    try {
      const res = await searchUsers(encodeURIComponent(value.trim()), 10, 0);
      if (!latest()) return [];
      const rows: UserDoc[] = res.data.data ?? [];
      setResults(rows);
      setSearched(value.trim());
      // ADM-17a columns (sign-in, created, last seen, app) come from the game: Support and Admin only.
      const ids = rows.map((u) => u.playerId).filter((id) => PLAYER_ID.test(id ?? ""));
      if (canModerate && ids.length) {
        setSummaryLoading(true);
        fetchPlayerSummary(ids)
          .then((s) => {
            if (latest()) setSummaries(Object.fromEntries(s.data.data.map((row) => [row.player_id, row])));
          })
          .catch(() => {
            if (latest()) setSummaries({});
          })
          .finally(() => {
            if (latest()) setSummaryLoading(false);
          });
      }
      return rows;
    } catch (error) {
      if (latest()) toast.error(apiError(error));
      return [];
    } finally {
      if (latest()) setLoading(false);
    }
  }, [canModerate]);

  const search = () => {
    openedRef.current = "";
    setLookup(null);
    void runSearch(text);
  };

  useEffect(() => {
    setTab(tabFromSection(sectionParam));
  }, [sectionParam]);

  useEffect(() => {
    if (!playerParam) return;
    void runSearch(playerParam).then((rows) => {
      const match = rows.filter((u) => u.playerId === playerParam);
      if (match.length === 1) void open(match[0].id);
    });
  }, [playerParam, runSearch, open]);

  const p = lookup?.profile;
  const rec = record.data;

  /** Rows 20–21: Captain's history, read when the tab opens; Load more pages back. */
  const loadHistory = useCallback(async (userId: string, playerId: string, before: string | null) => {
    setHistory((h) => ({ ...h, busy: true, for: userId }));
    try {
      const r = await fetchCaptainHistory(playerId, before ? { before } : {});
      if (openedRef.current !== userId) return;
      setHistory((h) => ({
        data: before ? [...(h.data ?? []), ...r.data.data] : r.data.data,
        error: null,
        next: r.data.next_before,
        busy: false,
        for: userId,
      }));
    } catch (error) {
      if (openedRef.current !== userId) return;
      setHistory({ data: null, error: apiError(error), next: null, busy: false, for: userId });
    }
  }, []);

  useEffect(() => {
    if (tab !== "history" || !p || history.for === p.id) return;
    if (!PLAYER_ID.test(p.playerId)) {
      setHistory({ data: null, error: C.recordError, next: null, busy: false, for: p.id });
      return;
    }
    void loadHistory(p.id, p.playerId, null);
  }, [tab, p, history.for, loadHistory]);

  /** Wallet tab: one ledger page per asset; Load more follows `next_cursor`. */
  const loadLedger = async (asset: LedgerAsset | "", cursor: string | null) => {
    if (!p) return;
    const userId = p.id;
    setLedger((l) => ({ ...l, asset, busy: true, ...(cursor ? {} : { rows: [], next: null }) }));
    try {
      const r = await fetchPlayerRecord(p.playerId, { ...(asset ? { asset } : {}), ...(cursor ? { cursor } : {}) });
      if (openedRef.current !== userId) return;
      const page = r.data.data.wallet.ledger;
      setLedger((l) => ({ asset, rows: cursor ? [...l.rows, ...page.data] : page.data, next: page.next_cursor, busy: false }));
    } catch (error) {
      toast.error(apiError(error));
      setLedger((l) => ({ ...l, busy: false }));
    }
  };

  /** Block: PATCH /admin/user/update/:id with accStatus 0 + ban_reason (+ ban_note), as before. */
  const block = async (reason: CaptainReportReason, note: string) => {
    if (!p) return;
    setBlockBusy(true);
    try {
      const res = await editUser(
        p.id,
        { accStatus: 0, ban_reason: reason, ...(note ? { ban_note: note } : {}) },
        [REASON_LABELS[reason], note].filter(Boolean).join(": "),
      );
      toast.success(res.data.message);
      setBlockDialog(null);
      void open(p.id);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setBlockBusy(false);
    }
  };

  /** NEW-11 Unblock: through DriftGame (lifts the ban, clears `bannedAt`, caches, leaderboard, audit). */
  const unblock = async (reason: string) => {
    if (!p) return;
    setBlockBusy(true);
    try {
      const res = await unblockPlayer(p.playerId, reason);
      if (res.data.data.account_status === "active") toast.success(C.unblock.done);
      else toast(C.unblock.stillBlocked, { icon: "⚠️", duration: 10000 });
      setBlockDialog(null);
      void open(p.id);
    } catch (error) {
      // SUSPENSION_TIMED / NOT_BLOCKED / ACCOUNT_NOT_ACTIVE: the game's message says why.
      toast.error(apiError(error), { duration: 10000 });
    } finally {
      setBlockBusy(false);
    }
  };

  const grantRename = async (reason: string) => {
    if (!p || !grantKey) return;
    setGranting(true);
    try {
      const res = await grantPlayerRenameCard(p.playerId, grantKey, reason);
      toast.success(res.data.data.granted ? C.rename.granted : C.rename.already);
      setRecord((r) => (r.data ? { ...r, data: { ...r.data, rename_cards: res.data.data.rename_cards } } : r));
      setGrantKey(null);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setGranting(false);
    }
  };

  // Staff accounts (role set) are deactivated on the Staff page; you cannot block yourself.
  const isCaptain = !!p && p.role == null && p.id !== currentAdminId;
  const canBlock = canWrite && isCaptain;
  const canUnblock = canUnblockRole && isCaptain;
  const canGrantRename = canWrite && canModerate && !!p && p.role == null;
  // Temporary: ADMIN only, players only (staff go through Staff and roles).
  const canDeleteAccount = role === StaffRole.ADMIN && isCaptain;

  const confirmDeleteAccount = async () => {
    if (!p) return;
    setDeleting(true);
    try {
      const res = await deletePlayerAccount(p.id);
      toast.success(res.data?.message ?? "Account deletion started.");
      setDeleteOpen(false);
      setResults((rows) => rows.filter((u) => u.id !== p.id));
      setLookup(null);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setDeleting(false);
    }
  };

  const activeSuspension = suspensions.data?.find((s) => s.status === "active") ?? null;
  const summaryOf = (u: UserDoc) => summaries[u.playerId];
  const username = rec?.player.username ?? ([p?.firstName, p?.lastName].filter(Boolean).join(" ") || C.noName);
  const balances = lookup?.balances.data as Record<string, number> | null | undefined;
  const statusText = (s: "active" | "blocked" | null | undefined, acc?: number) =>
    s ? C.status[s] : acc === 1 ? C.status.active : C.status.blocked;

  const recordSection = <T,>(pick: (r: PlayerRecord) => T): Section<T> =>
    rec ? { data: pick(rec), error: null } : { data: null, error: record.error };

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        {lookup ? (
          <button type="button" className="text-sm text-blue-700 hover:underline" onClick={() => setLookup(null)}>
            {C.crumb}
          </button>
        ) : (
          <span className="text-sm text-slate-500">{C.crumb}</span>
        )}
        <p className="text-xl font-bold">{C.title}</p>
        <p>{C.sub}</p>
      </div>

      <div className="flex gap-2">
        <TextField size="small" label={C.searchLabel} value={text}
          onChange={(e) => setText(e.target.value)} sx={{ minWidth: 320 }}
          onKeyDown={(e) => { if (e.key === "Enter") search(); }} />
        <Button
          variant="contained"
          disabled={loading}
          onClick={search}
          startIcon={loading ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {loading ? "Searching…" : C.search}
        </Button>
      </div>

      {loading && !lookup && (
        <Paper>
          <RingLoader label="Searching players" />
        </Paper>
      )}
      {!loading && !lookup && searched && results.length === 0 && (
        <Paper className="p-4 text-sm text-slate-500">No players found for "{searched}".</Paper>
      )}

      {results.length > 0 && !lookup && (
        <Paper className="p-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="p-2">{C.cols.playerId}</th>
                <th className="p-2">{C.cols.username}</th>
                <th className="p-2">{C.cols.signIn}</th>
                <th className="p-2">{C.cols.created}</th>
                <th className="p-2">{C.cols.lastSeen}</th>
                <th className="p-2">{C.cols.app}</th>
                <th className="p-2">{C.cols.status}</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {results.map((user) => {
                const s = summaryOf(user);
                return (
                  <tr key={user.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="p-2 font-semibold">{user.playerId}</td>
                    <td className="p-2">
                      {s?.username ?? ([user.firstName, user.lastName].filter(Boolean).join(" ") || C.noName)}
                    </td>
                    {!s && summaryLoading ? (
                      <td className="p-2" colSpan={4}>
                        <RingLoader size="inline" label="Loading player details" />
                      </td>
                    ) : (
                      <>
                        <td className="p-2">{s ? signInText(s.sign_in) : "—"}</td>
                        <td className="p-2">{dateOnly(s?.created_at ?? (user.createdAt ? String(user.createdAt) : null))}</td>
                        <td className="p-2">{dateOnly(s?.last_seen_at)}</td>
                        <td className="p-2">{s?.app_version ?? "—"}</td>
                      </>
                    )}
                    <td className="p-2">{statusText(s?.account_status, user.accStatus)}</td>
                    <td className="p-2 text-right">
                      <button type="button" className="text-blue-700 hover:underline" onClick={() => void open(user.id)}>
                        {C.cols.open}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-xs text-slate-500 p-2">{C.footnote}</p>
        </Paper>
      )}

      {lookup && p && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div>
              <p className="text-lg font-bold">{username}</p>
              <p className="text-sm text-slate-600">
                Player ID {p.playerId}
                {rec && (
                  <>
                    {" · "}{signInText(rec.sign_in.methods)}
                    {" · created "}{dateOnly(rec.player.created_at)}
                    {" · last seen "}{dateOnly(rec.activity.last_seen_at)}
                    {" · app "}{rec.activity.app_version ?? "—"}
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <Chip color={p.accStatus === 1 ? "success" : "error"}
                label={p.accStatus === 1 ? C.status.active : C.status.blocked} />
              {canGrantRename && (
                <Button variant="outlined" disabled={!rec} onClick={() => setGrantKey(newGrantKey("adm17b"))}>
                  {C.rename.button}
                </Button>
              )}
              {canWrite && (
                <Button variant="outlined" onClick={() => setNoticeOpen(true)}>Send Inbox notice</Button>
              )}
              {p.accStatus === 1
                ? canBlock && (
                  <Button variant="outlined" color="error" onClick={() => setBlockDialog("block")}>Block</Button>
                )
                : canUnblock && (
                  // The game refuses Unblock on a suspension with an end date (SUSPENSION_TIMED).
                  <span title={activeSuspension?.ends_at ? C.unblock.timed : undefined}>
                    <Button variant="outlined" disabled={!!activeSuspension?.ends_at}
                      onClick={() => setBlockDialog("unblock")}>{C.unblock.confirm}</Button>
                  </span>
                )}
              {canDeleteAccount && (
                <Button variant="contained" color="error" onClick={() => setDeleteOpen(true)}>
                  Delete account
                </Button>
              )}
              <Button onClick={() => setLookup(null)}>{C.back}</Button>
            </div>
          </div>

          {/* Temporary ADMIN action: sign-out + block now, then the game's deletion job purges everything. */}
          <Dialog open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)} maxWidth="xs" fullWidth>
            <DialogTitle>Delete {username}'s account?</DialogTitle>
            <DialogContent>
              <Alert severity="error" className="mb-3">
                All of this player's data will be deleted and cannot be recovered.
              </Alert>
              <p className="text-sm">
                Player ID {p.playerId} is signed out and blocked straight away. The game then deletes the account
                and all its data within about a minute.
              </p>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setDeleteOpen(false)} disabled={deleting}>Cancel</Button>
              <Button
                variant="contained"
                color="error"
                disabled={deleting}
                onClick={() => void confirmDeleteAccount()}
                startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : undefined}
              >
                {deleting ? "Deleting…" : "Delete permanently"}
              </Button>
            </DialogActions>
          </Dialog>

          <Tabs value={tab} onChange={(_, v: TabId) => setTab(v)} variant="scrollable">
            {TABS.map((t) => <Tab key={t} value={t} label={C.tabs[t]} />)}
          </Tabs>

          {canModerate && record.error && <Alert severity="warning">{C.recordError}: {record.error}</Alert>}

          {tab === "overview" && (
            <>
              <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
                <Kpi {...C.kpi.rc} value={num(rec?.wallet.balances.rc ?? balances?.totalRc)} />
                <Kpi {...C.kpi.rg} value={num(rec?.wallet.balances.rg ?? balances?.totalRg)} />
                <Kpi {...C.kpi.fortune} value={num(rec?.wallet.fortune)} />
                <Kpi {...C.kpi.level}
                  value={`${String(p.level ?? "—")} · ${typeof p.rankText === "string" && p.rankText ? p.rankText : "—"}`} />
              </div>
              <div className="flex flex-col lg:flex-row gap-4 items-start">
                <div className="flex-1 min-w-0 flex flex-col gap-4 w-full">
                  <Card title={C.ledger.latest} hint={C.ledger.hint} section={recordSection((r) => r.wallet.ledger.data.slice(0, 5))}>
                    {(rows) => <LedgerTable rows={rows} />}
                  </Card>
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
                              <td className="py-1">
                                {/* SX-75: templated messages (e.g. NT-040) have no stored text: show the template's. */}
                                {row.text?.en ?? (row.title || row.body
                                  ? <>{row.title && <strong>{row.title}</strong>}{row.title && row.body ? " · " : ""}{row.body}</>
                                  : "—")}
                              </td>
                              <td className="py-1">{row.readAt ? formatPushDate(row.readAt) : "Unread"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </Card>
                  <Card title="Deletion requests" section={lookup.deletionRequests}>
                    {(data) => <Json value={data} />}
                  </Card>
                </div>
                <div className="w-full lg:w-[380px] flex flex-col gap-4">
                  <Card title={C.matches.recent} hint={C.matches.hint} section={lookup.recentMatches}>
                    {(rows) => (
                      <div>
                        {rows.slice(0, 3).map((row) => (
                          <Kv key={String(row._id)} k={formatPushDate(row.createdAt as string)}>
                            Position {String(row.position ?? "—")} · Drift score {String(row.driftScore ?? "—")}
                          </Kv>
                        ))}
                      </div>
                    )}
                  </Card>
                  {canModerate && (
                    <Paper className="p-4 flex flex-col gap-1">
                      <p className="font-semibold mb-1">{C.account.title}</p>
                      <Kv k={C.account.signIn}>{rec ? signInText(rec.sign_in.methods) : "—"}</Kv>
                      <Kv k={C.account.names}>
                        {rec ? (rec.name_history.map((n) => n.name).join(", ") || "—") : "—"}
                      </Kv>
                      <Kv k={C.account.cards}>{num(rec?.rename_cards)}</Kv>
                      <Kv k={C.account.subs}>
                        {rec ? (rec.subscriptions.map((s) => `${s.kind} · ${s.state}`).join(", ") || "—") : "—"}
                      </Kv>
                      <Kv k={C.account.viewers}>
                        {rec ? (rec.privacy.appear_in_viewer_lists ? C.account.viewersShown : C.account.viewersHidden) : "—"}
                      </Kv>
                    </Paper>
                  )}
                  <Paper className="p-4 flex flex-col gap-1">
                    <p className="font-semibold mb-1">{C.moderation.title}</p>
                    {canModerate && <Kv k={C.moderation.reports}>{num(rec?.reports.open_cases)}</Kv>}
                    <Kv k={C.moderation.flags}>{num(openFlags)}</Kv>
                    {canModerate && (
                      <Kv k={C.moderation.suspensions}>
                        {activeSuspension
                          ? `${SUSPENSION_LABELS[activeSuspension.status]} · ${activeSuspension.case_no} · ${lengthOf(activeSuspension)}`
                          : suspensions.data ? C.moderation.none : "—"}
                      </Kv>
                    )}
                    {canModerate && rec && (
                      <Kv k={C.moderation.refunds(rec.refunds.window_days)}>
                        {rec.refunds.rg_refunds} · {rec.refunds.review?.state ?? C.moderation.notFlagged}
                      </Kv>
                    )}
                  </Paper>
                  {canGiveTest && (
                    <TestAccountCard key={p.id} userId={p.id} isAdmin={role === StaffRole.ADMIN} />
                  )}
                  <Alert severity="warning">{C.rgRefundNote}</Alert>
                </div>
              </div>
            </>
          )}

          {tab === "wallet" && (
            <div className="flex flex-col gap-4">
              <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
                <Kpi {...C.kpi.rc} value={num(rec?.wallet.balances.rc ?? balances?.totalRc)} />
                <Kpi {...C.kpi.rg} value={num(rec?.wallet.balances.rg ?? balances?.totalRg)} />
                <Kpi {...C.kpi.fortune} value={num(rec?.wallet.fortune)} />
              </div>
              {canModerate ? (
                <Paper className="p-4 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">{C.ledger.title}</p>
                    <span className="text-sm text-slate-500">{C.ledger.hint}</span>
                    <div className="ml-auto flex flex-wrap gap-1">
                      {(["", ...LEDGER_ASSETS] as (LedgerAsset | "")[]).map((a) => (
                        <Chip key={a || "all"} size="small" label={a || C.ledger.all}
                          color={ledger.asset === a ? "primary" : "default"}
                          variant={ledger.asset === a ? "filled" : "outlined"}
                          disabled={ledger.busy || !rec} onClick={() => void loadLedger(a, null)} />
                      ))}
                    </div>
                  </div>
                  <LedgerTable rows={ledger.rows} withAsset />
                  {ledger.next && (
                    <Button size="small" disabled={ledger.busy} sx={{ alignSelf: "flex-start" }}
                      onClick={() => void loadLedger(ledger.asset, ledger.next)}>
                      {C.ledger.more}
                    </Button>
                  )}
                </Paper>
              ) : (
                <Card title="Wallet" section={lookup.balances}>{(data) => <Json value={data} />}</Card>
              )}
              <Alert severity="warning">{C.rgRefundNote}</Alert>
            </div>
          )}

          {tab === "inventory" && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card title="Inventory" section={lookup.inventory}>{(data) => <Json value={data} />}</Card>
              <Card title="Crew" section={lookup.crew}>{(data) => <Json value={data} />}</Card>
            </div>
          )}

          {tab === "matches" && (
            <div className="flex flex-col gap-4">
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
              <div className="grid gap-4 md:grid-cols-2">
                <Card title="Rank by season" section={lookup.ranks}>{(data) => <Json value={data} />}</Card>
                <Card title="Mission progress" section={lookup.missions}>{(data) => <Json value={data} />}</Card>
              </div>
            </div>
          )}

          {tab === "history" && (
            <Card title={C.history.title} hint={C.history.hint}
              section={history.for === p.id ? history : { data: null, error: null }}>
              {(rows) => (
                <div className="flex flex-col gap-2">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-slate-500">
                        <th className="py-1 pr-3">{C.history.time}</th>
                        <th className="py-1 pr-3">{C.history.what}</th>
                        <th className="py-1 pr-3">{C.history.by}</th>
                        <th className="py-1">{C.history.reason}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((h) => (
                        <tr key={h.id} className="border-t border-slate-100 align-top">
                          <td className="py-1 pr-3 whitespace-nowrap">{formatPushDate(h.at)}</td>
                          <td className="py-1 pr-3">
                            {h.kind === "inbox_notice" ? (
                              <>
                                <Chip size="small" label={C.history.notice} className="mr-1" />
                                {h.title ?? "—"}
                              </>
                            ) : h.kind === "report" ? (
                              <>
                                {/* SX-73: a report case about this Captain (reason; count and state in the Reason column). */}
                                <Chip size="small" label={captainHistoryLabel(h)} className="mr-1" />
                                {h.title ?? "—"}
                              </>
                            ) : (
                              <>
                                {/* Maulik §114 #2: the Customer Support #22 type, else the module. */}
                                <Chip size="small" label={captainHistoryLabel(h)} className="mr-1" />
                                {h.method} {h.route} · {h.outcome}
                                {/* Maulik §117: anti-cheat rows show the match ID and the RC reclaimed (match total). */}
                                {h.match_id && <> · Match {h.match_id}</>}
                                {reclaimText(h) && <> · {reclaimText(h)}</>}
                                {/* BF69: LXP / RXP (below 0 = given back) / EXP; nothing on rows before BF69. */}
                                {historyAmountsText(h) && <> · {historyAmountsText(h)}</>}
                                {voidNoticeText(h) && <> · {voidNoticeText(h)}</>}
                              </>
                            )}
                          </td>
                          <td className="py-1 pr-3">
                            {/* Maulik §112 #3: staff name + role (the audit row keeps id + role). */}
                            {h.kind === "report"
                              ? "Players"
                              : <>{h.actor_name ?? (h.actor_id ? "Unknown staff" : "System")} · {h.role}</>}
                          </td>
                          <td className="py-1">{h.reason || C.history.noReason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {history.next && (
                    <Button size="small" disabled={history.busy} className="self-start"
                      onClick={() => void loadHistory(p.id, p.playerId, history.next)}>
                      {C.history.more}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          )}

          {tab === "reports" && (
            <div className="grid gap-4 md:grid-cols-2">
              {canModerate && (
                <Card title={C.moderation.recentCases} hint={`${C.moderation.reports}: ${num(rec?.reports.open_cases)}`}
                  section={recordSection((r) => r.reports.recent)}>
                  {(rows) => (
                    <ul className="text-sm">
                      {rows.map((c) => (
                        <li key={c.case_id}>
                          <Link className="text-blue-700 hover:underline" to={`/reports?case=${encodeURIComponent(c.case_id)}`}>
                            {c.case_id}
                          </Link>
                          {" · "}{REASON_LABELS[c.reason as ReportReason] ?? c.reason} · {c.status} · {c.reports} reports ·{" "}
                          {formatPushDate(c.latest_at)}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
              {canModerate && (
                <Card title={C.moderation.suspensions} section={suspensions}>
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
              <Paper className="p-4 flex flex-col gap-1">
                <p className="font-semibold mb-1">{C.moderation.flags}</p>
                <Kv k="Open">{num(openFlags)}</Kv>
                <Link className="text-sm text-blue-700 hover:underline" to="/anti-cheat">Anti-cheat review</Link>
              </Paper>
              {canModerate && rec && (
                <Paper className="p-4 flex flex-col gap-1">
                  <p className="font-semibold mb-1">{C.moderation.refunds(rec.refunds.window_days)}</p>
                  <Kv k="RG refunds">{rec.refunds.rg_refunds}</Kv>
                  <Kv k="Review">{rec.refunds.review?.state ?? C.moderation.notFlagged}</Kv>
                  {rec.refunds.review && (
                    <Kv k="Flagged">{dateOnly(rec.refunds.review.flagged_at)}</Kv>
                  )}
                </Paper>
              )}
            </div>
          )}
        </div>
      )}

      <BlockDialog open={blockDialog === "block"} busy={blockBusy} onClose={() => setBlockDialog(null)}
        onConfirm={(reason, note) => void block(reason, note)} />
      <ReasonDialog open={blockDialog === "unblock"} title={C.unblock.title} confirmLabel={C.unblock.confirm}
        busy={blockBusy} reasonRequired maxReason={500} onClose={() => setBlockDialog(null)}
        onConfirm={(reason) => void unblock(reason)}>
        <p className="text-sm text-slate-600">{C.unblock.help}</p>
      </ReasonDialog>
      <ReasonDialog open={grantKey !== null} title={C.rename.title} confirmLabel={C.rename.confirm}
        busy={granting} reasonRequired maxReason={500} onClose={() => !granting && setGrantKey(null)}
        onConfirm={(reason) => void grantRename(reason)}>
        <p className="text-sm text-slate-600">{C.rename.help}</p>
        <p className="text-sm">{C.account.cards}: <b>{num(rec?.rename_cards)}</b></p>
      </ReasonDialog>
      <InboxNoticeDialog open={noticeOpen} userIds={p ? [p.id] : []}
        onClose={() => setNoticeOpen(false)} onSent={() => p && void open(p.id)} />
    </div>
  );
};

export default PlayerLookup;
