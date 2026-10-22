import Alert from "@mui/material/Alert";
import type { EconomyConfig } from "../game-config.type";
import type { ConfigFormProps } from "./ConfigKeyEditor";
import { NumberField } from "./fields";

/**
 * ADM-42 Economy values (`economy` key, DESIGN and ADMIN edit). Economy values
 * are design changes (LC-R2): saving asks for the GDD reference.
 */
const EconomyForm = ({ value, onChange, disabled }: ConfigFormProps<EconomyConfig>) => (
  <div className="flex flex-col gap-3">
    <Alert severity="info">
      The Prosperity Index (ADM-06a) steers overall income. Use it for income level; change
      these values only for a design change.
    </Alert>
    <div className="flex flex-wrap gap-3">
      <NumberField label="Level-up RC" min={0} max={100000} value={value.level_up_rc}
        disabled={disabled} width={260}
        helper="GDD default 50 RC per level-up, one time (Level Rewards, Currency System #1)"
        onChange={(next) => onChange({ ...value, level_up_rc: next ?? 0 })} />
      <NumberField label="Base pay RC" min={0} max={100000} value={value.base_pay_rc}
        disabled={disabled} width={260}
        helper="GDD default 10 RC per completed Drift Duel or Elimination match. None on quit or disconnect, or in Training, Drift Club or Custom Rooms."
        onChange={(next) => onChange({ ...value, base_pay_rc: next ?? 0 })} />
      <NumberField label="Daily RC alert" min={1} max={1000000} value={value.rc_daily_alert}
        disabled={disabled} width={260}
        helper="GDD default 360 RC earned per active Captain per day (model 300 + 20%). Raises an alert only; never caps earnings."
        onChange={(next) => onChange({ ...value, rc_daily_alert: next ?? 1 })} />
    </div>
    <div className="text-sm flex flex-col gap-1">
      <p className="font-semibold">How the values combine</p>
      <span>Match RC: (EXP ÷ 5, rounded down + Base pay) × Prosperity Index</span>
      <span>Level-up RC: Level-up RC × Prosperity Index</span>
      <span>Rounding: rounded down after the Index, per payout</span>
      <span className="text-slate-500">
        Not here: EXP tables, RXP, LXP, mission RC, Daily Reward amounts and prices. Those live
        in the GDD and their own config.
      </span>
    </div>
  </div>
);

export default EconomyForm;
