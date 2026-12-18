import { ROLE_LABEL } from "../lib/access/role-labels";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import HeaderLinks from "../features/game-config/components/HeaderLinks";
import EconomyForm, { economyChecks } from "../features/game-config/components/EconomyForm";
import RentalsForm from "../features/game-config/components/RentalsForm";
import type {
  EconomyConfig,
  StoreRentalsKey,
} from "../features/game-config/game-config.type";

/**
 * ADM-42 Economy values: the DriftGame `economy` key, then the Rentals and
 * Test Drive section (`store.rentals`, Car Trial & Rental).
 */
const Economy = () => (
  <div className="flex-1 flex flex-col gap-6 p-6">
    <HeaderLinks links={["audit"]} />
    <ConfigKeyEditor<EconomyConfig>
      configKey="economy"
      title="Economy values"
      intro="The RC numbers the server reads from config. They are design values: change the GDD first, then publish here with the GDD reference."
      requireGddRef
      checks={economyChecks}
      review={{
        applies: "Next completed match · never mid-match",
        whoEdits: "Design or Admin",
        review: ROLE_LABEL.design,
      }}
      renderForm={(props) => <EconomyForm {...props} />}
    />
    <ConfigKeyEditor<StoreRentalsKey>
      configKey="store"
      title="Rentals and Test Drive"
      intro="Car Trial & Rental. These values live in the store key: saving makes a new version of the whole key, and only the rentals values change here. Change the GDD first, then publish with the GDD reference."
      requireGddRef
      review={{
        approval:
          `Rental prices: ${ROLE_LABEL.lead} approves before they go live. Test Drive minutes and lead times: one admin, no second approval`,
      }}
      renderForm={(props) => <RentalsForm {...props} />}
    />
  </div>
);

export default Economy;
