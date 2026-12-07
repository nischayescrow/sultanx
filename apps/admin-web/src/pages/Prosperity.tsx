import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import ProsperityForm, { PI_REVIEW } from "../features/game-config/components/ProsperityForm";
import type { ProsperityConfig } from "../features/game-config/game-config.type";

/** Royal Treasury Rate / Prosperity Index (DriftGame `prosperity` key). */
const Prosperity = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<ProsperityConfig>
      configKey="prosperity"
      title="Prosperity Index"
      intro="Multiplies RC earned from matches, missions, daily bonus, challenges and milestones. Players see the Treasury Statement in their Inbox."
      review={PI_REVIEW}
      renderForm={(props) => <ProsperityForm {...props} />}
    />
  </div>
);

export default Prosperity;
