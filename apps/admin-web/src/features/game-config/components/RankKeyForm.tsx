import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import { RANK_NAMES, type RankKeyConfig, type RankName } from "../game-config.type";
import { PlayerRankNo, type RankLadderTier } from "../../rank-config/rank-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import type { ConfigCheck } from "./ReviewPanels";
import { NumberField } from "./fields";

const LABEL: Record<RankName, string> = {
  salik: "Salik",
  saqr: "Saqr",
  fursan: "Fursan",
  ameer: "Ameer",
  malik: "Malik",
  sultan_x: "Sultan X",
};
const SINGLE_TIER = new Set<RankName>(["salik", "sultan_x"]);

/** Game rank number (`PlayerRankNo`) of each config rank name. */
const RANK_NO: Record<RankName, number> = {
  sultan_x: PlayerRankNo.SULTAN_X,
  malik: PlayerRankNo.MALIK,
  ameer: PlayerRankNo.AMEER,
  fursan: PlayerRankNo.FURSAN,
  saqr: PlayerRankNo.SAQR,
  salik: PlayerRankNo.SALIK,
};

/** Board copy (ADM-43). */
export const RANK_COPY = {
  streakHint:
    "GDD: Session. A session ends on a cold app start or after 30 minutes in the background (Game Modes #29).",
  resetsOn: "Loss, quit or a new session",
  draw: "Keeps the streak · no reset, no extension",
  bonus: "2 wins +5 · 3 +10 · 4 +15 · 5+ +20 (cap)",
  softResetNote:
    "RXP in the start sub-tier = sub-tier size × carry %, rounded to the nearest 5 and kept below the sub-tier size. The sub-tier size comes from the live rank ladder. Salik has no sub-tiers and starts at 0. The new start rank is that season's floor. Admin edits only the carry %; the game works out the RXP.",
  noLadder: "The rank ladder did not load, so the RXP cannot be shown. The carry % can still be edited.",
} as const;

/**
 * Sub-tier size (RXP) of a config rank on the live rank ladder, the one the
 * game resets on (Maulik §103 #1); null while the ladder is not loaded.
 */
const subTierSize = (ladder: RankLadderTier[] | null, rank: RankName): number | null =>
  ladder?.find((tier) => tier.rank === RANK_NO[rank])?.xpPerSubTier ?? null;

/** Rank Algorithm #22: MROUND(x, 5), halves round up (562.5 → 565), as the game. */
const mround5 = (n: number) => Math.floor(n / 5 + 0.5) * 5;

/**
 * Start RXP for one row, as the game (`softResetXp`): kept below the sub-tier
 * size; Salik (no sub-tiers) starts at 0. Read-only; only the carry % is stored.
 */
const softResetXp = (carryPct: number, rank: RankName, size: number | null) => {
  if (rank === "salik") return 0;
  if (size == null) return null;
  return Math.min(mround5((size * carryPct) / 100), Math.max(0, Math.ceil(size / 5) * 5 - 5));
};

/** The board's Checks list for the rank key. */
export const rankChecks = (value: RankKeyConfig): ConfigCheck[] => {
  const notAbove = RANK_NAMES.every(
    (peak) => RANK_NAMES.indexOf(value.soft_reset[peak].rank) <= RANK_NAMES.indexOf(peak),
  );
  const subTierOk = RANK_NAMES.every((peak) => {
    const t = value.soft_reset[peak];
    return SINGLE_TIER.has(t.rank)
      ? t.sub_tier === null
      : t.sub_tier !== null && t.sub_tier >= 1 && t.sub_tier <= 3;
  });
  const carryOk = RANK_NAMES.every((peak) => {
    const c = value.soft_reset[peak].carry_pct;
    return Number.isInteger(c) && c >= 0 && c <= 100;
  });
  return [
    { ok: notAbove, text: "Start is never above the rank reached" },
    { ok: subTierOk, text: "Start sub-tier exists on the ladder" },
    { ok: carryOk, text: "Carry % is a whole number from 0 to 100" },
    { ok: null, text: "The leaderboard starts fresh for the new season (no past-season board)" },
    { ok: null, text: "Season trail granted from the highest rank reached, before the reset" },
  ];
};

/**
 * Rank season rules (Rank_Algorithm › Season Reset): where each peak rank
 * starts the next season, and what the RankXP win streak counts across.
 * Admin edits the start rank, sub-tier and carry %; the RXP in the start
 * sub-tier is read-only: MROUND(live sub-tier size × carry %, 5); only
 * `carry_pct` is stored (BF34b NEW-10, Ashish 2026-11-30 #6, Maulik §103 #1).
 */
const RankKeyForm = ({
  value,
  onChange,
  disabled,
  ladder,
}: ConfigFormProps<RankKeyConfig> & { ladder: RankLadderTier[] | null }) => {
  const setTarget = (peak: RankName, patch: Partial<RankKeyConfig["soft_reset"][RankName]>) => {
    const current = value.soft_reset[peak];
    const next = { ...current, ...patch };
    if (patch.rank) {
      // A new start rank keeps the carry %; the game works out the RXP on its sub-tier size.
      next.sub_tier = SINGLE_TIER.has(patch.rank) ? null : (next.sub_tier ?? 1);
    }
    onChange({ ...value, soft_reset: { ...value.soft_reset, [peak]: next } });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="font-semibold">Win streak</p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-500">Streak scope</span>
          <ToggleButtonGroup exclusive size="small" value={value.streak_scope} disabled={disabled}
            onChange={(_event, next: RankKeyConfig["streak_scope"] | null) => {
              if (next) onChange({ ...value, streak_scope: next });
            }}>
            <ToggleButton value="session">Session</ToggleButton>
            <ToggleButton value="season">Season</ToggleButton>
          </ToggleButtonGroup>
          <span className="text-sm text-slate-500">{RANK_COPY.streakHint}</span>
        </div>
        <div className="text-sm grid grid-cols-[8rem_1fr] gap-x-4 gap-y-1">
          <span className="text-slate-500">Resets on</span>
          <span>{RANK_COPY.resetsOn}</span>
          <span className="text-slate-500">Draw</span>
          <span>{RANK_COPY.draw}</span>
          <span className="text-slate-500">RXP bonus</span>
          <span>{RANK_COPY.bonus}</span>
        </div>
      </div>

      <p className="font-semibold">Soft reset at season end</p>
      {!ladder && <p className="text-sm text-amber-700">{RANK_COPY.noLadder}</p>}
      <table className="text-sm w-full max-w-3xl">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1">Rank at season end</th>
            <th className="py-1">Starts new season at</th>
            <th className="py-1">Sub-tier</th>
            <th className="py-1">Carry %</th>
            <th className="py-1">RXP in sub-tier</th>
          </tr>
        </thead>
        <tbody>
          {[...RANK_NAMES].reverse().map((peak) => {
            const target = value.soft_reset[peak];
            const allowed = RANK_NAMES.slice(0, RANK_NAMES.indexOf(peak) + 1);
            const size = subTierSize(ladder, target.rank);
            const rxp = softResetXp(target.carry_pct, target.rank, size);
            return (
              <tr key={peak} className="border-t border-slate-100">
                <td className="py-2 font-semibold">{LABEL[peak]}</td>
                <td className="py-2">
                  <TextField select size="small" value={target.rank} disabled={disabled} sx={{ width: 150 }}
                    onChange={(event) => setTarget(peak, { rank: event.target.value as RankName })}>
                    {allowed.map((rank) => (
                      <MenuItem key={rank} value={rank}>{LABEL[rank]}</MenuItem>
                    ))}
                  </TextField>
                </td>
                <td className="py-2">
                  {SINGLE_TIER.has(target.rank) ? (
                    <span className="text-slate-500">—</span>
                  ) : (
                    <TextField select size="small" value={target.sub_tier ?? 1} disabled={disabled}
                      sx={{ width: 90 }}
                      onChange={(event) => setTarget(peak, { sub_tier: Number(event.target.value) })}>
                      <MenuItem value={1}>I</MenuItem>
                      <MenuItem value={2}>II</MenuItem>
                      <MenuItem value={3}>III</MenuItem>
                    </TextField>
                  )}
                </td>
                <td className="py-2">
                  <NumberField label="" min={0} max={100} step={1}
                    value={target.carry_pct}
                    disabled={disabled || target.rank === "salik"} helper=" " width={100}
                    onChange={(next) =>
                      setTarget(peak, { carry_pct: Math.min(100, Math.max(0, Math.round(next ?? 0))) })
                    } />
                </td>
                <td className="py-2">
                  <TextField size="small" value={rxp ?? "—"} sx={{ width: 100 }}
                    slotProps={{
                      input: { readOnly: true },
                      htmlInput: { "aria-label": `RXP in sub-tier for ${LABEL[peak]}` },
                    }}
                    helperText={target.rank === "salik" ? "no sub-tiers" : size != null ? `of ${size}` : " "} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-sm text-slate-500">{RANK_COPY.softResetNote}</p>
    </div>
  );
};

export default RankKeyForm;
