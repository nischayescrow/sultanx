import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import {
  Controller,
  type Control,
  type FieldArrayWithId,
  type FieldErrors,
  type Path,
} from "react-hook-form";
import type { ScoreConfigFormType } from "../schemas/score-config.schema";
import { SCOREBOARD_LABEL_FIELDS } from "../score-config.type";

type GameModeOption = { id: string; name: string };
type ChallengeOption = { id: string; name: string; code: string };

type Props = {
  control: Control<ScoreConfigFormType>;
  errors: FieldErrors<ScoreConfigFormType>;
  disabled: boolean;
  gameModes: GameModeOption[];
  challenges: ChallengeOption[];
  tierFields: FieldArrayWithId<ScoreConfigFormType, "winStreakTiers", "id">[];
  onAppendTier: () => void;
  onRemoveTier: (index: number) => void;
  challengeFields: FieldArrayWithId<ScoreConfigFormType, "challenges", "id">[];
  onAppendChallenge: () => void;
  onRemoveChallenge: (index: number) => void;
};

const NumberField = ({
  name,
  label,
  control,
  error,
  disabled,
  optional,
}: {
  name: Path<ScoreConfigFormType>;
  label: string;
  control: Control<ScoreConfigFormType>;
  error?: string;
  disabled: boolean;
  optional?: boolean;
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
            if (optional && raw === "") {
              field.onChange(undefined);
              return;
            }
            field.onChange(Number(raw));
          }}
          disabled={disabled}
          inputProps={{ step: "any" }}
        />
      )}
    />
    <p className="min-h-5 text-sm text-red-600">{error || ""}</p>
  </div>
);

const FlagSwitch = ({
  name,
  label,
  control,
  disabled,
}: {
  name: Path<ScoreConfigFormType>;
  label: string;
  control: Control<ScoreConfigFormType>;
  disabled: boolean;
}) => (
  <Controller
    name={name}
    control={control}
    render={({ field: { onChange, value, name: fieldName } }) => (
      <FormControlLabel
        control={
          <Switch
            checked={Boolean(value)}
            name={fieldName}
            onChange={onChange}
            disabled={disabled}
          />
        }
        label={label}
      />
    )}
  />
);

const ScoreConfigFormFields = ({
  control,
  errors,
  disabled,
  gameModes,
  challenges,
  tierFields,
  onAppendTier,
  onRemoveTier,
  challengeFields,
  onAppendChallenge,
  onRemoveChallenge,
}: Props) => {
  return (
    <div className="w-[720px] max-w-[90vw] p-7 bg-white space-y-4">
      <section>
        <p className="text-lg font-bold mb-3">General</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Controller
              name="gameMode"
              control={control}
              render={({ field }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="score-config-game-mode">Game Mode</InputLabel>
                  <Select
                    {...field}
                    labelId="score-config-game-mode"
                    label="Game Mode"
                    disabled={disabled}
                  >
                    {gameModes.map((mode) => (
                      <MenuItem key={mode.id} value={mode.id}>
                        {mode.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            />
            <p className="min-h-5 text-sm text-red-600">
              {errors.gameMode?.message || ""}
            </p>
          </div>

          <NumberField
            name="version"
            label="Version"
            control={control}
            error={errors.version?.message}
            disabled={disabled}
          />

          <div>
            <Controller
              name="status"
              control={control}
              render={({ field }) => (
                <FormControl fullWidth size="small">
                  <InputLabel id="score-config-status">Status</InputLabel>
                  <Select
                    {...field}
                    labelId="score-config-status"
                    label="Status"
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

          <NumberField
            name="softCurrencyRatio"
            label="Soft Currency Ratio (coins)"
            control={control}
            error={errors.softCurrencyRatio?.message}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">FreeToPlay Challenge Timing</p>
        <p className="text-sm text-slate-500 mb-3">
          Optional global timings for FreeToPlay challenges (leave empty for
          other modes).
        </p>
        <div className="grid grid-cols-3 gap-3">
          <NumberField
            name="duration"
            label="Duration (sec)"
            control={control}
            error={errors.duration?.message}
            disabled={disabled}
            optional
          />
          <NumberField
            name="intervalTime"
            label="Interval Time (sec)"
            control={control}
            error={errors.intervalTime?.message}
            disabled={disabled}
            optional
          />
          <NumberField
            name="popUpCountDown"
            label="Popup Countdown (sec)"
            control={control}
            error={errors.popUpCountDown?.message}
            disabled={disabled}
            optional
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Drift XP</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="driftPointsPerExp"
            label="Drift Points Per Exp"
            control={control}
            error={errors.driftPointsPerExp?.message}
            disabled={disabled}
          />
          <NumberField
            name="driftPointExpPerUnit"
            label="Drift Point Exp Per Unit"
            control={control}
            error={errors.driftPointExpPerUnit?.message}
            disabled={disabled}
          />
          <NumberField
            name="longestDriftBaseSeconds"
            label="Longest Drift Base Seconds"
            control={control}
            error={errors.longestDriftBaseSeconds?.message}
            disabled={disabled}
          />
          <NumberField
            name="longestDriftExpPerSecond"
            label="Longest Drift Exp / Sec"
            control={control}
            error={errors.longestDriftExpPerSecond?.message}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Peak Speed XP</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="speedBaseSpeed"
            label="Speed Base"
            control={control}
            error={errors.speedBaseSpeed?.message}
            disabled={disabled}
          />
          <NumberField
            name="speedBaseXp"
            label="Speed Base XP"
            control={control}
            error={errors.speedBaseXp?.message}
            disabled={disabled}
          />
          <NumberField
            name="speedExponent"
            label="Speed Exponent"
            control={control}
            error={errors.speedExponent?.message}
            disabled={disabled}
          />
          <NumberField
            name="speedCapSpeed"
            label="Speed Cap"
            control={control}
            error={errors.speedCapSpeed?.message}
            disabled={disabled}
          />
          <NumberField
            name="speedCapXp"
            label="Speed Cap XP"
            control={control}
            error={errors.speedCapXp?.message}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Match Result XP</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="matchWinExp"
            label="Win Exp"
            control={control}
            error={errors.matchWinExp?.message}
            disabled={disabled}
          />
          <NumberField
            name="matchLossExp"
            label="Loss Exp"
            control={control}
            error={errors.matchLossExp?.message}
            disabled={disabled}
          />
          <NumberField
            name="matchDrawExp"
            label="Draw Exp"
            control={control}
            error={errors.matchDrawExp?.message}
            disabled={disabled}
          />
          <NumberField
            name="firstMatchOfDayExp"
            label="First Match of Day Exp"
            control={control}
            error={errors.firstMatchOfDayExp?.message}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Play Time XP</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="playTimeBaseSeconds"
            label="Play Time Base Seconds"
            control={control}
            error={errors.playTimeBaseSeconds?.message}
            disabled={disabled}
          />
          <NumberField
            name="playTimeExpPerSecond"
            label="Play Time Exp / Sec"
            control={control}
            error={errors.playTimeExpPerSecond?.message}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <p className="text-lg font-bold">Win Streak Tiers</p>
          <Button
            type="button"
            size="small"
            variant="outlined"
            disabled={disabled}
            onClick={onAppendTier}
          >
            Add Tier
          </Button>
        </div>
        {errors.winStreakTiers?.message && (
          <p className="min-h-5 text-sm text-red-600 mb-2">
            {errors.winStreakTiers.message}
          </p>
        )}
        {tierFields.map((field, index) => (
          <div key={field.id} className="mb-3 flex gap-2 items-start">
            <Controller
              name={`winStreakTiers.${index}.minWins`}
              control={control}
              render={({ field: tierField }) => (
                <TextField
                  type="number"
                  size="small"
                  label="Min Wins"
                  variant="outlined"
                  name={tierField.name}
                  value={tierField.value ?? ""}
                  onChange={(e) => tierField.onChange(Number(e.target.value))}
                  disabled={disabled}
                  sx={{ flex: 1 }}
                  error={Boolean(errors.winStreakTiers?.[index]?.minWins)}
                  helperText={
                    errors.winStreakTiers?.[index]?.minWins?.message || ""
                  }
                />
              )}
            />
            <Controller
              name={`winStreakTiers.${index}.exp`}
              control={control}
              render={({ field: tierField }) => (
                <TextField
                  type="number"
                  size="small"
                  label="Exp"
                  variant="outlined"
                  name={tierField.name}
                  value={tierField.value ?? ""}
                  onChange={(e) => tierField.onChange(Number(e.target.value))}
                  disabled={disabled}
                  sx={{ flex: 1 }}
                  error={Boolean(errors.winStreakTiers?.[index]?.exp)}
                  helperText={
                    errors.winStreakTiers?.[index]?.exp?.message || ""
                  }
                />
              )}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled || tierFields.length <= 1}
              onClick={() => onRemoveTier(index)}
            >
              Remove
            </Button>
          </div>
        ))}
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <p className="text-lg font-bold">Challenges</p>
          <Button
            type="button"
            size="small"
            variant="outlined"
            disabled={disabled}
            onClick={onAppendChallenge}
          >
            Add Challenge
          </Button>
        </div>
        {errors.challenges?.message && (
          <p className="min-h-5 text-sm text-red-600 mb-2">
            {errors.challenges.message}
          </p>
        )}
        {challengeFields.length === 0 && (
          <p className="text-sm text-slate-500 mb-2">
            No challenges linked. Click Add Challenge to link one.
          </p>
        )}
        {challengeFields.map((field, index) => (
          <div key={field.id} className="mb-3 flex gap-2 items-start">
            <Controller
              name={`challenges.${index}.challengeId`}
              control={control}
              render={({ field: challengeField }) => (
                <FormControl fullWidth size="small" sx={{ flex: 1 }}>
                  <InputLabel id={`score-config-challenge-${index}`}>
                    Challenge
                  </InputLabel>
                  <Select
                    {...challengeField}
                    labelId={`score-config-challenge-${index}`}
                    label="Challenge"
                    disabled={disabled}
                    error={Boolean(errors.challenges?.[index]?.challengeId)}
                  >
                    {challenges.map((challenge) => (
                      <MenuItem key={challenge.id} value={challenge.id}>
                        {challenge.code}
                      </MenuItem>
                    ))}
                  </Select>
                  <p className="min-h-5 text-sm text-red-600">
                    {errors.challenges?.[index]?.challengeId?.message || ""}
                  </p>
                </FormControl>
              )}
            />
            <Button
              type="button"
              color="error"
              disabled={disabled}
              onClick={() => onRemoveChallenge(index)}
            >
              Remove
            </Button>
          </div>
        ))}
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Feature Flags</p>
        <div className="grid grid-cols-2 gap-1">
          <FlagSwitch
            name="enablePlayTime"
            label="Enable Play Time"
            control={control}
            disabled={disabled}
          />
          <FlagSwitch
            name="enableMatchResult"
            label="Enable Match Result"
            control={control}
            disabled={disabled}
          />
          <FlagSwitch
            name="enableWinStreak"
            label="Enable Win Streak"
            control={control}
            disabled={disabled}
          />
          <FlagSwitch
            name="enableFirstMatchOfDay"
            label="Enable First Match of Day"
            control={control}
            disabled={disabled}
          />
          <FlagSwitch
            name="enableChallengeExp"
            label="Enable Challenge Exp"
            control={control}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Input Caps</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="inputCaps.maxDriftScore"
            label="Max Drift Score"
            control={control}
            error={errors.inputCaps?.maxDriftScore?.message}
            disabled={disabled}
          />
          <NumberField
            name="inputCaps.maxPeakSpeed"
            label="Max Peak Speed"
            control={control}
            error={errors.inputCaps?.maxPeakSpeed?.message}
            disabled={disabled}
          />
          <NumberField
            name="inputCaps.maxLongestDriftSec"
            label="Max Longest Drift (sec)"
            control={control}
            error={errors.inputCaps?.maxLongestDriftSec?.message}
            disabled={disabled}
          />
          <NumberField
            name="inputCaps.maxPlayTimeSec"
            label="Max Play Time (sec)"
            control={control}
            error={errors.inputCaps?.maxPlayTimeSec?.message}
            disabled={disabled}
          />
        </div>
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Scoreboard Labels (EN)</p>
        <div className="grid grid-cols-2 gap-3">
          {SCOREBOARD_LABEL_FIELDS.map(({ key, label }) => (
            <Controller
              key={key}
              name={`labels.${key}`}
              control={control}
              render={({ field }) => (
                <div>
                  <TextField
                    {...field}
                    fullWidth
                    size="small"
                    label={label}
                    disabled={disabled}
                    error={Boolean(errors.labels?.[key])}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {errors.labels?.[key]?.message || ""}
                  </p>
                </div>
              )}
            />
          ))}
        </div>
      </section>
    </div>
  );
};

export default ScoreConfigFormFields;
