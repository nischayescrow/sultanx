import { ROLE_LABEL } from "../lib/access/role-labels";
import { useEffect, useState } from "react";
import Paper from "@mui/material/Paper";
import { Link } from "react-router-dom";
import api from "../lib/api";
import { fetchGameConfigKey } from "../features/game-config/services/game-config.service";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import HeaderLinks from "../features/game-config/components/HeaderLinks";
import RankKeyForm, { rankChecks } from "../features/game-config/components/RankKeyForm";
import type {
  EconomyConfig,
  RankKeyConfig,
} from "../features/game-config/game-config.type";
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

/** The live RankXP ladder (shared by the soft-reset form, its checks and the ladder table). */
const useActiveRankConfig = () => {
  const [config, setConfig] = useState<ActiveRankConfig | null>(null);
  useEffect(() => {
    api
      .get<{ data: ActiveRankConfig }>("/admin/rank-config/active")
      .then((res) => setConfig(res.data.data))
      .catch(() => setConfig(null));
  }, []);
  return config;
};

/** The live RankXP ladder: shipped by DriftGame migrations, shown read-only. */
const RankLadder = ({ config }: { config: ActiveRankConfig | null }) => {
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
              <td className="py-1 pr-6">{tier.subTierCount > 1 ? "I · II · III" : "Single tier"}</td>
              <td className="py-1 pr-6">{tier.xpPerSubTier}</td>
              <td className="py-1">{entry.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Paper>
  );
};

/** Rank-up item per full rank (Rank Rewards › Rewards sheet; GDD ids). */
const RANK_UP_ITEMS = [
  ["Saqr", "NFR-013", "Saqr Wing Name Frame"],
  ["Fursan", "PDC-010", "Fursan Crest Plate Deco"],
  ["Ameer", "DEC-041", "Ameer's Royal Seal Decal (on the car)"],
  ["Malik", "PFR-017", "Malik Crown Photo Frame"],
  ["Sultan X", "TTL-013", "“Sultan X” title (own animated frame)"],
] as const;

/**
 * Rank rewards (Rank Rewards R1–R5), read-only here: promotion RC is an
 * Economy value (ADM-42), trail IDs are set per season (ADM-41), the items
 * are GDD ids.
 */
const RankRewards = () => {
  const [promotionRc, setPromotionRc] = useState<number | null>(null);
  useEffect(() => {
    fetchGameConfigKey<EconomyConfig>("economy")
      .then((res) => setPromotionRc(res.data.data.active.payload.rank_promotion_rc ?? null))
      .catch(() => setPromotionRc(null));
  }, []);
  return (
    <Paper className="p-4 flex flex-col gap-2">
      <p className="font-semibold">Rank rewards (read-only)</p>
      <div className="text-sm flex flex-col gap-1">
        <span>
          Promotion RC: <b>{promotionRc ?? "—"} RC</b> on every full-rank promotion, every season,
          re-climbs after the soft reset included. Same value as{" "}
          <Link className="text-blue-700 underline" to="/economy">Economy values</Link> (ADM-42).
        </span>
        <span>Rank-up items: first promotion ever only · never re-granted</span>
        <span>
          Season-end Drift Trail: that season&apos;s trail in the tint of the highest rank reached
          · Saqr and above · Salik none
        </span>
        <span>
          Trail IDs:{" "}
          <Link className="text-blue-700 underline" to="/season-calendar">set per season</Link>{" "}
          · 1 base (Sultan X) + 4 tints
        </span>
        <span className="text-slate-500">Rank rewards are never sold and never in a Battle Pass.</span>
      </div>
      <table className="text-sm">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1 pr-6">Rank</th>
            <th className="py-1 pr-6">Item ID</th>
            <th className="py-1">Item</th>
          </tr>
        </thead>
        <tbody>
          {RANK_UP_ITEMS.map(([rank, id, item]) => (
            <tr key={id} className="border-t border-slate-100">
              <td className="py-1 pr-6">{rank}</td>
              <td className="py-1 pr-6 font-mono">{id}</td>
              <td className="py-1">{item}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Paper>
  );
};

/**
 * ADM-43 Rank rules (DriftGame `rank` key, LEAD approves). Only the soft-reset
 * carry % is editable (Ashish §84), so there is no JSON mode.
 */
const RankSeasonRules = () => {
  const config = useActiveRankConfig();
  const ladder = config?.ladder ?? null;
  return (
    <div className="flex-1 flex flex-col gap-4 p-6">
      <HeaderLinks links={["season", "audit"]} />
      <ConfigKeyEditor<RankKeyConfig>
        configKey="rank"
        title="Rank rules"
        intro="Win-streak scope, rank rewards and the season soft reset. The ladder is shown read-only; RXP formulas change only in the GDD. Every change needs LEAD approval."
        requireGddRef
        allowJson={false}
        checks={(value) => rankChecks(value)}
        review={{
          applies: "Next season end · never mid-season",
          whoEdits: "Design or Admin",
          review: ROLE_LABEL.design,
        }}
        renderForm={(props) => <RankKeyForm {...props} ladder={ladder} />}
      />
      <RankRewards />
      <RankLadder config={config} />
    </div>
  );
};

export default RankSeasonRules;
