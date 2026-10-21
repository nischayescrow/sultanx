import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import TextField from "@mui/material/TextField";
import { AssetType } from "../../asset-data/schemas/asset-data.schema";
import type {
  DailyRewardConfig,
  DailyRotationItem,
  DailyRotationWeek,
  FixedDay,
} from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField, Toggle } from "./fields";

const FIXED_DAYS: { key: keyof DailyRewardConfig["days"]; label: string }[] = [
  { key: "day1", label: "Day 1 (Monday)" },
  { key: "day2", label: "Day 2" },
  { key: "day4", label: "Day 4" },
  { key: "day6", label: "Day 6" },
];
const ROTATION_DAYS = ["day3", "day5", "day7"] as const;
const GRANTABLE = AssetType.filter((t) => !["combo", "currency", "xp"].includes(t));
const ITEM_ID = /^[A-Z]{3}-\d{3}(-K\d)?$/;

const isMonday = (day: string) =>
  !!day && new Date(`${day}T00:00:00Z`).getUTCDay() === 1;

const blankItem = (): DailyRotationItem => ({
  item_id: "",
  name: { en: "", ar: null },
  asset_ref: null,
});

const ItemFields = ({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: DailyRotationItem;
  disabled: boolean;
  onChange: (next: DailyRotationItem) => void;
}) => (
  <div className="flex flex-col gap-2 min-w-56 flex-1">
    <p className="text-sm font-semibold">{label}</p>
    <TextField size="small" label="Item ID" value={value.item_id} disabled={disabled}
      error={!!value.item_id && !ITEM_ID.test(value.item_id)}
      helperText={value.item_id && !ITEM_ID.test(value.item_id) ? "PREFIX-###" : " "}
      onChange={(event) => onChange({ ...value, item_id: event.target.value.toUpperCase() })} />
    <TextField size="small" label="Name (English)" value={value.name.en} disabled={disabled}
      onChange={(event) => onChange({ ...value, name: { ...value.name, en: event.target.value } })} />
    <TextField size="small" label="Name (Arabic)" value={value.name.ar ?? ""} disabled={disabled}
      placeholder="Not translated yet" slotProps={{ htmlInput: { dir: "rtl" } }}
      onChange={(event) =>
        onChange({ ...value, name: { ...value.name, ar: event.target.value || null } })} />
    <Toggle label="Grant as an existing asset" checked={!!value.asset_ref} disabled={disabled}
      onChange={(next) =>
        onChange({ ...value, asset_ref: next ? { asset_type: "drift_trail", asset_id: 0 } : null })} />
    {value.asset_ref && (
      <div className="flex gap-2">
        <TextField select size="small" label="Asset type" value={value.asset_ref.asset_type}
          disabled={disabled} sx={{ minWidth: 150 }}
          onChange={(event) =>
            onChange({ ...value, asset_ref: { ...value.asset_ref!, asset_type: event.target.value } })}>
          {GRANTABLE.map((type) => (
            <MenuItem key={type} value={type}>{type}</MenuItem>
          ))}
        </TextField>
        <NumberField label="Asset ID" min={0} value={value.asset_ref.asset_id} disabled={disabled}
          helper=" " width={110}
          onChange={(next) =>
            onChange({ ...value, asset_ref: { ...value.asset_ref!, asset_id: next ?? 0 } })} />
      </div>
    )}
  </div>
);

/**
 * Daily Reward weekly calendar (Daily_Reward GDD): fixed RC and LXP-boost
 * days, and an 8-week rotation of cosmetics on Days 3, 5 and 7 (Day 7 is the
 * exclusive). Weeks never wrap, so a Day-7 exclusive is never given twice.
 */
const DailyRewardForm = ({ value, onChange, disabled }: ConfigFormProps<DailyRewardConfig>) => {
  const setDay = (key: keyof DailyRewardConfig["days"], next: FixedDay) =>
    onChange({ ...value, days: { ...value.days, [key]: next } });
  const setWeek = (index: number, next: DailyRotationWeek) =>
    onChange({ ...value, rotation: value.rotation.map((w, i) => (i === index ? next : w)) });

  return (
    <div className="flex flex-col gap-4">
      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <p className="font-semibold">Fixed days (same every week)</p>
        {FIXED_DAYS.map(({ key, label }) => {
          const day = value.days[key];
          return (
            <div key={key} className="flex flex-wrap gap-3 items-start">
              <p className="w-32 pt-2 text-sm font-semibold">{label}</p>
              <NumberField label="Royal Coins" min={0} max={100000} value={day.rc} disabled={disabled}
                helper="Before the Prosperity Index" onChange={(next) => setDay(key, { ...day, rc: next ?? 0 })} />
              <Toggle label="LXP boost" checked={!!day.lxp_boost} disabled={disabled}
                onChange={(next) =>
                  setDay(key, { ...day, lxp_boost: next ? { multiplier: 1.5, duration_s: 7200 } : null })} />
              {day.lxp_boost && (
                <>
                  <NumberField label="Multiplier" min={1.01} max={10} step={0.1}
                    value={day.lxp_boost.multiplier} disabled={disabled} helper="LXP only"
                    onChange={(next) =>
                      setDay(key, { ...day, lxp_boost: { ...day.lxp_boost!, multiplier: next ?? 1.5 } })} />
                  <NumberField label="Hours" min={1} max={168} step={0.5}
                    value={day.lxp_boost.duration_s / 3600} disabled={disabled} helper="Starts on claim"
                    onChange={(next) =>
                      setDay(key, {
                        ...day,
                        lxp_boost: { ...day.lxp_boost!, duration_s: Math.round((next ?? 1) * 3600) },
                      })} />
                </>
              )}
            </div>
          );
        })}
      </Paper>

      <Paper variant="outlined" className="p-3 flex flex-col gap-3">
        <p className="font-semibold">Rotation (Days 3, 5, 7)</p>
        <div className="flex flex-wrap gap-4 items-start">
          <Toggle label="Rotation started" checked={value.rotation_anchor !== null} disabled={disabled}
            onChange={(next) => onChange({ ...value, rotation_anchor: next ? "" : null })} />
          {value.rotation_anchor !== null && (
            <TextField type="date" size="small" label="Week 1 starts (a Monday)"
              value={value.rotation_anchor} disabled={disabled}
              slotProps={{ inputLabel: { shrink: true } }}
              error={!isMonday(value.rotation_anchor)}
              helperText={isMonday(value.rotation_anchor) ? "Riyadh calendar day" : "Pick a Monday"}
              onChange={(event) => onChange({ ...value, rotation_anchor: event.target.value })} />
          )}
          <Toggle label="Legacy bumper reward (old client)" checked={value.legacy_bumper}
            disabled={disabled} onChange={(next) => onChange({ ...value, legacy_bumper: next })} />
        </div>
        {value.rotation_anchor === null && (
          <Alert severity="info">Until the rotation starts, Days 3, 5 and 7 stay locked.</Alert>
        )}
        {value.rotation.map((week, index) => (
          <Paper key={week.week} variant="outlined" className="p-3 flex flex-col gap-2">
            <p className="font-semibold">Week {week.week}</p>
            <div className="flex flex-wrap gap-4">
              {ROTATION_DAYS.map((day) => (
                <ItemFields key={day} label={day === "day7" ? "Day 7 (exclusive)" : `Day ${day.slice(3)}`}
                  value={week[day]} disabled={disabled}
                  onChange={(next) => setWeek(index, { ...week, [day]: next })} />
              ))}
            </div>
          </Paper>
        ))}
        {!disabled && (
          <div className="flex gap-2">
            <Button variant="outlined" onClick={() =>
              onChange({
                ...value,
                rotation: [
                  ...value.rotation,
                  { week: value.rotation.length + 1, day3: blankItem(), day5: blankItem(), day7: blankItem() },
                ],
              })}>
              Add week {value.rotation.length + 1}
            </Button>
            {value.rotation.length > 0 && (
              <Button color="error" onClick={() =>
                onChange({ ...value, rotation: value.rotation.slice(0, -1) })}>
                Remove week {value.rotation.length}
              </Button>
            )}
          </div>
        )}
      </Paper>
    </div>
  );
};

export default DailyRewardForm;
