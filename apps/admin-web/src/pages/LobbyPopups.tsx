import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import PopupsForm, { POPUPS_REVIEW, popupsChecks } from "../features/game-config/components/PopupsForm";
import type { PopupsConfig } from "../features/game-config/game-config.type";

/** ADM-07 Lobby popups: the game `popups` key through the game config admin API (T35). */
const LobbyPopups = () => (
  <div className="flex-1 flex flex-col p-6 gap-4">
    <ConfigKeyEditor<PopupsConfig>
      configKey="popups"
      title="Lobby popups"
      intro="Surface an event, an offer or the Battle Pass as a popup on the Lobby. Closing it returns to the Lobby. Changes apply at the next Lobby visit, never mid-match."
      checks={popupsChecks}
      review={POPUPS_REVIEW}
      renderForm={(props) => <PopupsForm {...props} />}
    />
  </div>
);

export default LobbyPopups;
