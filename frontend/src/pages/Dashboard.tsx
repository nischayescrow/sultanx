import { useEffect, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import type { RootState } from "../store/store";
import { canAccess } from "../lib/access/permissions";
import { canOpenPath } from "../lib/navigation/nav.config";
import { fetchAdminOverview } from "../features/game-config/services/game-config.service";
import { searchAudit } from "../features/audit/services/audit.service";
import type { AuditRow } from "../features/audit/audit.type";
import { fmtRiyadh } from "../features/game-config/datetime";
import {
  ageOf,
  CADENCE,
  maintenanceLabel,
  MODE_NAMES,
  QUEUE_META,
  type AdminOverview,
} from "../features/overview/overview.type";
import RingLoader from "../components/common/loader/RingLoader";

const Label = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
    {children}
  </p>
);

const Tile = ({ title, value, note }: { title: string; value: ReactNode; note: ReactNode }) => (
  <Paper className="p-4">
    <Label>{title}</Label>
    <p className="text-2xl font-bold">{value}</p>
    <p className="text-sm text-slate-600">{note}</p>
  </Paper>
);

/** A before/after value short enough for one line; null for objects. */
const short = (v: unknown) =>
  v === null || v === undefined || typeof v === "object" ? null : String(v);

/** ADM-02 Overview · Live status: what players get right now, and what waits for a decision. */
const Dashboard = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const showAudit = canAccess(role, "audit");
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [recent, setRecent] = useState<AuditRow[] | null>(null);

  useEffect(() => {
    fetchAdminOverview()
      .then((res) => setOv(res.data.data))
      .catch(() => setFailed(true));
    if (showAudit) {
      searchAudit({}, 5, 0)
        .then((res) => setRecent(res.data.data ?? []))
        .catch(() => setRecent([]));
    }
  }, [showAudit]);

  const k = ov?.kpis;
  const liveNames = k?.modes.codes.map((c) => MODE_NAMES[c] ?? c).join(" · ");

  return (
    <div className="flex-1 flex flex-col p-6 gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Overview</p>
          <p className="text-2xl font-bold">Live status</p>
          <p className="text-slate-600">
            What players get right now, and what is waiting for a decision.
          </p>
        </div>
        {showAudit && (
          <Button component={Link} to="/audit" variant="outlined">
            Audit log
          </Button>
        )}
      </div>

      {failed && <Alert severity="error">Could not load the live status from the game.</Alert>}

      <div className="grid gap-4 md:grid-cols-3">
        <Tile
          title="Modes live"
          value={k ? `${k.modes.live} / ${k.modes.total}` : "…"}
          note={liveNames || "Training · Drift Club · Drift Duel · Elimination at launch"}
        />
        <Tile
          title="Maintenance"
          value={k ? maintenanceLabel(k.maintenance) : "…"}
          note={
            k?.maintenance.start_at && k.maintenance.phase !== "none"
              ? `From ${fmtRiyadh(k.maintenance.start_at)} · global only at launch`
              : "Global only at launch"
          }
        />
        <Tile
          title="Minimum build"
          value={k ? (k.versions.msv ?? "Not set") : "…"}
          note={`Recommended ${k?.versions.recommended ?? "not set"}`}
        />
        <Tile
          title="Prosperity Index"
          value={k ? k.prosperity.index.toFixed(2) : "…"}
          note="Ships at 1.00 and stays there through soft launch"
        />
        <Tile
          title="Push sending"
          value={k ? (k.push.global_enabled ? "On" : "Stopped") : "…"}
          note="Global kill switch"
        />
        <Tile
          title="Experiments"
          value={k ? k.experiments.running : "…"}
          note={`Running · ${k?.experiments.paused ?? 0} paused`}
        />
      </div>

      <Paper className="p-4">
        <Label>Waiting for a decision</Label>
        <table className="w-full text-sm mt-2">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1.5">Queue</th>
              <th className="py-1.5 text-right pr-6">Open</th>
              <th className="py-1.5">Oldest</th>
              <th className="py-1.5">Rule (GDD)</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {(ov?.queues ?? []).map((q) => {
              const meta = QUEUE_META[q.key];
              if (!meta) return null;
              return (
                <tr key={q.key} className="border-t border-slate-100">
                  <td className="py-2 font-semibold">{meta.name}</td>
                  <td className="py-2 text-right pr-6 font-semibold">{q.open}</td>
                  <td className="py-2 text-slate-600">{q.open ? ageOf(q.oldest_at, ov!.now) : "—"}</td>
                  <td className="py-2">{meta.rule}</td>
                  <td className="py-2 text-right">
                    {canOpenPath(role, meta.to) ? (
                      <Link to={meta.to} className="text-primary font-semibold underline">
                        Open
                      </Link>
                    ) : (
                      <span className="text-slate-400">No access</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {!ov && !failed && (
              <tr>
                <td className="py-2" colSpan={5}>
                  <RingLoader size="sm" />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Paper>

      <div className="grid gap-4 md:grid-cols-2">
        <Paper className="p-4">
          <Label>Fixed weekly cadence</Label>
          <ul className="text-sm mt-2">
            {CADENCE.map((c) => (
              <li key={c.when} className="flex justify-between gap-4 border-t border-slate-100 py-2">
                <span className="text-slate-600">{c.when}</span>
                <span className="font-semibold text-right">{c.what}</span>
              </li>
            ))}
          </ul>
        </Paper>

        {/* BF68 item 8: Admin and Lead only; any other role does not see the panel. */}
        {showAudit && (
          <Paper className="p-4">
            <div className="flex justify-between items-center">
              <Label>Recent changes</Label>
              <Link to="/audit" className="text-sm text-primary font-semibold underline">
                All
              </Link>
            </div>
            {recent === null ? (
              <RingLoader size="sm" className="mt-2" />
            ) : recent.length === 0 ? (
              <p className="text-sm text-slate-600 mt-2">No changes recorded yet.</p>
            ) : (
              <ul className="text-sm mt-2">
                {recent.map((row) => {
                  const before = short(row.before);
                  const after = short(row.after);
                  return (
                    <li key={row.id} className="border-t border-slate-100 py-2">
                      <p className="text-xs text-slate-500">
                        {fmtRiyadh(row.at)} · {row.actorName}
                      </p>
                      <p className="truncate">
                        <span className="font-semibold">{row.target ?? row.route ?? "change"}</span>
                        {before !== null || after !== null
                          ? ` · ${before ?? "—"} → ${after ?? "—"}`
                          : row.reason
                            ? ` · ${row.reason}`
                            : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Paper>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
