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

/** Modes and Drift Club rooms are one `lobby` payload: both tabs' checks apply to the one Publish. */
const lobbyAllChecks = (value: LobbyPayload) => [...lobbyChecks(value), ...clubRoomsChecks(value)];

/**
 * Lobby Config (Admin): the Modes table (ADM-03) and one Drift Club tab
 * (ADM-05) with the rooms and the Car Grab settings. Rooms live in the
 * `lobby` key and Car Grab in `club_car_grab`, so each has its own Publish.
 *
 * The Modes and Drift Club rooms forms share ONE `lobby` editor, so an edit
 * staged on one tab (e.g. "Turn off Elimination") survives switching tabs and
 * a save makes one draft, not two drafts that undo each other. The Car Grab
 * editor stays mounted while hidden, so its unsaved edits survive too.
 */
const LobbyConfig = () => {
  const [tab, setTab] = useState(0);
  const club = tab === 1;
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <Tabs value={tab} onChange={(_event, next: number) => setTab(next)}>
        <Tab label="Modes" />
        <Tab label="Drift Club" />
      </Tabs>
      <ConfigKeyEditor<LobbyPayload>
        key="lobby"
        configKey="lobby"
        title={club ? "Drift Club rooms" : "Lobby Config"}
        intro={
          club
            ? "Public room settings. Public (Auto) rooms and Custom room creation switch the Drift Club tile on the Mode Select. Modes and rooms publish together."
            : "Turn modes on or off and tune queues and rooms without an app update. Scoring, rewards and player counts are design changes and are not set here."
        }
        checks={lobbyAllChecks}
        review={LOBBY_REVIEW}
        renderForm={(props) =>
          club ? <ClubRoomsForm {...props} /> : <LobbyForm {...props} onOpenClub={() => setTab(1)} />
        }
      />
      <div hidden={!club}>
        <ConfigKeyEditor<CarGrabConfig>
          key="club_car_grab"
          configKey="club_car_grab"
          title="Car Grab"
          intro="Drift Club Car Grab & Swap: which promoted cars appear and how often."
          checks={carGrabChecks}
          review={CAR_GRAB_REVIEW}
          renderForm={(props) => <CarGrabForm {...props} />}
        />
      </div>
    </div>
  );
};

export default LobbyConfig;
