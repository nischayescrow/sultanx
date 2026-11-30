import { useState } from "react";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import LobbyForm, {
  ClubRoomsForm,
  LOBBY_REVIEW,
  clubRoomsChecks,
  lobbyChecks,
} from "../features/game-config/components/LobbyForm";
import CarGrabForm, {
  CAR_GRAB_REVIEW,
  carGrabChecks,
} from "../features/game-config/components/CarGrabForm";
import type { CarGrabConfig, LobbyConfig as LobbyPayload } from "../features/game-config/game-config.type";

/**
 * Lobby Config (Admin): the Modes table (ADM-03) and one Drift Club tab
 * (ADM-05) with the rooms and the Car Grab settings. Rooms live in the
 * `lobby` key and Car Grab in `club_car_grab`, so each has its own Publish.
 */
const LobbyConfig = () => {
  const [tab, setTab] = useState(0);
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <Tabs value={tab} onChange={(_event, next: number) => setTab(next)}>
        <Tab label="Modes" />
        <Tab label="Drift Club" />
      </Tabs>
      {tab === 0 ? (
        <ConfigKeyEditor<LobbyPayload>
          key="lobby"
          configKey="lobby"
          title="Lobby Config"
          intro="Turn modes on or off and tune queues and rooms without an app update. Scoring, rewards and player counts are design changes and are not set here."
          checks={lobbyChecks}
          review={LOBBY_REVIEW}
          renderForm={(props) => <LobbyForm {...props} onOpenClub={() => setTab(1)} />}
        />
      ) : (
        <>
          <ConfigKeyEditor<LobbyPayload>
            key="lobby-club"
            configKey="lobby"
            title="Drift Club rooms"
            intro="Public room settings. Public (Auto) rooms and Custom room creation switch the Drift Club tile on the Mode Select."
            checks={clubRoomsChecks}
            review={LOBBY_REVIEW}
            renderForm={(props) => <ClubRoomsForm {...props} />}
          />
          <ConfigKeyEditor<CarGrabConfig>
            key="club_car_grab"
            configKey="club_car_grab"
            title="Car Grab"
            intro="Drift Club Car Grab & Swap: which promoted cars appear and how often."
            checks={carGrabChecks}
            review={CAR_GRAB_REVIEW}
            renderForm={(props) => <CarGrabForm {...props} />}
          />
        </>
      )}
    </div>
  );
};

export default LobbyConfig;
