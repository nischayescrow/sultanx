import { ROLE_LABEL } from "../lib/access/role-labels";
import { useState } from "react";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import SeasonBoundaryPanel from "../features/game-config/components/SeasonBoundaryPanel";
import HeaderLinks from "../features/game-config/components/HeaderLinks";
import SeasonCalendarForm, {
  SEASON_COPY,
  seasonChecks,
} from "../features/game-config/components/SeasonCalendarForm";
import SeasonTrailsForm from "../features/game-config/components/SeasonTrailsForm";
import type {
  SeasonCalendarConfig,
  SeasonTrailsConfig,
} from "../features/game-config/game-config.type";

/**
 * ADM-41 Season calendar (DriftGame `season_calendar` key, ADMIN only) and
 * the Season Drift Trail IDs per season (`season_trails` key, Live Ops).
 */
const SeasonCalendar = () => {
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((n) => n + 1);
  return (
  <div className="flex-1 flex flex-col gap-4 p-6">
    <HeaderLinks links={["audit"]} />
    <ConfigKeyEditor<SeasonCalendarConfig>
      configKey="season_calendar"
      title="Season Calendar"
      intro={`${SEASON_COPY.subtitle} Rank resets, Battle Pass months and Prosperity Index changes follow these boundaries.`}
      checks={seasonChecks}
      review={{ applies: "From the new season's start", whoEdits: "Admin only", review: ROLE_LABEL.design }}
      renderForm={(props) => <SeasonCalendarForm {...props} />}
      onSaved={refresh}
    />
    <ConfigKeyEditor<SeasonTrailsConfig>
      configKey="season_trails"
      title="Season Drift Trail IDs"
      intro="New IDs every season: 1 base (Sultan X) + 4 rank tints. Granted at season end by the highest rank reached (Rank rules)."
      renderForm={(props) => <SeasonTrailsForm {...props} />}
      onSaved={refresh}
    />
    <SeasonBoundaryPanel refreshKey={refreshKey} />
  </div>
  );
};

export default SeasonCalendar;
