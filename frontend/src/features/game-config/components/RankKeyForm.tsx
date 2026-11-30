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
    "RXP in the start sub-tier = sub-tier size × carry %, rounded to the nearest 5. The new start rank is that season's floor. Admin edits only the carry %; the RXP is worked out and stored with it.",
  noLadder:
    "The rank ladder did not load, so the sub-tier size is unknown and the carry % cannot be edited.",
} as const;

/** Sub-tier size (RXP per sub-tier) of a config rank, from the live ladder; null when it is not loaded. */
export const subTierSize = (ladder: RankLadderTier[] | null, rank: RankName): number | null =>
  ladder?.find((tier) => tier.rank === RANK_NO[rank])?.xpPerSubTier ?? null;

/** Rank Algorithm #22: MROUND(sub-tier size × carry %, 5) (halves round up). */
export const mround5 = (n: number) => Math.round(n / 5) * 5;

/** The carry % a stored `xp` stands for (whole percent when it reproduces the stored xp). */
const carryOf = (xp: number, size: number) => {
  const exact = (xp / size) * 100;
  const whole = Math.round(exact);
  return mround5((size * whole) / 100) === xp ? whole : Math.round(exact * 10) / 10;
};

/** The board's Checks list for the rank key; sub-tier sizes come from the live ladder. */
export const rankChecks = (value: RankKeyConfig, ladder: RankLadderTier[] | null): ConfigCheck[] => {
  const notAbove = RANK_NAMES.every(
    (peak) => RANK_NAMES.indexOf(value.soft_reset[peak].rank) <= RANK_NAMES.indexOf(peak),
  );
  const subTierOk = RANK_NAMES.every((peak) => {
    const t = value.soft_reset[peak];
    return SINGLE_TIER.has(t.rank)
      ? t.sub_tier === null
      : t.sub_tier !== null && t.sub_tier >= 1 && t.sub_tier <= 3;
  });
  const xpOk = RANK_NAMES.every((peak) => {
    const t = value.soft_reset[peak];
    const size = subTierSize(ladder, t.rank);
    return t.xp % 5 === 0 && (size === null || t.xp <= size);
  });
  return [
    { ok: notAbove, text: "Start is never above the rank reached" },
    { ok: subTierOk, text: "Start sub-tier exists on the ladder" },
    { ok: xpOk, text: "RXP is a multiple of 5 inside the sub-tier" },
    { ok: null, text: "The leaderboard starts fresh for the new season (no past-season board)" },
    { ok: null, text: "Season trail granted from the highest rank reached, before the reset" },
  ];
};

/**
 * Rank season rules (Rank_Algorithm › Season Reset): where each peak rank
 * starts the next season, and what the RankXP win streak counts across.
 * Admin edits the start rank, sub-tier and carry %; the RXP in the start
 * sub-tier is read-only: MROUND(sub-tier size × carry %, 5), stored as `xp`
 * (decision: Ashish Q6, 2026-11-30).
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
      next.sub_tier = SINGLE_TIER.has(patch.rank) ? null : (next.sub_tier ?? 1);
      // A new start rank has another sub-tier size: keep the carry %, work out the RXP again.
      const oldSize = subTierSize(ladder, current.rank);
      const newSize = subTierSize(ladder, patch.rank);
      if (patch.xp === undefined && oldSize && newSize) {
        next.xp = mround5((newSize * ((current.xp / oldSize) * 100)) / 100);
      }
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
                    value={size ? carryOf(target.xp, size) : null}
                    disabled={disabled || !size} helper=" " width={100}
                    onChange={(next) => {
                      if (!size) return;
                      const carry = Math.min(100, Math.max(0, next ?? 0));
                      setTarget(peak, { xp: mround5((size * carry) / 100) });
                    }} />
                </td>
                <td className="py-2">
                  <TextField size="small" value={target.xp} sx={{ width: 100 }}
                    slotProps={{
                      input: { readOnly: true },
                      htmlInput: { "aria-label": `RXP in sub-tier for ${LABEL[peak]}` },
                    }}
                    helperText={size ? `of ${size}` : " "} />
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
