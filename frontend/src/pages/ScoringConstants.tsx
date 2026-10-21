import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";

/** Drift scoring constants (DriftGame `scoring` key, Drift Scoring System). */
const ScoringConstants = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor
      configKey="scoring"
      title="Drift Scoring"
      intro="Speed points and angle multiplier bands used by the HUD and the server scorer. A design change: edit only with a signed-off scoring update."
    />
  </div>
);

export default ScoringConstants;
