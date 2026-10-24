import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Paper from "@mui/material/Paper";
import { fetchGameConfigKey } from "../services/game-config.service";
import type { SeasonCalendarConfig, SeasonTrailsConfig } from "../game-config.type";

/** ADM-41 "What a boundary moves" (Admin canvas v26). */
const BOUNDARY = [
  ["Rank", "Leaderboard snapshot, then soft reset"],
  ["Season trail", "Granted by highest rank reached (Saqr and above)"],
  ["Battle Pass", "New pass on the 1st; last pass in grace 7 days"],
  ["Prosperity Index", "Next change window"],
  ["Plate leases", "Auto-unequip and re-auction"],
  ["Events", "Never cross a season boundary"],
] as const;

/** `YYYY-MM` + n months. */
const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

/** The current month on the server clock (Asia/Riyadh, UTC+3). */
const riyadhMonth = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 7);

/**
 * Boundary list + the trail-ID check: every season needs its Season Drift
 * Trail IDs before it ends (the season-end grant waits for them).
 */
const SeasonBoundaryPanel = ({ refreshKey }: { refreshKey: number }) => {
  const [calendar, setCalendar] = useState<SeasonCalendarConfig | null>(null);
  const [trails, setTrails] = useState<SeasonTrailsConfig | null>(null);
  useEffect(() => {
    fetchGameConfigKey<SeasonCalendarConfig>("season_calendar")
      .then((res) => setCalendar(res.data.data.active.payload))
      .catch(() => setCalendar(null));
    fetchGameConfigKey<SeasonTrailsConfig>("season_trails")
      .then((res) => setTrails(res.data.data.active.payload))
      .catch(() => setTrails(null));
  }, [refreshKey]);

  const now = riyadhMonth();
  const rows = (calendar?.seasons ?? []).map((s) => {
    const end = addMonths(s.start, s.months);
    const hasIds = !!trails?.seasons.some((t) => t.season_id === s.id);
    const state = end <= now ? "ended" : s.start <= now ? "live" : "upcoming";
    return { id: s.id, name: s.name?.en ?? "", end, hasIds, state };
  });
  const missing = rows.filter((r) => !r.hasIds && r.state !== "upcoming");

  return (
    <Paper className="p-4 flex flex-col gap-3">
      <div>
        <p className="font-semibold mb-1">What a boundary moves</p>
        <div className="text-sm grid grid-cols-[12rem_1fr] gap-x-4 gap-y-1">
          {BOUNDARY.map(([what, how]) => (
            <div key={what} className="contents">
              <span className="text-slate-500">{what}</span>
              <span>{how}</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="font-semibold mb-1">Season Drift Trail IDs</p>
        <table className="text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-6">Season</th>
              <th className="py-1 pr-6">Ends (Riyadh)</th>
              <th className="py-1 pr-6">Status</th>
              <th className="py-1">Trail IDs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="py-1 pr-6">{r.id}{r.name ? ` · ${r.name}` : ""}</td>
                <td className="py-1 pr-6">{r.end}-01</td>
                <td className="py-1 pr-6">{r.state}</td>
                <td className={`py-1 ${r.hasIds ? "" : "text-amber-700"}`}>{r.hasIds ? "Set" : "Not set"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {missing.length > 0 ? (
          <Alert severity="warning" className="mt-2">
            Set the trail IDs of season {missing.map((r) => r.id).join(", ")}: the season-end grant waits
            for them.
          </Alert>
        ) : (
          <p className="text-sm text-slate-500 mt-1">Season Drift Trail IDs are set before the season ends.</p>
        )}
      </div>
    </Paper>
  );
};

export default SeasonBoundaryPanel;
