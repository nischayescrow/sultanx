import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { TRAIL_TINTS, type SeasonTrailsConfig, type TrailTint } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";

const TINT_LABEL: Record<TrailTint, string> = {
  saqr: "Saqr tint",
  fursan: "Fursan tint",
  ameer: "Ameer tint",
  malik: "Malik tint",
  sultan_x: "Sultan X (base)",
};

const TRAIL_ID = /^TRL-\d{3}$/;

/**
 * ADM-41 Season Drift Trail IDs (`season_trails` key, LIVE_OPS and ADMIN
 * edit; Rank Rewards R4): 1 base (Sultan X) + 4 tints per season, new IDs
 * every season. DriftGame refuses a reused id and changes to a season whose
 * trails were already granted.
 */
const SeasonTrailsForm = ({ value, onChange, disabled }: ConfigFormProps<SeasonTrailsConfig>) => {
  const seasons = value.seasons;
  const update = (i: number, next: SeasonTrailsConfig["seasons"][number]) =>
    onChange({ seasons: seasons.map((s, j) => (j === i ? next : s)) });
  const nextId = seasons.reduce((max, s) => Math.max(max, s.season_id), 0) + 1;

  return (
    <div className="flex flex-col gap-3">
      {seasons.length === 0 && (
        <p className="text-sm text-slate-500">No season has trail IDs yet.</p>
      )}
      {seasons.map((season, i) => (
        <div key={i} className="flex flex-wrap items-start gap-3 border-t border-slate-100 pt-3">
          <NumberField label="Season" min={1} max={999} value={season.season_id}
            disabled={disabled} width={110}
            onChange={(next) => update(i, { ...season, season_id: next ?? 1 })} />
          {TRAIL_TINTS.map((tint) => {
            const id = season.trails[tint];
            return (
              <TextField key={tint} size="small" label={TINT_LABEL[tint]} value={id}
                disabled={disabled} sx={{ width: 160 }}
                error={id !== "" && !TRAIL_ID.test(id)}
                helperText={id !== "" && !TRAIL_ID.test(id) ? "TRL-###" : " "}
                slotProps={{ inputLabel: { shrink: true } }}
                onChange={(event) =>
                  update(i, {
                    ...season,
                    trails: { ...season.trails, [tint]: event.target.value.trim().toUpperCase() },
                  })
                } />
            );
          })}
          {!disabled && (
            <Button color="error" onClick={() => onChange({ seasons: seasons.filter((_, j) => j !== i) })}>
              Remove
            </Button>
          )}
        </div>
      ))}
      {!disabled && (
        <div>
          <Button variant="outlined"
            onClick={() =>
              onChange({
                seasons: [
                  ...seasons,
                  {
                    season_id: nextId,
                    trails: { saqr: "", fursan: "", ameer: "", malik: "", sultan_x: "" },
                  },
                ],
              })
            }>
            Add season trails · Season {nextId}
          </Button>
        </div>
      )}
      <p className="text-sm text-slate-500">
        Granted at season end by the highest rank reached (Saqr and above; Salik none). Set the
        IDs before the season ends; a season whose trails were granted is locked. Rank rewards
        are never sold and never in a Battle Pass.
      </p>
    </div>
  );
};

export default SeasonTrailsForm;
