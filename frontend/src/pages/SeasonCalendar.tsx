import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import SeasonCalendarForm from "../features/game-config/components/SeasonCalendarForm";
import type { SeasonCalendarConfig } from "../features/game-config/game-config.type";

/** First season month (DriftGame `season_calendar` key). */
const SeasonCalendar = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<SeasonCalendarConfig>
      configKey="season_calendar"
      title="Season Calendar"
      intro="Ranked seasons are 2 calendar months on the Riyadh clock. Prosperity Index changes start at a season boundary."
      renderForm={(props) => <SeasonCalendarForm {...props} />}
    />
  </div>
);

export default SeasonCalendar;
