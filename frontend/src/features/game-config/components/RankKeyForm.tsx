import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { RANK_NAMES, type RankKeyConfig, type RankName } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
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

/**
 * Rank season rules (Rank_Algorithm › Season Reset): where each peak rank
 * starts the next season, and what the RankXP win streak counts across.
 */
const RankKeyForm = ({ value, onChange, disabled }: ConfigFormProps<RankKeyConfig>) => {
  const setTarget = (peak: RankName, patch: Partial<RankKeyConfig["soft_reset"][RankName]>) => {
    const next = { ...value.soft_reset[peak], ...patch };
    if (patch.rank) next.sub_tier = SINGLE_TIER.has(patch.rank) ? null : (next.sub_tier ?? 1);
    onChange({ ...value, soft_reset: { ...value.soft_reset, [peak]: next } });
  };

  return (
    <div className="flex flex-col gap-4">
      <TextField select size="small" label="Win streak counts across" value={value.streak_scope}
        disabled={disabled} sx={{ width: 260 }}
        onChange={(event) =>
          onChange({ ...value, streak_scope: event.target.value as RankKeyConfig["streak_scope"] })}>
        <MenuItem value="season">The whole season</MenuItem>
        <MenuItem value="session">One play session</MenuItem>
      </TextField>

      <table className="text-sm w-full max-w-3xl">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1">Last season peak</th>
            <th className="py-1">Starts at rank</th>
            <th className="py-1">Sub-tier</th>
            <th className="py-1">RankXP</th>
          </tr>
        </thead>
        <tbody>
          {[...RANK_NAMES].reverse().map((peak) => {
            const target = value.soft_reset[peak];
            const allowed = RANK_NAMES.slice(0, RANK_NAMES.indexOf(peak) + 1);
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
                  <NumberField label="" min={0} max={5000} value={target.xp} disabled={disabled}
                    helper=" " width={120} onChange={(next) => setTarget(peak, { xp: next ?? 0 })} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default RankKeyForm;
