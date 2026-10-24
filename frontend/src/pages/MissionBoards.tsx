import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import MissionBoardsForm from "../features/game-config/components/MissionBoardsForm";
import type { MissionBoardsConfig } from "../features/game-config/game-config.type";

/** ADM-48 Mission boards (DriftGame `mission_boards` key; LEAD approves a live pass). */
const MissionBoards = () => (
  <div className="flex-1 flex flex-col p-6">
    <ConfigKeyEditor<MissionBoardsConfig>
      configKey="mission_boards"
      title="Mission boards"
      intro="Each pass's 28-day daily board and 4 weekly boards. BPXP per mission is edited here; RC comes from the difficulty values in Economy values (ADM-42)."
      allowJson={false}
      renderForm={(props) => <MissionBoardsForm {...props} />}
    />
  </div>
);

export default MissionBoards;
