import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import FormHelperText from "@mui/material/FormHelperText";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import { useEffect, useRef, useState } from "react";
import {
  Controller,
  useWatch,
  type Control,
  type FieldErrors,
  type Path,
} from "react-hook-form";
import TranslationsBox from "../../../components/ui/TranslationsBox";
import type { LocalizedTextType } from "../../../types/common.type";
import { searchGameDataDocs } from "../../game-data/services/game-data.service";
import { MissionType, type SeasonOption } from "../mission.type";
import {
  MissionDifficultyOptions,
  MissionMatchTypeOptions,
  MissionModeOptions,
  MissionTaskTypeOptions,
  MissionTypeOptions,
  type MissionFormType,
} from "../schemas/mission.schema";

type NumberFieldProps = {
  name: Path<MissionFormType>;
  label: string;
  control: Control<MissionFormType>;
  error?: string;
  disabled?: boolean;
  allowNull?: boolean;
};

const NumberField = ({
  name,
  label,
  control,
  error,
  disabled,
  allowNull = false,
}: NumberFieldProps) => (
  <Controller
    name={name}
    control={control}
    render={({ field }) => (
      <TextField
        name={field.name}
        ref={field.ref}
        onBlur={field.onBlur}
        value={
          field.value === undefined || field.value === null ? "" : field.value
        }
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "" && allowNull) {
            field.onChange(null);
            return;
          }
          field.onChange(raw === "" ? 0 : Number(raw));
        }}
        type="number"
        label={label}
        size="small"
        disabled={disabled}
        error={Boolean(error)}
        helperText={error}
        fullWidth
      />
    )}
  />
);

type Props = {
  control: Control<MissionFormType>;
  errors: FieldErrors<MissionFormType>;
  disabled?: boolean;
  seasons: SeasonOption[];
  /** Seed label from findById until live lookup resolves. */
  rewardName?: string | null;
  missionTextTranslations?: LocalizedTextType | null;
};

const MissionFormFields = ({
  control,
  errors,
  disabled = false,
  seasons,
  rewardName,
  missionTextTranslations,
}: Props) => {
  const missionType = useWatch({ control, name: "type" });
  const rewardId = useWatch({ control, name: "rewardId" });
  const [resolvedReward, setResolvedReward] = useState<string | null>(
    rewardName ?? null,
  );
  const rewardLookupTimer = useRef<number | null>(null);

  useEffect(() => {
    if (rewardName) {
      setResolvedReward(rewardName);
    }
  }, [rewardName]);

  useEffect(() => {
    if (rewardLookupTimer.current) {
      clearTimeout(rewardLookupTimer.current);
    }

    const trimmed = rewardId?.trim() ?? "";
    if (!trimmed) {
      setResolvedReward(null);
      return;
    }

    rewardLookupTimer.current = window.setTimeout(async () => {
      try {
        const res = await searchGameDataDocs({
          text: trimmed,
          limit: 10,
          page: 0,
        });
        const doc = res?.data?.data?.[0];
        if (doc?.assetName) {
          setResolvedReward(
            doc.quantity != null
              ? `${doc.quantity} ${doc.assetName}`
              : doc.assetName,
          );
        } else {
          setResolvedReward(null);
        }
      } catch {
        setResolvedReward(null);
      }
    }, 400);

    return () => {
      if (rewardLookupTimer.current) {
        clearTimeout(rewardLookupTimer.current);
      }
    };
  }, [rewardId]);

  return (
    <div className="w-[720px] max-w-[90vw] p-7 flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          name="missionId"
          label="Mission Id"
          control={control}
          error={errors.missionId?.message}
          disabled={disabled}
        />
        <Controller
          name="seasonId"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.seasonId)}
              disabled={disabled}
            >
              <InputLabel id="mission-season">Season</InputLabel>
              <Select
                labelId="mission-season"
                label="Season"
                value={field.value ?? ""}
                onChange={(e) => field.onChange(Number(e.target.value))}
                onBlur={field.onBlur}
                name={field.name}
              >
                {seasons.map((season) => (
                  <MenuItem key={season.id} value={season.seasonId}>
                    {season.seasonId} — {season.name}
                    {season.isActive ? " (active)" : ""}
                  </MenuItem>
                ))}
              </Select>
              {errors.seasonId?.message && (
                <FormHelperText>{errors.seasonId.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Controller
          name="type"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.type)}
              disabled={disabled}
            >
              <InputLabel id="mission-type">Type</InputLabel>
              <Select {...field} labelId="mission-type" label="Type">
                {MissionTypeOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              {errors.type?.message && (
                <FormHelperText>{errors.type.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
        <Controller
          name="difficulty"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.difficulty)}
              disabled={disabled}
            >
              <InputLabel id="mission-difficulty">Difficulty</InputLabel>
              <Select
                {...field}
                labelId="mission-difficulty"
                label="Difficulty"
              >
                {MissionDifficultyOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              {errors.difficulty?.message && (
                <FormHelperText>{errors.difficulty.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {missionType === MissionType.WEEKLY ? (
          <NumberField
            name="week"
            label="Week"
            control={control}
            error={errors.week?.message}
            disabled={disabled}
            allowNull
          />
        ) : (
          <NumberField
            name="day"
            label="Day"
            control={control}
            error={errors.day?.message}
            disabled={disabled}
            allowNull
          />
        )}
        <NumberField
          name="target"
          label="Target"
          control={control}
          error={errors.target?.message}
          disabled={disabled}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Controller
          name="taskType"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.taskType)}
              disabled={disabled}
            >
              <InputLabel id="mission-task-type">Task Type</InputLabel>
              <Select {...field} labelId="mission-task-type" label="Task Type">
                {MissionTaskTypeOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              {errors.taskType?.message && (
                <FormHelperText>{errors.taskType.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
        <Controller
          name="mode"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.mode)}
              disabled={disabled}
            >
              <InputLabel id="mission-mode">Mode</InputLabel>
              <Select {...field} labelId="mission-mode" label="Mode">
                {MissionModeOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              {errors.mode?.message && (
                <FormHelperText>{errors.mode.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
      </div>

      <Controller
        name="matchType"
        control={control}
        render={({ field }) => (
          <FormControl
            fullWidth
            size="small"
            error={Boolean(errors.matchType)}
            disabled={disabled}
          >
            <InputLabel id="mission-match-type">Match Type</InputLabel>
            <Select {...field} labelId="mission-match-type" label="Match Type">
              {MissionMatchTypeOptions.map((opt) => (
                <MenuItem key={opt.value} value={opt.value}>
                  {opt.label}
                </MenuItem>
              ))}
            </Select>
            {errors.matchType?.message && (
              <FormHelperText>{errors.matchType.message}</FormHelperText>
            )}
          </FormControl>
        )}
      />

      <Controller
        name="missionText"
        control={control}
        render={({ field }) => (
          <div>
            <TextField
              {...field}
              label="Mission Text (EN)"
              size="small"
              disabled={disabled}
              error={Boolean(errors.missionText)}
              helperText={errors.missionText?.message}
              fullWidth
              multiline
              minRows={2}
            />
            {missionTextTranslations !== undefined && (
              <TranslationsBox data={missionTextTranslations} isMultiline />
            )}
          </div>
        )}
      />

      <Controller
        name="rewardId"
        control={control}
        render={({ field }) => (
          <div>
            <TextField
              {...field}
              label="Reward Id (GameData)"
              size="small"
              disabled={disabled}
              error={Boolean(errors.rewardId)}
              helperText={errors.rewardId?.message}
              fullWidth
            />
            {resolvedReward && (
              <p className="text-xs mt-1 text-slate-600">{resolvedReward}</p>
            )}
          </div>
        )}
      />

      <Controller
        name="isActive"
        control={control}
        render={({ field }) => (
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(field.value)}
                onChange={(e) => field.onChange(e.target.checked)}
                disabled={disabled}
              />
            }
            label="Active"
          />
        )}
      />
    </div>
  );
};

export default MissionFormFields;
