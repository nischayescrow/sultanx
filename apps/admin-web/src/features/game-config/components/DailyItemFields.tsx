import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { AssetType } from "../../asset-data/schemas/asset-data.schema";
import type { DailyRotationItem } from "../game-config.type";
import { ITEM_ID } from "../daily-items";
import { NumberField, Toggle } from "./fields";
import ArabicField from "./ArabicField";

const GRANTABLE = AssetType.filter((t) => !["combo", "currency", "xp"].includes(t));

/** One Day 3/5/7 cosmetic: catalog ID, names and the optional existing asset it is granted as. */
const DailyItemFields = ({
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
    <ArabicField label="Name" value={value.name.ar} english={value.name.en} disabled={disabled}
      onChange={(ar) => onChange({ ...value, name: { ...value.name, ar } })} />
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

export default DailyItemFields;
