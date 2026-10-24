import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import DailyRewardForm from "../features/game-config/components/DailyRewardForm";
import DailyRewardWeeksForm from "../features/game-config/components/DailyRewardWeeksForm";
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
const DailyRewardCalendar = () => (
  <div className="flex-1 flex flex-col gap-6 p-6">
    <DailyWeekSchedule />
    <ConfigKeyEditor<DailyRewardWeeksConfig>
      configKey="daily_reward_weeks"
      title="Daily Reward weekly items"
      intro="Live Ops sets each week's Wednesday, Friday and Sunday items before that week starts (Monday 00:00, Riyadh). Launch weeks 1–8 are used once, in order. A week with no items gives the fixed days only."
      renderForm={(props) => <DailyRewardWeeksForm {...props} />}
    />
    <ConfigKeyEditor<DailyRewardConfig>
      configKey="daily_reward"
      title="Daily Reward fixed days"
      intro="The same every week on the Riyadh clock. RC days pay Royal Coins × the Prosperity Index; boosts multiply LXP only."
      renderForm={(props) => <DailyRewardForm {...props} />}
    />
  </div>
);

export default DailyRewardCalendar;
