import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import HeaderLinks from "../features/game-config/components/HeaderLinks";
import LevelRewardsForm from "../features/game-config/components/LevelRewardsForm";
import type { LevelRewardsConfig } from "../features/game-config/game-config.type";

/** SX-57: tighter cell padding so the Milestone column fits the panel (layout only). */
const FIT_TABLE = "min-w-0 [&_th:not(:last-child)]:pr-2 [&_td:not(:last-child)]:pr-2";

/** ADM-49 Level rewards (DriftGame `level_rewards` key, Design or Admin edit). */
const LevelRewards = () => (
  <div className="flex-1 flex flex-col gap-4 p-6">
    <HeaderLinks links={["catalog", "audit"]} />
    <ConfigKeyEditor<LevelRewardsConfig>
      configKey="level_rewards"
      title="Player Level rewards"
      intro="50 levels in 5 themed sets. One reward per level plus level-up RC. Category, rarity and the LXP curve are GDD values (read-only); the item for each level is config."
      allowJson={false}
      renderForm={(props) => (
        <div className={FIT_TABLE}>
          <LevelRewardsForm {...props} />
        </div>
      )}
    />
  </div>
);

export default LevelRewards;
