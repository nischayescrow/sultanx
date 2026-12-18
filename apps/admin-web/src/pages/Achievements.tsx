import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import AchDefsForm from "../features/game-config/components/AchDefsForm";
import type { AchDefsConfig } from "../features/game-config/game-config.type";
import {
  fetchAchievementStats,
  fetchGameConfigKey,
  type AchievementStats,
} from "../features/game-config/services/game-config.service";
import { apiError } from "../features/push-notification/push-notification.type";
import AuditLogButton from "../features/audit/components/AuditLogButton";

const NAMES: Record<string, string> = {
  "ACH-001": "Malik Al-Maydan",
  "ACH-002": "Silsilat Al-Naar",
  "ACH-003": "Akhir Al-Abtal",
  "ACH-004": "Samt Al-Maydan",
  "ACH-005": "Ain Al-Sahra",
  "ACH-006": "Sayyid Al-Tahaddi",
  "ACH-007": "Faris Al-Sahra",
};

/**
 * SX-57: the thresholds table (AchDefsForm) fits the panel at 1920 px with tighter cell
 * padding, and its scroll box is capped in height so the sideways scrollbar stays in view
 * on smaller screens. Layout only.
 */
const FIT_TABLE =
  "min-w-0 [&_th:not(:last-child)]:pr-2 [&_td:not(:last-child)]:pr-2 [&_.overflow-x-auto]:max-h-[65vh] [&_.overflow-x-auto]:overflow-y-auto";

/** GDD default (Achievements R2); the check compares Economy values with it. */
const GDD_TIER_RC = 100;

/** "Live · players who reached each tier" (all-time) + the board's checks. */
const LivePanel = ({ stats, statsError, defs, onRetry }: {
  stats: AchievementStats | null;
  statsError: string | null;
  defs: AchDefsConfig | null;
  onRetry: () => void;
}) => {
  const rising = !!defs && defs.achievements.every((a) =>
    a.thresholds.every((t, i) => i === 0 || t > a.thresholds[i - 1]));
  // Counted from the stats (the server's live board), which the title check is about.
  const titleCount = stats?.achievements.reduce((n, a) => n + a.tiers.length, 0) ?? 0;
  // Without stats these checks are unknown, never passed.
  const unchecked = statsError ? "not checked, live stats didn't load" : "checking…";
  const checks: { ok: boolean | null; text: string }[] = [
    { ok: defs ? rising : null, text: "Each row rises Bronze → Royal" },
    {
      ok: stats ? stats.missing_titles.length === 0 : null,
      text: !stats
        ? `Title IDs in the Item catalog: ${unchecked}`
        : stats.missing_titles.length > 0
          ? `${stats.missing_titles.length} of ${titleCount} title IDs are not in the Item catalog yet (M15)`
          : `All ${titleCount} title IDs exist in the Item catalog`,
    },
    {
      ok: stats ? stats.tier_rc === GDD_TIER_RC : null,
      text: !stats
        ? `Achievement RC: ${unchecked}`
        : stats.tier_rc === GDD_TIER_RC
          ? `Achievement RC in Economy values is the GDD default (${GDD_TIER_RC} RC)`
          : `Achievement RC in Economy values is ${stats.tier_rc} RC; the GDD default is ${GDD_TIER_RC} RC`,
    },
    { ok: null, text: "Drift Club rows: set from soft-launch data" },
    { ok: null, text: "Lowering a threshold grants the tier to players already past it at next sync" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Paper className="p-4 flex flex-col gap-2">
        <div className="flex items-baseline gap-3">
          <p className="font-semibold">Live · players who reached each tier</p>
          <span className="text-sm text-slate-500">All-time{stats ? ` · ${stats.players.toLocaleString()} players` : ""}</span>
        </div>
        {statsError && (
          <Alert severity="warning"
            action={<Button color="inherit" size="small" onClick={onRetry}>Retry</Button>}>
            Live stats didn't load: {statsError}
          </Alert>
        )}
        <table className="text-sm" aria-label="Players who reached each tier">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1 pr-6">Achievement</th>
              {["Bronze", "Silver", "Gold", "Platinum", "Royal"].map((t) => (
                <th key={t} className="py-1 pr-6">{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(stats?.achievements ?? []).map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="py-1 pr-6">{a.id} · {NAMES[a.id] ?? ""}</td>
                {a.tiers.map((t) => (
                  <td key={t.tier} className="py-1 pr-6" title={`${t.players} players`}>{t.pct}%</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-slate-500">
          Pacing target: a Regular player reaches Royal in about 6–7 months; Hardcore about twice as fast.
        </p>
      </Paper>
      <Paper className="p-4 flex flex-col gap-1">
        <p className="font-semibold">Checks</p>
        <ul className="text-sm flex flex-col gap-1">
          {checks.map((c) => (
            <li key={c.text} className={c.ok === false ? "text-amber-700" : c.ok ? "text-green-700" : "text-slate-500"}>
              {c.ok === false ? "⚠" : c.ok ? "✓" : "ℹ"} {c.text}
            </li>
          ))}
        </ul>
      </Paper>
    </div>
  );
};

/** ADM-46 Achievements (DriftGame `ach_defs` key, Design or Admin edit; Ashish reviews). */
const Achievements = () => {
  const [stats, setStats] = useState<AchievementStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [defs, setDefs] = useState<AchDefsConfig | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    fetchAchievementStats()
      .then((res) => {
        setStats(res.data.data);
        setStatsError(null);
      })
      .catch((error) => {
        setStats(null);
        setStatsError(apiError(error));
      });
    fetchGameConfigKey<AchDefsConfig>("ach_defs")
      .then((res) => setDefs(res.data.data.active.payload))
      .catch(() => setDefs(null));
  }, [refresh]);

  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <div className="flex gap-2 justify-end">
        <Button component={Link} to="/economy" variant="outlined" size="small">Economy values</Button>
        <AuditLogButton size="small" />
      </div>
      <ConfigKeyEditor<AchDefsConfig>
        configKey="ach_defs"
        title="Achievements"
        intro="7 lifetime achievements × 5 tiers. Each tier grants one Player Title in its frame plus achievement RC. Thresholds are config; titles and the counting rules change only in the GDD. Changes apply at the next config fetch; tiers already earned stay earned."
        requireGddRef
        allowJson={false}
        renderForm={(props) => (
          <div className={FIT_TABLE}>
            <AchDefsForm {...props} tierRc={stats?.tier_rc ?? null} />
          </div>
        )}
        onSaved={() => setRefresh((n) => n + 1)}
      />
      <LivePanel stats={stats} statsError={statsError} defs={defs}
        onRetry={() => setRefresh((n) => n + 1)} />
    </div>
  );
};

export default Achievements;
