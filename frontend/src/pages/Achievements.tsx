import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import AchDefsForm from "../features/game-config/components/AchDefsForm";
import type { AchDefsConfig } from "../features/game-config/game-config.type";

/** ADM-46 Achievements (DriftGame `ach_defs` key, Design or Admin edit). */
const Achievements = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<AchDefsConfig>
      configKey="ach_defs"
      title="Achievements"
      intro="7 lifetime achievements × 5 tiers. Each tier grants one Player Title in its frame plus achievement RC. Thresholds are config; titles and the counting rules change only in the GDD."
      requireGddRef
      allowJson={false}
      renderForm={(props) => <AchDefsForm {...props} />}
    />
  </div>
);

export default Achievements;
