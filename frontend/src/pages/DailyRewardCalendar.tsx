import { ROLE_LABEL } from "../lib/access/role-labels";
import Paper from "@mui/material/Paper";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import DailyRewardForm, { dailyFixedChecks } from "../features/game-config/components/DailyRewardForm";
import DailyRewardWeeksForm, {
  dailyWeeksChecks,
} from "../features/game-config/components/DailyRewardWeeksForm";
import HeaderLinks from "../features/game-config/components/HeaderLinks";
import DailyWeekSchedule from "../features/game-config/components/DailyWeekSchedule";
import type {
  DailyRewardConfig,
  DailyRewardWeeksConfig,
} from "../features/game-config/game-config.type";

/**
 * ADM-44 Daily Reward calendar: the fixed days (DriftGame `daily_reward`,
 * Design) and each week's Day 3/5/7 items (`daily_reward_weeks`, Live Ops).
 * Every Mon–Sun week stands alone: no loop, not tied to Battle Pass months or
 * seasons (Daily_Reward R4, R12).
 */
/** ADM-44 v26 "Day 5 · Friday · drop-car rental" rules (Car Trial & Rental R12; read-only). */
const RENTAL_RULES = [
  ["Car", "This week's Thursday drop · set automatically from Store drops (ADM-11). Any rarity."],
  ["Rental length · this week", "Admin config per week. Default 30 min."],
  ["Timer", "Starts on first drive · use before the Monday reset"],
  ["While rented", "Full kit · all modes · normal rewards"],
  ["Limits", "Once per week · no stacking with a paid rental"],
  ["On expiry", "Buy, plus Rent if the car is rentable"],
] as const;

const RentalRules = () => (
  <Paper className="p-4 flex flex-col gap-2">
    <p className="font-semibold">Day 5 · Friday · drop-car rental</p>
    <div className="text-sm grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1">
      {RENTAL_RULES.map(([what, rule]) => (
        <div key={what} className="contents">
          <span className="text-slate-500">{what}</span>
          <span>{rule}</span>
        </div>
      ))}
    </div>
    <p className="text-sm text-slate-500">
      Exception to "Rare and exclusive cars are never rented": this free rental covers the drop car at
      any rarity.
    </p>
  </Paper>
);

const DailyRewardCalendar = () => (
  <div className="flex-1 flex flex-col gap-6 p-6">
    <HeaderLinks links={["audit"]} />
    <p className="text-sm text-slate-600">
      A fixed weekly login calendar: Monday = Day 1 … Sunday = Day 7, reset at midnight server time
      (Asia/Riyadh). One reward per day, never combined. A missed day is lost.
    </p>
    <DailyWeekSchedule />
    <RentalRules />
    <ConfigKeyEditor<DailyRewardWeeksConfig>
      configKey="daily_reward_weeks"
      title="Daily Reward weekly items"
      intro="Live Ops sets each week's Wednesday, Friday and Sunday items before that week starts (Monday 00:00, Riyadh). Launch weeks 1–8 are used once, in order. A week with no items gives the fixed days only."
      checks={dailyWeeksChecks}
      review={{
        applies: "Next midnight reset · today's claim unchanged",
        review: ROLE_LABEL.design,
        rows: [{ label: "Items", value: `${ROLE_LABEL.lead} picks · ${ROLE_LABEL.art}` }],
      }}
      renderForm={(props) => <DailyRewardWeeksForm {...props} />}
    />
    <ConfigKeyEditor<DailyRewardConfig>
      configKey="daily_reward"
      title="Daily Reward fixed days"
      intro="The same every week on the Riyadh clock. RC days pay Royal Coins × the Prosperity Index; boosts multiply LXP only."
      checks={dailyFixedChecks}
      review={{
        applies: "Next midnight reset · today's claim unchanged",
        whoEdits: "Design or Admin",
        review: ROLE_LABEL.design,
      }}
      renderForm={(props) => <DailyRewardForm {...props} />}
    />
  </div>
);

export default DailyRewardCalendar;
