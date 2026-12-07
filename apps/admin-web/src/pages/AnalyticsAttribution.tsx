import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import AnalyticsAttributionForm from "../features/game-config/components/AnalyticsAttributionForm";
import type { AnalyticsAttributionConfig } from "../features/game-config/game-config.type";

/** Install attribution (DriftGame `analytics_attribution` key, ADMIN only; M25). */
const AnalyticsAttribution = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<AnalyticsAttributionConfig>
      configKey="analytics_attribution"
      title="Install attribution"
      intro="Maps the Play install referrer utm_source to the ua_source user property (creator_<code>, Meta, TikTok, Snap, Google or Organic)."
      renderForm={(props) => <AnalyticsAttributionForm {...props} />}
    />
  </div>
);

export default AnalyticsAttribution;
