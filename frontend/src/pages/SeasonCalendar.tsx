import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import SeasonCalendarForm from "../features/game-config/components/SeasonCalendarForm";
import type { SeasonCalendarConfig } from "../features/game-config/game-config.type";

/** ADM-41 Season calendar (DriftGame `season_calendar` key, ADMIN only). */
const SeasonCalendar = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<SeasonCalendarConfig>
      configKey="season_calendar"
      title="Season Calendar"
      intro="Seasons on the Riyadh clock, back to back. Rank resets, Battle Pass months and Prosperity Index changes follow these boundaries."
      renderForm={(props) => <SeasonCalendarForm {...props} />}
    />
  </div>
);

export default SeasonCalendar;
