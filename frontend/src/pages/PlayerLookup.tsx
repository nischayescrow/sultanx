import { useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import toast from "react-hot-toast";
import type { RootState } from "../store/store";
import { canAccess } from "../lib/access/permissions";
import { searchUsers } from "../features/user/services/user.service";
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
import { lengthOf, SUSPENSION_LABELS, type SuspensionView } from "../features/support/support.type";
import { REASON_LABELS } from "../features/report/report.type";
import InboxNoticeDialog from "../features/support/components/InboxNoticeDialog";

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

/** Read-only support view of one player (Customer Support, Player Profile). */
const PlayerLookup = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const canWrite = canAccess(role, "players", "write");
  const [text, setText] = useState("");
  const [results, setResults] = useState<UserDoc[]>([]);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [loading, setLoading] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  // ADM-17b Moderation (M13): the game's suspension history; Support and Admin only.
  const [suspensions, setSuspensions] = useState<Section<SuspensionView[]>>({ data: null, error: null });

  const search = async () => {
    if (!text.trim()) return;
    setLoading(true);
    try {
      const res = await searchUsers(encodeURIComponent(text.trim()), 10, 0);
      setResults(res.data.data ?? []);
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  const open = async (userId: string) => {
    setLoading(true);
    try {
      const res = await fetchPlayerLookup(userId);
      setLookup(res.data.data);
      setSuspensions({ data: null, error: null });
      fetchSuspensions(res.data.data.profile.playerId)
        .then((s) => setSuspensions({ data: s.data.data.suspensions, error: null }))
        .catch((error) => setSuspensions({ data: null, error: apiError(error) }));
    } catch (error) {
      toast.error(apiError(error));
    } finally {
      setLoading(false);
    }
  };

  const p = lookup?.profile;

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <div className="p-4 rounded-sm" style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}>
        <p className="text-xl font-bold">Player lookup</p>
        <p>Everything support needs about one player, read-only.</p>
      </div>

      <div className="flex gap-2">
        <TextField size="small" label="Name, player ID or user id" value={text}
          onChange={(e) => setText(e.target.value)} sx={{ minWidth: 320 }}
          onKeyDown={(e) => { if (e.key === "Enter") void search(); }} />
        <Button variant="contained" disabled={loading} onClick={() => void search()}>Search</Button>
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
            <Card title="Suspensions" section={suspensions}>
              {(rows) => (
                <ul className="text-sm">
                  {rows.map((s) => (
                    <li key={s.suspension_id}>
                      {s.case_no} · {REASON_LABELS[s.reason]} · {lengthOf(s)} · {SUSPENSION_LABELS[s.status]} · since{" "}
                      {formatPushDate(s.starts_at)}
                      {s.appeal ? ` · appeal ${s.appeal.status}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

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

      <InboxNoticeDialog open={noticeOpen} userIds={p ? [p.id] : []}
        onClose={() => setNoticeOpen(false)} onSent={() => p && void open(p.id)} />
    </div>
  );
};

export default PlayerLookup;
