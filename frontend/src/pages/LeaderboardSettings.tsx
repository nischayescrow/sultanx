import { useEffect, useState, type ReactNode } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import { MdCheck, MdInfoOutline, MdLockOutline } from "react-icons/md";
import type { RootState } from "../store/store";
import { canAccess } from "../lib/access/permissions";
import { fetchLeaderboardSettings } from "../features/game-config/services/game-config.service";
import { DEFAULT_ART_INFO } from "../features/item-catalog/item-catalog.type";
import {
  CHECKS,
  RANK_NAMES,
  TELEMETRY,
  type LeaderboardSettings as Settings,
} from "../features/leaderboard-settings/leaderboard-settings.type";

const Label = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
    {children}
  </p>
);

/** One read-only value with its label and note (nothing here is editable, A4). */
const Value = ({ label, value, note }: { label: string; value: ReactNode; note?: string }) => (
  <div>
    <Label>{label}</Label>
    <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 font-semibold">
      {value}
    </div>
    {note && <p className="text-sm text-slate-600 mt-1">{note}</p>}
  </div>
);

const n = (v: number | undefined) => (v === undefined ? "…" : v.toLocaleString("en-US"));

/** ADM-50 Leaderboard settings: view-only board rules from the game (Leaderboards GDD). */
const LeaderboardSettings = () => {
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [s, setS] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetchLeaderboardSettings()
      .then((res) => setS(res.data.data))
      .catch(() => setFailed(true));
  }, []);

  const statRefresh = s ? `Every ${s.stats.refresh_s / 60} min` : "…";
  const boards: { name: string; by: string; who: string; refresh: string }[] = [
    {
      name: "Seasonal",
      by: "Rank XP",
      who: `Captains with ${n(s?.seasonal.min_matches)} or more ranked matches this season`,
      refresh: `Every ranked match end · screen refreshes every ${n(s?.seasonal.refresh_s)} s`,
    },
    {
      name: "Friends",
      by: "Rank XP",
      who: `You and your accepted friends · "Qualifying" badge before ${n(s?.seasonal.min_matches)} matches`,
      refresh: "Live",
    },
    {
      name: "Crew",
      by: `Average current-season RXP of qualified members (${n(s?.seasonal.min_matches)}+ ranked matches)`,
      who: `Crews with ${n(s?.crew.min_members)} or more qualified members · Seasonal only`,
      refresh: "Every ranked match end",
    },
    {
      name: "Drift Duel stats",
      by: "High Score · Longest Drift · Longest Win Streak",
      who: `Ranked Drift Duel matches only · ${n(s?.stats.min_matches)} or more match`,
      refresh: statRefresh,
    },
    {
      name: "Elimination stats",
      by: "High Score · Longest Drift · Longest Win Streak",
      who: `Ranked Elimination matches only · ${n(s?.stats.min_matches)} or more match`,
      refresh: statRefresh,
    },
  ];
  const ladder = s?.thresholds
    .map((t) => `${RANK_NAMES[t.rank] ?? t.rank} ${n(t.rxp)}`)
    .join(" · ");

  return (
    <div className="flex-1 flex flex-col p-6 gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Design config · Leaderboard
          </p>
          <p className="text-2xl font-bold">Leaderboard settings</p>
          <p className="text-slate-600">
            Read-only views of Rank XP and match stats. No rewards and no new currency.
            View-only: values come from the GDD and change only through a GDD design change.
          </p>
        </div>
        <div className="flex gap-2">
          <Button component={Link} to="/rank-season-rules" variant="outlined">
            Rank rules
          </Button>
          {canAccess(role, "audit") && (
            <Button component={Link} to="/audit" variant="outlined">
              Audit log
            </Button>
          )}
        </div>
      </div>

      {failed && <Alert severity="error">Could not load the leaderboard settings from the game.</Alert>}

      <Paper className="p-4">
        <Label>Boards</Label>
        <table className="w-full text-sm mt-2">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1.5">Board</th>
              <th className="py-1.5">Ranked by</th>
              <th className="py-1.5">Who appears</th>
              <th className="py-1.5">Refresh</th>
              <th className="py-1.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {boards.map((b) => (
              <tr key={b.name} className="border-t border-slate-100">
                <td className="py-2 pr-3 font-semibold">{b.name}</td>
                <td className="py-2 pr-3">{b.by}</td>
                <td className="py-2 pr-3">{b.who}</td>
                <td className="py-2 pr-3">{b.refresh}</td>
                <td className="py-2">
                  <Chip size="small" color="success" variant="outlined" label="Live" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-slate-600 mt-3">
          Seasonal and Friends are ranked by cumulative ladder RXP: {ladder ?? "…"}, uncapped above.
        </p>
      </Paper>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr] items-start">
        <div className="flex flex-col gap-6">
          <Paper className="p-4">
            <Label>Who appears and what players see</Label>
            <div className="grid gap-4 md:grid-cols-2 mt-2">
              <Value
                label="Ranked matches to qualify"
                value={n(s?.seasonal.min_matches)}
                note={'Before this, a Captain is hidden on Seasonal and shows "Qualifying" on Friends.'}
              />
              <Value
                label="Top list size"
                value={n(s?.seasonal.top)}
                note={`Plus a pinned row for you, with ${n(s?.seasonal.window)} Captains above and below.`}
              />
              <Value
                label="Rows around you"
                value={n(s?.seasonal.window)}
                note="Above and below your position."
              />
              <Value
                label="Top X% shown from"
                value={n(s?.seasonal.percent_min_qualified)}
                note="Qualified Captains. X = position ÷ qualified Captains × 100, rounded up, never below 1%."
              />
              <Value
                label="Rows with no photo show the default photo / frame"
                value={`${DEFAULT_ART_INFO.profile_100.name} · ${DEFAULT_ART_INFO.frame_01.name}`}
                note="Leaderboards #36. Set in ADM-15 › Defaults."
              />
            </div>
          </Paper>

          <Paper className="p-4">
            <Label>Refresh and data kept</Label>
            <div className="grid gap-4 md:grid-cols-2 mt-2">
              <Value
                label="Screen refresh (s)"
                value={n(s?.seasonal.refresh_s)}
                note="Your own row updates at once."
              />
              <Value
                label="Stat boards refresh (s)"
                value={n(s?.stats.refresh_s)}
                note={s ? `Every ${s.stats.refresh_s / 60} minutes.` : undefined}
              />
              <Value
                label="Telemetry kept for top"
                value={n(TELEMETRY.top)}
                note={`Full input and physics data for the Top ${TELEMETRY.top}.`}
              />
              <Value label="Telemetry kept (days, minimum)" value={n(TELEMETRY.days_min)} />
            </div>
          </Paper>
        </div>

        <div className="flex flex-col gap-6">
          <Paper className="p-4">
            <Label>Checks</Label>
            <ul className="text-sm mt-2 flex flex-col gap-2">
              {CHECKS.map((c) => (
                <li key={c.text} className="flex gap-2">
                  {c.ok ? (
                    <MdCheck className="text-green-600 shrink-0 mt-0.5" />
                  ) : (
                    <MdInfoOutline className="text-sky-600 shrink-0 mt-0.5" />
                  )}
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
          </Paper>
          <Paper className="p-4 flex gap-2 text-sm">
            <MdLockOutline className="text-amber-600 shrink-0 mt-0.5" />
            <span>
              Not here: scores, positions and removing a Captain. Scores come from the server only;
              flags and bans go through Anti-cheat review. The GDD has no score flagging, hiding or
              review on leaderboards.
            </span>
          </Paper>
          <Paper className="p-4 flex gap-2 text-sm">
            <MdInfoOutline className="text-sky-600 shrink-0 mt-0.5" />
            <span>
              View-only. Thresholds come from Rank rules and the Leaderboards GDD; nothing here can be
              edited. Rows show position, rank badge and name; only a Captain&apos;s own row shows RXP (no
              toggle).
            </span>
          </Paper>
        </div>
      </div>
    </div>
  );
};

export default LeaderboardSettings;
