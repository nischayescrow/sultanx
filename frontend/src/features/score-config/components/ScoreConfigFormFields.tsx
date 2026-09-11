import { useEffect } from "react";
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
  useWatch,
  type Control,
  type FieldArrayWithId,
  type FieldErrors,
  type Path,
  type UseFormGetValues,
  type UseFormSetValue,
} from "react-hook-form";
import type { ScoreConfigFormType } from "../schemas/score-config.schema";
import { SCOREBOARD_LABEL_FIELDS } from "../score-config.type";

type GameModeOption = { id: string; name: string; identity?: string };
type ChallengeOption = { id: string; name: string; code: string };

type Props = {
  control: Control<ScoreConfigFormType>;
  errors: FieldErrors<ScoreConfigFormType>;
  disabled: boolean;
  gameModes: GameModeOption[];
  challenges: ChallengeOption[];
  setValue: UseFormSetValue<ScoreConfigFormType>;
  getValues: UseFormGetValues<ScoreConfigFormType>;
  tierFields: FieldArrayWithId<ScoreConfigFormType, "winStreakTiers", "id">[];
  onAppendTier: () => void;
  onRemoveTier: (index: number) => void;
  challengeFields: FieldArrayWithId<ScoreConfigFormType, "challenges", "id">[];
  onAppendChallenge: () => void;
  onRemoveChallenge: (index: number) => void;
};

const FEATURE_DEFAULTS = {
  playTimeBaseSeconds: 1,
  playTimeExpPerSecond: 0.06,
  matchWinExp: 30,
  matchLossExp: 10,
  matchDrawExp: 15,
  firstMatchOfDayExp: 15,
  maxPlayTimeSec: 900,
  winStreakTiers: [
    { minWins: 2, exp: 5 },
    { minWins: 3, exp: 10 },
    { minWins: 4, exp: 15 },
    { minWins: 5, exp: 20 },
  ],
} as const;

const isMissingNumber = (value: unknown) =>
  value === undefined || value === null || Number.isNaN(Number(value));

const isFreeToPlayMode = (mode?: GameModeOption) => {
  if (!mode) return false;
  const identity = (mode.identity ?? "").replace(/\s+/g, "").toLowerCase();
  const name = (mode.name ?? "").replace(/\s+/g, "").toLowerCase();
  // Match by identity (source of truth). Name "OPEN WORLD" also maps to FreeToPlay.
  return (
    identity === "freetoplay" ||
    name === "freetoplay" ||
    name === "openworld"
  );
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
            onChange={(_, checked) => onChange(checked)}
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
  setValue,
  getValues,
  tierFields,
  onAppendTier,
  onRemoveTier,
  challengeFields,
  onAppendChallenge,
  onRemoveChallenge,
}: Props) => {
  const [
    gameModeId,
    enablePlayTime,
    enableMatchResult,
    enableWinStreak,
    enableFirstMatchOfDay,
    enableChallengeExp,
  ] = useWatch({
    control,
    name: [
      "gameMode",
      "enablePlayTime",
      "enableMatchResult",
      "enableWinStreak",
      "enableFirstMatchOfDay",
      "enableChallengeExp",
    ],
  });

  const selectedMode = gameModes.find((mode) => mode.id === gameModeId);
  const showFreeToPlayTiming = isFreeToPlayMode(selectedMode);

  const playTimeDisabled = disabled || !enablePlayTime;
  const matchResultDisabled = disabled || !enableMatchResult;
  const winStreakDisabled = disabled || !enableWinStreak;
  const firstMatchDisabled = disabled || !enableFirstMatchOfDay;
  const challengeDisabled = disabled || !enableChallengeExp;
  const freeToPlayTimingDisabled = challengeDisabled;

  useEffect(() => {
    if (!showFreeToPlayTiming) {
      setValue("duration", undefined);
      setValue("intervalTime", undefined);
      setValue("popUpCountDown", undefined);
    }
  }, [showFreeToPlayTiming, setValue]);

  useEffect(() => {
    if (enableChallengeExp || !showFreeToPlayTiming) return;
    if (isMissingNumber(getValues("duration"))) {
      setValue("duration", 60);
    }
    if (isMissingNumber(getValues("intervalTime"))) {
      setValue("intervalTime", 300);
    }
    if (isMissingNumber(getValues("popUpCountDown"))) {
      setValue("popUpCountDown", 0);
    }
  }, [enableChallengeExp, showFreeToPlayTiming, getValues, setValue]);

  useEffect(() => {
    if (enablePlayTime) return;
    if (isMissingNumber(getValues("playTimeBaseSeconds"))) {
      setValue("playTimeBaseSeconds", FEATURE_DEFAULTS.playTimeBaseSeconds);
    }
    if (isMissingNumber(getValues("playTimeExpPerSecond"))) {
      setValue("playTimeExpPerSecond", FEATURE_DEFAULTS.playTimeExpPerSecond);
    }
    if (isMissingNumber(getValues("inputCaps.maxPlayTimeSec"))) {
      setValue("inputCaps.maxPlayTimeSec", FEATURE_DEFAULTS.maxPlayTimeSec);
    }
  }, [enablePlayTime, getValues, setValue]);

  useEffect(() => {
    if (enableMatchResult) return;
    if (isMissingNumber(getValues("matchWinExp"))) {
      setValue("matchWinExp", FEATURE_DEFAULTS.matchWinExp);
    }
    if (isMissingNumber(getValues("matchLossExp"))) {
      setValue("matchLossExp", FEATURE_DEFAULTS.matchLossExp);
    }
    if (isMissingNumber(getValues("matchDrawExp"))) {
      setValue("matchDrawExp", FEATURE_DEFAULTS.matchDrawExp);
    }
  }, [enableMatchResult, getValues, setValue]);

  useEffect(() => {
    if (enableFirstMatchOfDay) return;
    if (isMissingNumber(getValues("firstMatchOfDayExp"))) {
      setValue("firstMatchOfDayExp", FEATURE_DEFAULTS.firstMatchOfDayExp);
    }
  }, [enableFirstMatchOfDay, getValues, setValue]);

  useEffect(() => {
    if (enableWinStreak) return;
    const tiers = getValues("winStreakTiers");
    if (!Array.isArray(tiers) || tiers.length === 0) {
      setValue("winStreakTiers", [...FEATURE_DEFAULTS.winStreakTiers]);
    }
  }, [enableWinStreak, getValues, setValue]);

  useEffect(() => {
    if (enableChallengeExp) return;
    const linked = getValues("challenges");
    if (!Array.isArray(linked)) {
      setValue("challenges", []);
    }
  }, [enableChallengeExp, getValues, setValue]);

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
        <p className="text-lg font-bold mb-3">Feature Flags</p>
        <p className="text-sm text-slate-500 mb-2">
          Turning a feature off disables its related inputs. Existing values are
          kept; missing values fall back to defaults.
        </p>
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

      {showFreeToPlayTiming && (
        <section>
          <p className="text-lg font-bold mb-3">FreeToPlay Challenge Timing</p>
          <p className="text-sm text-slate-500 mb-3">
            Global timings for FreeToPlay challenges.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <NumberField
              name="duration"
              label="Duration (sec)"
              control={control}
              error={errors.duration?.message}
              disabled={freeToPlayTimingDisabled}
              optional
            />
            <NumberField
              name="intervalTime"
              label="Interval Time (sec)"
              control={control}
              error={errors.intervalTime?.message}
              disabled={freeToPlayTimingDisabled}
              optional
            />
            <NumberField
              name="popUpCountDown"
              label="Popup Countdown (sec)"
              control={control}
              error={errors.popUpCountDown?.message}
              disabled={freeToPlayTimingDisabled}
              optional
            />
          </div>
        </section>
      )}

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
            disabled={matchResultDisabled}
          />
          <NumberField
            name="matchLossExp"
            label="Loss Exp"
            control={control}
            error={errors.matchLossExp?.message}
            disabled={matchResultDisabled}
          />
          <NumberField
            name="matchDrawExp"
            label="Draw Exp"
            control={control}
            error={errors.matchDrawExp?.message}
            disabled={matchResultDisabled}
          />
          <NumberField
            name="firstMatchOfDayExp"
            label="First Match of Day Exp"
            control={control}
            error={errors.firstMatchOfDayExp?.message}
            disabled={firstMatchDisabled}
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
            disabled={playTimeDisabled}
          />
          <NumberField
            name="playTimeExpPerSecond"
            label="Play Time Exp / Sec"
            control={control}
            error={errors.playTimeExpPerSecond?.message}
            disabled={playTimeDisabled}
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
            disabled={winStreakDisabled}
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
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      tierField.onChange(undefined);
                      return;
                    }
                    const num = Number(raw);
                    tierField.onChange(Number.isNaN(num) ? undefined : num);
                  }}
                  disabled={winStreakDisabled}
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
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      tierField.onChange(undefined);
                      return;
                    }
                    const num = Number(raw);
                    tierField.onChange(Number.isNaN(num) ? undefined : num);
                  }}
                  disabled={winStreakDisabled}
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
              disabled={winStreakDisabled || tierFields.length <= 1}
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
            disabled={challengeDisabled}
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
                    disabled={challengeDisabled}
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
              disabled={challengeDisabled}
              onClick={() => onRemoveChallenge(index)}
            >
              Remove
            </Button>
          </div>
        ))}
      </section>

      <section>
        <p className="text-lg font-bold mb-3">Input Caps</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="inputCaps.maxDriftScore"
            label="Max Drift Score (legacy)"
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
            disabled={playTimeDisabled}
          />
        </div>
        <p className="text-sm font-medium mt-2 mb-2">
          Max Drift Score By Room
        </p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            name="inputCaps.maxDriftScoreByRoom.online"
            label="Online"
            control={control}
            error={errors.inputCaps?.maxDriftScoreByRoom?.online?.message}
            disabled={disabled}
          />
          <NumberField
            name="inputCaps.maxDriftScoreByRoom.customPublic"
            label="Custom Public"
            control={control}
            error={errors.inputCaps?.maxDriftScoreByRoom?.customPublic?.message}
            disabled={disabled}
          />
          <NumberField
            name="inputCaps.maxDriftScoreByRoom.customPrivate"
            label="Custom Private"
            control={control}
            error={
              errors.inputCaps?.maxDriftScoreByRoom?.customPrivate?.message
            }
            disabled={disabled}
          />
          <NumberField
            name="inputCaps.maxDriftScoreByRoom.training"
            label="Training"
            control={control}
            error={errors.inputCaps?.maxDriftScoreByRoom?.training?.message}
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
