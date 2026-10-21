import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import FlagsForm from "../features/game-config/components/FlagsForm";
import type { FlagsConfig } from "../features/game-config/game-config.type";

/** Client feature flags (DriftGame `flags` key). */
const FeatureFlags = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<FlagsConfig>
      configKey="flags"
      title="Feature Flags"
      intro="Switch client features on or off without an app update."
      renderForm={(props) => <FlagsForm {...props} />}
    />
  </div>
);

export default FeatureFlags;
