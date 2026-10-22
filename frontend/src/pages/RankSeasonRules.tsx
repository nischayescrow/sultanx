import { useEffect, useState } from "react";
import Paper from "@mui/material/Paper";
import api from "../lib/api";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import RankKeyForm from "../features/game-config/components/RankKeyForm";
import type { RankKeyConfig } from "../features/game-config/game-config.type";
import {
  PLAYER_RANK_OPTIONS,
  type RankLadderTier,
} from "../features/rank-config/rank-config.type";

type ActiveRankConfig = { version: number; ladder: RankLadderTier[] };

/** Fixed Arabic rank names (Localization R13–15; decision B1, 2026-10-22). */
const RANK_AR: Record<number, string> = {
  6: "سالك",
  5: "صقر",
  4: "فرسان",
  3: "أمير",
  2: "ملك",
  1: "سلطان",
};

const rankLabel = (rank: number) =>
  PLAYER_RANK_OPTIONS.find((option) => option.value === rank)?.label ?? String(rank);

/** Lowest rank first, with the cumulative RXP needed to enter each rank. */
const entries = (ladder: RankLadderTier[]) => {
  let total = 0;
  return [...ladder]
    .sort((a, b) => b.rank - a.rank)
    .map((tier) => {
      const entry = total;
      total += Math.max(1, tier.subTierCount) * tier.xpPerSubTier;
      return { tier, entry };
    });
};

/** The live RankXP ladder: shipped by DriftGame migrations, shown read-only. */
const RankLadder = () => {
  const [config, setConfig] = useState<ActiveRankConfig | null>(null);
  useEffect(() => {
    api
      .get<{ data: ActiveRankConfig }>("/admin/rank-config/active")
      .then((res) => setConfig(res.data.data))
      .catch(() => setConfig(null));
  }, []);
  if (!config) return null;
  return (
    <Paper className="p-4">
      <p className="font-semibold mb-1">Rank ladder (v{config.version}, read-only)</p>
      <p className="text-sm text-slate-500 mb-2">
        The ladder changes only with a game release (DriftGame migration).
      </p>
      <table className="text-sm">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1 pr-6">Rank</th>
            <th className="py-1 pr-6">Arabic</th>
            <th className="py-1 pr-6">Sub-tiers</th>
            <th className="py-1 pr-6">RXP per sub-tier</th>
            <th className="py-1">Entry RXP</th>
          </tr>
        </thead>
        <tbody>
          {entries(config.ladder).map(({ tier, entry }) => (
            <tr key={tier.rank} className="border-t border-slate-100">
              <td className="py-1 pr-6">{rankLabel(tier.rank)}</td>
              <td className="py-1 pr-6" dir="rtl">{RANK_AR[tier.rank] ?? ""}</td>
              <td className="py-1 pr-6">{tier.subTierCount || "—"}</td>
              <td className="py-1 pr-6">{tier.xpPerSubTier}</td>
              <td className="py-1">{entry.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Paper>
  );
};

/** ADM-43 Rank rules: soft reset and win-streak scope (DriftGame `rank` key, LEAD approves). */
const RankSeasonRules = () => (
  <div className="flex-1 flex flex-col gap-4 p-6">
    <ConfigKeyEditor<RankKeyConfig>
      configKey="rank"
      title="Rank rules"
      intro={
        <div className="flex flex-col gap-1">
          <span>
            Win-streak scope and the season soft reset. The ladder is shown read-only; RXP
            formulas change only in the GDD. Every change needs LEAD approval.
          </span>
          <span>
            Win streak resets on a loss, a quit or a new session. A draw keeps the streak (no
            reset, no extension). RXP bonus: 2 wins +5 · 3 +10 · 4 +15 · 5+ +20 (cap).
          </span>
        </div>
      }
      requireGddRef
      renderForm={(props) => <RankKeyForm {...props} />}
    />
    <RankLadder />
  </div>
);

export default RankSeasonRules;
