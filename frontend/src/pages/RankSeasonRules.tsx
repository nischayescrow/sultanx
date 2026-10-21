import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import RankKeyForm from "../features/game-config/components/RankKeyForm";
import type { RankKeyConfig } from "../features/game-config/game-config.type";

/** Season soft reset and win-streak scope (DriftGame `rank` key). */
const RankSeasonRules = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<RankKeyConfig>
      configKey="rank"
      title="Rank Season Rules"
      intro="Where each rank starts the next season, and what the RankXP win streak counts across. RankXP tables are on the Rank Config page."
      renderForm={(props) => <RankKeyForm {...props} />}
    />
  </div>
);

export default RankSeasonRules;
