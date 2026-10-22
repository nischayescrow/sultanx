import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import EconomyForm from "../features/game-config/components/EconomyForm";
import type { EconomyConfig } from "../features/game-config/game-config.type";

/** ADM-42 Economy values (DriftGame `economy` key). */
const Economy = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<EconomyConfig>
      configKey="economy"
      title="Economy values"
      intro="The three RC numbers the server reads from config. They are design values: change the GDD first, then publish here with the GDD reference."
      requireGddRef
      renderForm={(props) => <EconomyForm {...props} />}
    />
  </div>
);

export default Economy;
