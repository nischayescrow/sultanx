import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import type { RootState } from "../store/store";
import { canAccess, STAFF_ROLE_LABELS } from "../lib/access/permissions";
import {
  fetchGameConfigKeys,
  type GameConfigKeySummary,
} from "../features/game-config/services/game-config.service";
import { searchAudit } from "../features/audit/services/audit.service";
import type { AuditRow } from "../features/audit/audit.type";
import { fetchAntiCheatOpenCounts } from "../features/support/services/support.service";
import { formatPushDate } from "../features/push-notification/push-notification.type";

/** Ops summary: what is live in the game and the latest staff changes. */
const Dashboard = () => {
  const user = useSelector((state: RootState) => state.user.data);
  const role = user?.role;
  const showConfig = canAccess(role, "liveops");
  const showAudit = canAccess(role, "audit");
  const showReview = canAccess(role, "players");
  const [openFlags, setOpenFlags] = useState<Record<string, number> | null>(null);
  const [keys, setKeys] = useState<GameConfigKeySummary[] | null>(null);
  const [recent, setRecent] = useState<AuditRow[] | null>(null);

  useEffect(() => {
    if (showConfig) {
      fetchGameConfigKeys()
        .then((res) => setKeys(res.data.data ?? []))
        .catch(() => setKeys([]));
    }
    if (showAudit) {
      searchAudit({}, 8, 0)
        .then((res) => setRecent(res.data.data ?? []))
        .catch(() => setRecent([]));
    }
    if (showReview) {
      fetchAntiCheatOpenCounts()
        .then((res) => setOpenFlags(res.data.data ?? {}))
        .catch(() => setOpenFlags({}));
    }
  }, [showConfig, showAudit, showReview]);

  return (
    <div className="flex-1 flex flex-col p-6 gap-6">
      <div
        className="p-4 rounded-sm"
        style={{ boxShadow: "1px 1px 1px 2px rgba(0,0,0,0.1)" }}
      >
        <p className="text-xl font-bold">
          Welcome{user?.firstName ? `, ${user.firstName}` : ""}
        </p>
        <p>
          Sultan X: Royal Drift admin · signed in as{" "}
          {STAFF_ROLE_LABELS[role ?? -1] ?? "staff"}
        </p>
      </div>

      {showReview && (
        <Paper className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">Anti-cheat review</p>
            <p className="text-sm text-slate-600">Open flags by level</p>
          </div>
          <div className="flex gap-2">
            {["hold", "review", "void"].map((level) => (
              <Chip key={level} label={`${level}: ${openFlags?.[level] ?? 0}`}
                color={level === "hold" && (openFlags?.hold ?? 0) > 0 ? "warning" : "default"} />
            ))}
            <Link to="/anti-cheat" className="text-sm text-primary font-semibold self-center">Open queue</Link>
          </div>
        </Paper>
      )}

      {showConfig && (
        <Paper className="p-4">
          <p className="font-bold mb-1">Live game config</p>
          <p className="text-sm text-slate-600 mb-3">
            The version the game is using for each setting. Version 0 means the
            game's built-in default.
          </p>
          {keys === null ? (
            <p className="text-sm">Loading…</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1">Setting</th>
                  <th className="py-1">Version</th>
                  <th className="py-1">Live since</th>
                  <th className="py-1">Edited by</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((item) => (
                  <tr key={item.key} className="border-t border-slate-100">
                    <td className="py-1.5">
                      <span className="font-semibold">{item.key}</span>
                      <span className="text-slate-500"> · {item.description}</span>
                    </td>
                    <td className="py-1.5">v{item.activeVersion}</td>
                    <td className="py-1.5">{formatPushDate(item.activatedAt)}</td>
                    <td className="py-1.5">
                      {item.readOnly ? (
                        <Chip size="small" label="Game server" variant="outlined" />
                      ) : (
                        item.editors.join(", ")
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Paper>
      )}

      {showAudit && (
        <Paper className="p-4">
          <div className="flex justify-between items-center mb-3">
            <p className="font-bold">Latest changes</p>
            <Link to="/audit" className="text-sm text-primary font-semibold">
              Open audit log
            </Link>
          </div>
          {recent === null ? (
            <p className="text-sm">Loading…</p>
          ) : recent.length === 0 ? (
            <p className="text-sm text-slate-600">No changes recorded yet.</p>
          ) : (
            <ul className="text-sm flex flex-col gap-1">
              {recent.map((row) => (
                <li key={row.id} className="flex gap-2">
                  <span className="text-slate-500 w-44 shrink-0">
                    {formatPushDate(row.at)}
                  </span>
                  <span className="font-semibold">{row.actorName}</span>
                  <span className="truncate">
                    {row.target ?? row.route ?? "change"}
                    {row.reason ? ` · ${row.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Paper>
      )}
    </div>
  );
};

export default Dashboard;
