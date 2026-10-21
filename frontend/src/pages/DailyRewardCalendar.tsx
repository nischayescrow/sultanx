import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import DailyRewardForm from "../features/game-config/components/DailyRewardForm";
import type { DailyRewardConfig } from "../features/game-config/game-config.type";

/** Daily Reward weekly calendar (DriftGame `daily_reward` key). */
const DailyRewardCalendar = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<DailyRewardConfig>
      configKey="daily_reward"
      title="Daily Reward calendar"
      intro="The weekly login calendar on the Riyadh clock. RC days pay Royal Coins × the Prosperity Index; boosts multiply LXP only. The old date-based cycles page is kept until the new client ships."
      renderForm={(props) => <DailyRewardForm {...props} />}
    />
  </div>
);

export default DailyRewardCalendar;
