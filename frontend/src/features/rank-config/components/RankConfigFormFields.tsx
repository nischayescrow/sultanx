import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import {
  Controller,
  type Control,
  type FieldArrayWithId,
  type FieldErrors,
  type Path,
} from "react-hook-form";
import type { RankConfigFormType } from "../schemas/rank-config.schema";
import { PLAYER_RANK_OPTIONS } from "../rank-config.type";

type Props = {
  control: Control<RankConfigFormType>;
  errors: FieldErrors<RankConfigFormType>;
  disabled: boolean;
  ladderFields: FieldArrayWithId<RankConfigFormType, "ladder", "id">[];
  onAppendLadder: () => void;
  onRemoveLadder: (index: number) => void;
  duelEliteFields: FieldArrayWithId<
    RankConfigFormType,
    "driftDuel.eliteSingleDriftTiers",
    "id"
  >[];
  onAppendDuelElite: () => void;
  onRemoveDuelElite: (index: number) => void;
  duelSpeedFields: FieldArrayWithId<
    RankConfigFormType,
    "driftDuel.speedBonusTiers",
    "id"
  >[];
  onAppendDuelSpeed: () => void;
  onRemoveDuelSpeed: (index: number) => void;
  duelStreakFields: FieldArrayWithId<
    RankConfigFormType,
    "driftDuel.winStreakTiers",
    "id"
  >[];
  onAppendDuelStreak: () => void;
  onRemoveDuelStreak: (index: number) => void;
  elimPlacementFields: FieldArrayWithId<
    RankConfigFormType,
    "elimination.placementXp",
    "id"
  >[];
  onAppendElimPlacement: () => void;
  onRemoveElimPlacement: (index: number) => void;
  elimEliteFields: FieldArrayWithId<
    RankConfigFormType,
    "elimination.eliteSingleDriftTiers",
    "id"
  >[];
  onAppendElimElite: () => void;
  onRemoveElimElite: (index: number) => void;
  elimSpeedFields: FieldArrayWithId<
    RankConfigFormType,
    "elimination.speedBonusTiers",
    "id"
  >[];
  onAppendElimSpeed: () => void;
  onRemoveElimSpeed: (index: number) => void;
};

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <div className="border border-slate-200 rounded-md p-3 space-y-3">
    <p className="font-semibold text-slate-800">{title}</p>
    {children}
  </div>
);

const NumberField = ({
  name,
  label,
  control,
  error,
  disabled,
}: {
  name: Path<RankConfigFormType>;
  label: string;
  control: Control<RankConfigFormType>;
  error?: string;
  disabled: boolean;
}) => (
  <div>
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <TextField
          type="number"
          fullWidth
          size="small"
          label={label}
          variant="outlined"
          name={field.name}
          value={field.value ?? ""}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              field.onChange(undefined);
              return;
            }
            const num = Number(raw);
            field.onChange(Number.isNaN(num) ? undefined : num);
          }}
          disabled={disabled}
          inputProps={{ step: "any" }}
        />
      )}
    />
    <p className="min-h-5 text-sm text-red-600">{error || ""}</p>
  </div>
);

const RankSelect = ({
  name,
  label,
  control,
  error,
  disabled,
}: {
  name: Path<RankConfigFormType>;
  label: string;
  control: Control<RankConfigFormType>;
  error?: string;
  disabled: boolean;
}) => (
  <div>
    <Controller
      name={name}
      control={control}
      render={({ field }) => (
        <FormControl fullWidth size="small">
          <InputLabel id={`${String(name)}-label`}>{label}</InputLabel>
          <Select
            labelId={`${String(name)}-label`}
            label={label}
            value={field.value ?? ""}
            onChange={field.onChange}
            disabled={disabled}
          >
            {PLAYER_RANK_OPTIONS.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}
    />
    <p className="min-h-5 text-sm text-red-600">{error || ""}</p>
  </div>
);

const RankConfigFormFields = ({
  control,
  errors,
  disabled,
  ladderFields,
  onAppendLadder,
  onRemoveLadder,
  duelEliteFields,
  onAppendDuelElite,
  onRemoveDuelElite,
  duelSpeedFields,
  onAppendDuelSpeed,
  onRemoveDuelSpeed,
  duelStreakFields,
  onAppendDuelStreak,
  onRemoveDuelStreak,
  elimPlacementFields,
  onAppendElimPlacement,
  onRemoveElimPlacement,
  elimEliteFields,
  onAppendElimElite,
  onRemoveElimElite,
  elimSpeedFields,
  onAppendElimSpeed,
  onRemoveElimSpeed,
}: Props) => {
  return (
    <div className="w-[900px] max-w-[90vw] p-7 bg-white space-y-4 max-h-[70vh] overflow-y-auto">
      <Section title="General">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <NumberField
            name="version"
            label="Version"
            control={control}
            disabled={disabled}
            error={errors.version?.message}
          />
          <div>
            <Controller
              name="status"
              control={control}
              render={({ field }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="rank-config-status">Status</InputLabel>
                  <Select
                    labelId="rank-config-status"
                    label="Status"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={disabled}
                  >
                    <MenuItem value="active">Active</MenuItem>
                    <MenuItem value="inactive">Inactive</MenuItem>
                  </Select>
                </FormControl>
              )}
            />
            <p className="min-h-5 text-sm text-red-600">
              {errors.status?.message || ""}
            </p>
          </div>
        </div>
      </Section>

      <Section title="Ladder">
        {ladderFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-4 gap-3 items-start border-b border-slate-100 pb-3"
          >
            <RankSelect
              name={`ladder.${index}.rank`}
              label="Rank"
              control={control}
              disabled={disabled}
              error={errors.ladder?.[index]?.rank?.message}
            />
            <NumberField
              name={`ladder.${index}.subTierCount`}
              label="Sub-tier Count"
              control={control}
              disabled={disabled}
              error={errors.ladder?.[index]?.subTierCount?.message}
            />
            <NumberField
              name={`ladder.${index}.xpPerSubTier`}
              label="XP / Sub-tier"
              control={control}
              disabled={disabled}
              error={errors.ladder?.[index]?.xpPerSubTier?.message}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || ladderFields.length <= 1}
              onClick={() => onRemoveLadder(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendLadder}
        >
          Add Ladder Tier
        </Button>
      </Section>

      <Section title="Demotion (off: Rank_Algorithm rules 11–14, kept for old versions)">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <NumberField
            name="demotion.softLandingPercent"
            disabled
            label="Soft Landing %"
            control={control}
            error={errors.demotion?.softLandingPercent?.message}
          />
          <NumberField
            name="demotion.salikLandingXp"
            disabled
            label="Salik Landing XP"
            control={control}
            error={errors.demotion?.salikLandingXp?.message}
          />
          <NumberField
            name="demotion.shieldMatches"
            disabled
            label="Shield Matches"
            control={control}
            error={errors.demotion?.shieldMatches?.message}
          />
        </div>
      </Section>

      <Section title="Decay (off: Rank_Algorithm rule 15, kept for old versions)">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <NumberField
            name="decay.graceDays"
            disabled
            label="Grace Days"
            control={control}
            error={errors.decay?.graceDays?.message}
          />
          <NumberField
            name="decay.xpPerDay"
            disabled
            label="XP / Day"
            control={control}
            error={errors.decay?.xpPerDay?.message}
          />
          <NumberField
            name="decay.floorXp"
            disabled
            label="Floor XP"
            control={control}
            error={errors.decay?.floorXp?.message}
          />
          <RankSelect
            name="decay.appliesToRank"
            disabled
            label="Applies To Rank"
            control={control}
            error={errors.decay?.appliesToRank?.message}
          />
        </div>
      </Section>

      <Section title="Low-rank cushion (Salik and Saqr, Rank_Algorithm rule 5)">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <NumberField
            name="lowRankCushion.duelLossBaseXp"
            label="Drift Duel loss base XP"
            control={control}
            disabled={disabled}
            error={errors.lowRankCushion?.duelLossBaseXp?.message}
          />
        </div>
      </Section>

      <Section title="Drift Duel XP">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              ["driftDuel.winBaseXp", "Win Base XP"],
              ["driftDuel.lossBaseXp", "Loss Base XP"],
              ["driftDuel.drawBaseXp", "Draw Base XP"],
              ["driftDuel.winVs2PlusHigherMult", "Win vs 2+ Higher Mult"],
              ["driftDuel.winVs1HigherMult", "Win vs 1 Higher Mult"],
              ["driftDuel.sameRankMult", "Same Rank Mult"],
              ["driftDuel.lossVs1LowerMult", "Loss vs 1 Lower Mult"],
              ["driftDuel.lossVs2PlusLowerMult", "Loss vs 2+ Lower Mult"],
              ["driftDuel.lossVs1HigherMult", "Loss vs 1 Higher Mult"],
              ["driftDuel.lossVs2PlusHigherMult", "Loss vs 2+ Higher Mult"],
              ["driftDuel.winVs1LowerMult", "Win vs 1 Lower Mult"],
              ["driftDuel.winVs2PlusLowerMult", "Win vs 2+ Lower Mult"],
              ["driftDuel.dpDominanceMinRatio", "DP Dominance Min Ratio"],
              ["driftDuel.dpDominanceXp", "DP Dominance XP"],
              ["driftDuel.dpEdgeMinRatio", "DP Edge Min Ratio"],
              ["driftDuel.dpEdgeXp", "DP Edge XP"],
              ["driftDuel.dpMatchedMinRatio", "DP Matched Min Ratio"],
              ["driftDuel.dpMatchedXp", "DP Matched XP"],
              ["driftDuel.dpBehindMinRatio", "DP Behind Min Ratio"],
              ["driftDuel.dpBehindXp", "DP Behind XP"],
              ["driftDuel.dpDominatedXp", "DP Dominated XP"],
              ["driftDuel.quitPenaltyXp", "Quit Penalty XP"],
              ["driftDuel.disconnectPenaltyXp", "Disconnect Penalty XP"],
              ["driftDuel.disconnectGraceSeconds", "Disconnect Grace Sec"],
            ] as const
          ).map(([name, label]) => (
            <NumberField
              key={name}
              name={name}
              label={label}
              control={control}
              disabled={disabled}
            />
          ))}
        </div>

        <p className="text-sm font-medium mt-2">Elite Single Drift Tiers</p>
        {duelEliteFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
          >
            <NumberField
              name={`driftDuel.eliteSingleDriftTiers.${index}.minScore`}
              label="Min Score"
              control={control}
              disabled={disabled}
            />
            <NumberField
              name={`driftDuel.eliteSingleDriftTiers.${index}.xp`}
              label="XP"
              control={control}
              disabled={disabled}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || duelEliteFields.length <= 1}
              onClick={() => onRemoveDuelElite(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendDuelElite}
        >
          Add Elite Tier
        </Button>

        <p className="text-sm font-medium mt-2">Speed Bonus Tiers</p>
        {duelSpeedFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
          >
            <NumberField
              name={`driftDuel.speedBonusTiers.${index}.minKmh`}
              label="Min km/h"
              control={control}
              disabled={disabled}
            />
            <NumberField
              name={`driftDuel.speedBonusTiers.${index}.xp`}
              label="XP"
              control={control}
              disabled={disabled}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || duelSpeedFields.length <= 1}
              onClick={() => onRemoveDuelSpeed(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendDuelSpeed}
        >
          Add Speed Tier
        </Button>

        <p className="text-sm font-medium mt-2">Win Streak Tiers</p>
        {duelStreakFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
          >
            <NumberField
              name={`driftDuel.winStreakTiers.${index}.minWins`}
              label="Min Wins"
              control={control}
              disabled={disabled}
            />
            <NumberField
              name={`driftDuel.winStreakTiers.${index}.xp`}
              label="XP"
              control={control}
              disabled={disabled}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || duelStreakFields.length <= 1}
              onClick={() => onRemoveDuelStreak(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendDuelStreak}
        >
          Add Streak Tier
        </Button>
      </Section>

      <Section title="Elimination XP">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              ["elimination.lastPlaceXp", "Last Place XP"],
              ["elimination.dpTop25Xp", "DP Top 25% XP"],
              ["elimination.dpTop50Xp", "DP Top 50% XP"],
              ["elimination.dpBottom50Xp", "DP Bottom 50% XP"],
              ["elimination.dpBottom25Xp", "DP Bottom 25% XP"],
              ["elimination.final3SurvivalXp", "Final 3 Survival XP"],
              ["elimination.outlastHigherRankXp", "Outlast Higher Rank XP"],
              [
                "elimination.outlastHigherRankMaxXp",
                "Outlast Higher Rank Max XP",
              ],
              ["elimination.outlastSameRankXp", "Outlast Same Rank XP"],
              ["elimination.outlastSameRankMaxXp", "Outlast Same Rank Max XP"],
              ["elimination.quitPreFinal3Xp", "Quit Pre Final 3 XP"],
              ["elimination.quitPostFinal3Xp", "Quit Post Final 3 XP"],
              ["elimination.disconnectPenaltyXp", "Disconnect Penalty XP"],
              ["elimination.disconnectGraceSeconds", "Disconnect Grace Sec"],
            ] as const
          ).map(([name, label]) => (
            <NumberField
              key={name}
              name={name}
              label={label}
              control={control}
              disabled={disabled}
            />
          ))}
        </div>

        <p className="text-sm font-medium mt-2">Placement XP</p>
        {elimPlacementFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
          >
            <NumberField
              name={`elimination.placementXp.${index}.place`}
              label="Place"
              control={control}
              disabled={disabled}
            />
            <NumberField
              name={`elimination.placementXp.${index}.xp`}
              label="XP"
              control={control}
              disabled={disabled}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || elimPlacementFields.length <= 1}
              onClick={() => onRemoveElimPlacement(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendElimPlacement}
        >
          Add Placement
        </Button>

        <p className="text-sm font-medium mt-2">Elite Single Drift Tiers</p>
        {elimEliteFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
          >
            <NumberField
              name={`elimination.eliteSingleDriftTiers.${index}.minScore`}
              label="Min Score"
              control={control}
              disabled={disabled}
            />
            <NumberField
              name={`elimination.eliteSingleDriftTiers.${index}.xp`}
              label="XP"
              control={control}
              disabled={disabled}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || elimEliteFields.length <= 1}
              onClick={() => onRemoveElimElite(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendElimElite}
        >
          Add Elite Tier
        </Button>

        <p className="text-sm font-medium mt-2">Speed Bonus Tiers</p>
        {elimSpeedFields.map((item, index) => (
          <div
            key={item.id}
            className="grid grid-cols-1 md:grid-cols-3 gap-3 items-start"
          >
            <NumberField
              name={`elimination.speedBonusTiers.${index}.minKmh`}
              label="Min km/h"
              control={control}
              disabled={disabled}
            />
            <NumberField
              name={`elimination.speedBonusTiers.${index}.xp`}
              label="XP"
              control={control}
              disabled={disabled}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || elimSpeedFields.length <= 1}
              onClick={() => onRemoveElimSpeed(index)}
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outlined"
          size="small"
          disabled={disabled}
          onClick={onAppendElimSpeed}
        >
          Add Speed Tier
        </Button>
      </Section>

      <Section title="Input Caps">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <NumberField
            name="inputCaps.maxDriftScore"
            label="Max Drift Score"
            control={control}
            disabled={disabled}
            error={errors.inputCaps?.maxDriftScore?.message}
          />
          <NumberField
            name="inputCaps.maxHighestSingleDriftScore"
            label="Max Highest Single Drift"
            control={control}
            disabled={disabled}
            error={errors.inputCaps?.maxHighestSingleDriftScore?.message}
          />
          <NumberField
            name="inputCaps.maxSpeedKmh"
            label="Max Speed km/h"
            control={control}
            disabled={disabled}
            error={errors.inputCaps?.maxSpeedKmh?.message}
          />
        </div>
      </Section>
    </div>
  );
};

export default RankConfigFormFields;
