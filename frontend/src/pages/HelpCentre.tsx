import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import HelpCentreForm from "../features/game-config/components/HelpCentreForm";
import type { HelpCentreConfig } from "../features/game-config/game-config.type";

/** Help Centre (DriftGame `help_centre` key, ADMIN only; SET-16, BF85): the link on each article and the store URLs. */
const HelpCentre = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<HelpCentreConfig>
      configKey="help_centre"
      title="Help Centre"
      intro="Choose the link each article shows (Contact the store or Manage subscriptions) and the Apple and Google Play pages they open. Changes reach Captains the next time they open the Help Centre."
      renderForm={(props) => <HelpCentreForm {...props} />}
    />
  </div>
);

export default HelpCentre;
