import { useState } from "react";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";

/**
 * Maintenance windows and app version gates (DriftGame `maintenance` and
 * `version_policy` keys). Read-only here until the game server pushes live
 * alerts for admin changes (backend/docs/driftgame-handoff.md #10).
 */
const MaintenanceVersion = () => {
  const [tab, setTab] = useState(0);
  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <Tabs value={tab} onChange={(_event, next: number) => setTab(next)}>
        <Tab label="Maintenance" />
        <Tab label="App versions" />
      </Tabs>
      {tab === 0 ? (
        <ConfigKeyEditor key="maintenance" configKey="maintenance" title="Maintenance" />
      ) : (
        <ConfigKeyEditor key="version_policy" configKey="version_policy" title="App versions" />
      )}
    </div>
  );
};

export default MaintenanceVersion;
