import { useEffect, useState } from "react";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import MissionBoardsForm from "../features/game-config/components/MissionBoardsForm";
import type { EconomyConfig, MissionBoardsConfig } from "../features/game-config/game-config.type";
import { MISSION_REVIEW, missionBoardChecks, type MissionRcTable } from "../features/game-config/missionBoardChecks";
import { fetchGameConfigKey } from "../features/game-config/services/game-config.service";

/** ADM-48 Mission boards (DriftGame `mission_boards` key; LEAD approves a live pass). */
const MissionBoards = () => {
  const [rcTable, setRcTable] = useState<MissionRcTable | null>(null);
  useEffect(() => {
    fetchGameConfigKey<EconomyConfig>("economy")
      .then((res) => setRcTable(res.data.data.active.payload.mission_rc_table ?? null))
      .catch(() => setRcTable(null));
  }, []);
  return (
    <div className="flex-1 flex flex-col p-6">
      <ConfigKeyEditor<MissionBoardsConfig>
        configKey="mission_boards"
        title="Mission boards"
        intro="Each pass's 28-day daily board and 4 weekly boards. BPXP per mission is edited here; RC comes from the difficulty values in Economy values (ADM-42)."
        allowJson={false}
        renderForm={(props) => <MissionBoardsForm {...props} />}
        checks={(value) => missionBoardChecks(value, rcTable)}
        review={MISSION_REVIEW}
      />
    </div>
  );
};

export default MissionBoards;
