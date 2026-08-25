import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import InputLabel from "@mui/material/InputLabel";
import FormControl from "@mui/material/FormControl";
import Select from "@mui/material/Select";
import FormHelperText from "@mui/material/FormHelperText";
import {
  Controller,
  type Control,
  type FieldErrors,
  type Path,
} from "react-hook-form";
import TranslationsBox from "../../../components/ui/TranslationsBox";
import type { LocalizedTextType } from "../../../types/common.type";
import {
  ChallengeMetricOptions,
  ChallengeStatusOptions,
  type ChallengeFormType,
} from "../schemas/challenge.schema";

type GameModeOption = { id: string; name: string };

type NumberFieldProps = {
  name: Path<ChallengeFormType>;
  label: string;
  control: Control<ChallengeFormType>;
  error?: string;
  disabled?: boolean;
};

const NumberField = ({
  name,
  label,
  control,
  error,
  disabled,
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
  control: Control<ChallengeFormType>;
  errors: FieldErrors<ChallengeFormType>;
  disabled?: boolean;
  gameModes: GameModeOption[];
  /** Code is immutable on edit */
  lockCode?: boolean;
  /** Localized name/description from findById — shown under fields on edit/view */
  nameTranslations?: LocalizedTextType | null;
  descriptionTranslations?: LocalizedTextType | null;
};

const ChallengeFormFields = ({
  control,
  errors,
  disabled = false,
  gameModes,
  lockCode = false,
  nameTranslations,
  descriptionTranslations,
}: Props) => {
  return (
    <div className="w-[720px] max-w-[90vw] p-7 flex flex-col gap-4">
      {/* <div className="grid grid-cols-2 gap-3">
        
      </div> */}

      <Controller
        name="code"
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            label="Code"
            size="small"
            disabled={disabled || lockCode}
            error={Boolean(errors.code)}
            helperText={errors.code?.message}
            fullWidth
          />
        )}
      />
      <Controller
        name="name"
        control={control}
        render={({ field }) => (
          <div>
            <TextField
              {...field}
              label="Name (EN)"
              size="small"
              disabled={disabled}
              error={Boolean(errors.name)}
              helperText={errors.name?.message}
              fullWidth
            />
            {nameTranslations !== undefined && (
              <TranslationsBox data={nameTranslations} />
            )}
          </div>
        )}
      />

      <Controller
        name="description"
        control={control}
        render={({ field }) => (
          <div>
            <TextField
              {...field}
              label="Description (EN)"
              size="small"
              disabled={disabled}
              error={Boolean(errors.description)}
              helperText={errors.description?.message}
              fullWidth
              multiline
              minRows={2}
            />
            {descriptionTranslations !== undefined && (
              <TranslationsBox data={descriptionTranslations} isMultiline />
            )}
          </div>
        )}
      />

      <div className="grid grid-cols-2 gap-3">
        <Controller
          name="gameMode"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.gameMode)}
              disabled={disabled}
            >
              <InputLabel id="challenge-game-mode">Game Mode</InputLabel>
              <Select
                {...field}
                labelId="challenge-game-mode"
                label="Game Mode"
              >
                {gameModes.map((mode) => (
                  <MenuItem key={mode.id} value={mode.id}>
                    {mode.name}
                  </MenuItem>
                ))}
              </Select>
              {errors.gameMode?.message && (
                <FormHelperText>{errors.gameMode.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />

        <Controller
          name="status"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.status)}
              disabled={disabled}
            >
              <InputLabel id="challenge-status">Status</InputLabel>
              <Select {...field} labelId="challenge-status" label="Status">
                {ChallengeStatusOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              {errors.status?.message && (
                <FormHelperText>{errors.status.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Controller
          name="metric"
          control={control}
          render={({ field }) => (
            <FormControl
              fullWidth
              size="small"
              error={Boolean(errors.metric)}
              disabled={disabled}
            >
              <InputLabel id="challenge-metric">Metric</InputLabel>
              <Select {...field} labelId="challenge-metric" label="Metric">
                {ChallengeMetricOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              {errors.metric?.message && (
                <FormHelperText>{errors.metric.message}</FormHelperText>
              )}
            </FormControl>
          )}
        />
      </div>

      <div className="grid grid-cols-3 gap-3">
        <NumberField
          name="firstXp"
          label="1st Place XP"
          control={control}
          error={errors.firstXp?.message}
          disabled={disabled}
        />
        <NumberField
          name="secondXp"
          label="2nd Place XP"
          control={control}
          error={errors.secondXp?.message}
          disabled={disabled}
        />
        <NumberField
          name="thirdXp"
          label="3rd Place XP"
          control={control}
          error={errors.thirdXp?.message}
          disabled={disabled}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          name="duration"
          label="Duration (sec)"
          control={control}
          error={errors.duration?.message}
          disabled={disabled}
        />
        <NumberField
          name="intervalTime"
          label="Interval Time (sec)"
          control={control}
          error={errors.intervalTime?.message}
          disabled={disabled}
        />
      </div>

      <Controller
        name="metaDataJson"
        control={control}
        render={({ field }) => (
          <TextField
            {...field}
            label="Meta Data (JSON object)"
            size="small"
            disabled={disabled}
            error={Boolean(errors.metaDataJson)}
            helperText={
              errors.metaDataJson?.message ||
              'Optional free-form object, e.g. {"durationSec":60,"minPlayers":2}'
            }
            fullWidth
            multiline
            minRows={3}
            inputProps={{ spellCheck: false }}
          />
        )}
      />
    </div>
  );
};

export default ChallengeFormFields;
