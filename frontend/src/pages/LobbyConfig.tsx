import { useState } from "react";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import LobbyForm from "../features/game-config/components/LobbyForm";
import CarGrabForm from "../features/game-config/components/CarGrabForm";
import type { CarGrabConfig, LobbyConfig as LobbyPayload } from "../features/game-config/game-config.type";

/** Lobby Config (Admin): modes, Drift Club rooms, bot fill, Car Grab. */
const LobbyConfig = () => {
  const [tab, setTab] = useState(0);
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <Tabs value={tab} onChange={(_event, next: number) => setTab(next)}>
        <Tab label="Modes & rooms" />
        <Tab label="Car Grab" />
      </Tabs>
      {tab === 0 ? (
        <ConfigKeyEditor<LobbyPayload>
          key="lobby"
          configKey="lobby"
          title="Lobby Config"
          intro="Turn modes on or off and tune queues and rooms without an app update. Scoring, rewards and player counts are design changes and are not set here."
          renderForm={(props) => <LobbyForm {...props} />}
        />
      ) : (
        <ConfigKeyEditor<CarGrabConfig>
          key="club_car_grab"
          configKey="club_car_grab"
          title="Car Grab"
          intro="Drift Club Car Grab & Swap: which promoted cars appear and how often."
          renderForm={(props) => <CarGrabForm {...props} />}
        />
      )}
    </div>
  );
};

export default LobbyConfig;
