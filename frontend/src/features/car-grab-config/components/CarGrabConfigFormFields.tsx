import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import FormHelperText from "@mui/material/FormHelperText";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import { useEffect, useState } from "react";
import {
  Controller,
  useFieldArray,
  useWatch,
  type Control,
  type FieldErrors,
  type Path,
} from "react-hook-form";
import api from "../../../lib/api";
import TranslationsBox from "../../../components/ui/TranslationsBox";
import type { LocalizedTextType } from "../../../types/common.type";
import { CarGrabStackSource } from "../car-grab-config.type";
import {
  CarGrabConfigStatusOptions,
  CarGrabStackSourceOptions,
  type CarGrabConfigFormType,
} from "../schemas/car-grab-config.schema";

type GameModeOption = { id: string; name: string };

const OBJECT_ID = /^[a-fA-F0-9]{24}$/;

const readAssetName = (doc: {
  assetName?: string | { en?: string };
  assetData?: { assetName?: string | { en?: string } };
} | null): string | null => {
  const name = doc?.assetData?.assetName ?? doc?.assetName;
  if (typeof name === "string" && name.trim()) return name;
  if (name && typeof name === "object" && name.en?.trim()) return name.en;
  return null;
};

const resolveStackAssetName = async (
  source: string,
  sourceId: string,
): Promise<string | null> => {
  if (source === CarGrabStackSource.STORE) {
    const storeRes = await api.get(`/admin/store/find/${sourceId}`);
    const gameDataId = storeRes.data?.data?.gameDataId as string | undefined;
    if (!gameDataId || !OBJECT_ID.test(gameDataId)) return null;
    const gameDataRes = await api.get(`/admin/game-data/find/${gameDataId}`);
    return readAssetName(gameDataRes.data?.data);
  }

  const gameDataRes = await api.get(`/admin/game-data/find/${sourceId}`);
  return readAssetName(gameDataRes.data?.data);
};

type SourceIdFieldProps = {
  index: number;
  control: Control<CarGrabConfigFormType>;
  error?: string;
  disabled?: boolean;
};

const SourceIdField = ({
  index,
  control,
  error,
  disabled,
}: SourceIdFieldProps) => {
  const source = useWatch({ control, name: `stack.${index}.source` });
  const sourceId = useWatch({ control, name: `stack.${index}.sourceId` });
  const [assetName, setAssetName] = useState<string | null>(null);
  const [lookup, setLookup] = useState<"idle" | "loading" | "missing">("idle");

  useEffect(() => {
    const id = sourceId?.trim() ?? "";
    if (!OBJECT_ID.test(id)) {
      setAssetName(null);
      setLookup("idle");
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLookup("loading");
      try {
        const name = await resolveStackAssetName(source, id);
        if (cancelled) return;
        setAssetName(name);
        setLookup(name ? "idle" : "missing");
      } catch {
        if (cancelled) return;
        setAssetName(null);
        setLookup("missing");
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, sourceId]);

  const helperText = error
    ? error
    : lookup === "loading"
      ? "Looking up asset..."
      : assetName
        ? `Asset: ${assetName}`
        : lookup === "missing"
          ? "Asset not found"
          : "Combo game data id, or store item id";

  return (
    <Controller
      name={`stack.${index}.sourceId`}
      control={control}
      render={({ field }) => (
        <TextField
          {...field}
          label="Source Id"
          size="small"
          disabled={disabled}
          error={Boolean(error) || lookup === "missing"}
          helperText={helperText}
          fullWidth
        />
      )}
    />
  );
};

type NumberFieldProps = {
  name: Path<CarGrabConfigFormType>;
  label: string;
  control: Control<CarGrabConfigFormType>;
  error?: string;
  disabled?: boolean;
  min?: number;
};

const NumberField = ({
  name,
  label,
  control,
  error,
  disabled,
  min = 0,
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
        onChange={(event) => {
          const raw = event.target.value;
          field.onChange(raw === "" ? min : Number(raw));
        }}
        type="number"
        label={label}
        size="small"
        disabled={disabled}
        error={Boolean(error)}
        helperText={error}
        fullWidth
        slotProps={{ htmlInput: { min } }}
      />
    )}
  />
);

type Props = {
  control: Control<CarGrabConfigFormType>;
  errors: FieldErrors<CarGrabConfigFormType>;
  disabled?: boolean;
  gameModes: GameModeOption[];
  announcementTranslations?: LocalizedTextType | null;
};

const CarGrabConfigFormFields = ({
  control,
  errors,
  disabled = false,
  gameModes,
  announcementTranslations,
}: Props) => {
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: "stack",
  });

  return (
    <div className="w-[760px] max-w-[90vw] p-7 flex flex-col gap-4">
      <Controller
        name="gameMode"
        control={control}
        render={({ field }) => (
          <FormControl fullWidth size="small" error={Boolean(errors.gameMode)}>
            <InputLabel id="car-grab-game-mode">Game Mode</InputLabel>
            <Select
              {...field}
              labelId="car-grab-game-mode"
              label="Game Mode"
              disabled={disabled}
            >
              {gameModes.map((mode) => (
                <MenuItem key={mode.id} value={mode.id}>
                  {mode.name}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>{errors.gameMode?.message}</FormHelperText>
          </FormControl>
        )}
      />

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          name="configVersion"
          label="Config Version"
          control={control}
          error={errors.configVersion?.message}
          disabled={disabled}
          min={1}
        />
        <Controller
          name="status"
          control={control}
          render={({ field }) => (
            <FormControl fullWidth size="small" error={Boolean(errors.status)}>
              <InputLabel id="car-grab-status">Status</InputLabel>
              <Select
                {...field}
                labelId="car-grab-status"
                label="Status"
                disabled={disabled}
              >
                {CarGrabConfigStatusOptions.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
              <FormHelperText>{errors.status?.message}</FormHelperText>
            </FormControl>
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <NumberField
          name="minPlayers"
          label="Min Players"
          control={control}
          error={errors.minPlayers?.message}
          disabled={disabled}
        />
        <NumberField
          name="everyNthChallenge"
          label="Every Nth Challenge"
          control={control}
          error={errors.everyNthChallenge?.message}
          disabled={disabled}
        />
        <NumberField
          name="announcementLeadSeconds"
          label="Announcement Lead (sec)"
          control={control}
          error={errors.announcementLeadSeconds?.message}
          disabled={disabled}
        />
        <NumberField
          name="previousWinnerDelaySeconds"
          label="Previous Winner Delay (sec)"
          control={control}
          error={errors.previousWinnerDelaySeconds?.message}
          disabled={disabled}
        />
      </div>

      <Controller
        name="announcementText"
        control={control}
        render={({ field }) => (
          <div>
            <TextField
              {...field}
              value={field.value ?? ""}
              label="Announcement Text (EN)"
              size="small"
              disabled={disabled}
              error={Boolean(errors.announcementText)}
              helperText={errors.announcementText?.message}
              fullWidth
              multiline
              minRows={2}
            />
            {announcementTranslations !== undefined && (
              <TranslationsBox data={announcementTranslations} />
            )}
          </div>
        )}
      />

      <div>
        <div className="flex items-center justify-between mb-2">
          <div>
            <p className="font-semibold text-sm">Promo Stack</p>
            <p className="text-xs text-slate-500">
              Order is the room cycle. Game Data must be a combo id.
            </p>
          </div>
          <Button
            type="button"
            size="small"
            variant="outlined"
            disabled={disabled}
            onClick={() =>
              append({
                source: CarGrabStackSource.GAME_DATA,
                sourceId: "",
              })
            }
          >
            Add Stack Item
          </Button>
        </div>
        {typeof errors.stack?.message === "string" && (
          <p className="min-h-5 text-sm text-red-600">{errors.stack.message}</p>
        )}
        {fields.length === 0 && (
          <p className="text-xs text-slate-500 mb-2">No stack items</p>
        )}
        {fields.map((item, index) => (
          <div
            key={item.id}
            className="mb-3 border border-slate-200 rounded-sm p-3"
          >
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-slate-600">
                Item #{index + 1}
              </p>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="small"
                  disabled={disabled || index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  Up
                </Button>
                <Button
                  type="button"
                  size="small"
                  disabled={disabled || index === fields.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  Down
                </Button>
                <Button
                  type="button"
                  color="error"
                  size="small"
                  disabled={disabled}
                  onClick={() => remove(index)}
                >
                  Remove
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Controller
                name={`stack.${index}.source`}
                control={control}
                render={({ field }) => (
                  <FormControl
                    fullWidth
                    size="small"
                    error={Boolean(errors.stack?.[index]?.source)}
                  >
                    <InputLabel id={`car-grab-source-${index}`}>
                      Source
                    </InputLabel>
                    <Select
                      {...field}
                      labelId={`car-grab-source-${index}`}
                      label="Source"
                      disabled={disabled}
                    >
                      {CarGrabStackSourceOptions.map((opt) => (
                        <MenuItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </MenuItem>
                      ))}
                    </Select>
                    <FormHelperText>
                      {errors.stack?.[index]?.source?.message}
                    </FormHelperText>
                  </FormControl>
                )}
              />
              <SourceIdField
                index={index}
                control={control}
                error={errors.stack?.[index]?.sourceId?.message}
                disabled={disabled}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default CarGrabConfigFormFields;
