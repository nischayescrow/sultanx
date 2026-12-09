import { useEffect, useState } from "react";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import toast from "react-hot-toast";
import ConfigKeyEditor from "../features/game-config/components/ConfigKeyEditor";
import LobbyBackgroundForm, { LobbyBgThumb } from "../features/game-config/components/LobbyBackgroundForm";
import type { LobbyBackgroundConfig, LobbyBackgroundsView } from "../features/game-config/game-config.type";
import { fetchLobbyBackgrounds } from "../features/game-config/services/game-config.service";
import { LOBBY_BG_REVIEW, backgroundName, lobbyBackgroundChecks } from "../features/game-config/lobby-background";
import { fmtRiyadh, httpStatus } from "../features/game-config/datetime";
import { apiError } from "../features/push-notification/push-notification.type";

/**
 * ADM-51 Lobby background (Lobby Config #33–35; BF42): the game
 * `lobby_background` key through the game config admin API (T35), plus
 * "Showing now" from the game (`/config/admin/lobby-backgrounds`).
 */
const LobbyBackground = () => {
  const [view, setView] = useState<LobbyBackgroundsView | null>(null);

  const load = () =>
    fetchLobbyBackgrounds()
      .then((res) => setView(res.data.data))
      .catch((error: unknown) => {
        if (httpStatus(error) !== 401) toast.error(apiError(error));
      });

  useEffect(() => {
    fetchLobbyBackgrounds()
      .then((res) => setView(res.data.data))
      .catch((error: unknown) => {
        if (httpStatus(error) !== 401) toast.error(apiError(error));
      });
  }, []);

  const list = view?.backgrounds ?? null;
  const name = (key: string) => backgroundName(key, list ?? []);
  // Server time from the game; 0 until it loads (New schedule waits for the list too).
  const now = view ? Date.parse(view.now) : 0;

  return (
    <div className="flex-1 flex flex-col p-6 gap-4">
      <Paper variant="outlined" className="p-4 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">Showing now</p>
          {view && (
            <Chip
              size="small"
              color={view.live.source === "schedule" ? "info" : "warning"}
              label={view.live.source === "schedule" ? "Schedule" : "Manual"}
            />
          )}
        </div>
        {view ? (
          <div className="flex flex-wrap items-start gap-6">
            <div className="w-[480px] max-w-full">
              <LobbyBgThumb bgKey={view.live.key} alt={`${name(view.live.key)} background`} />
            </div>
            <div className="grid flex-1 basis-[420px] content-start gap-1 text-sm md:grid-cols-[140px_1fr]">
              <span className="text-slate-500">Background</span>
              <span className="font-medium">
                {name(view.live.key)} · <span className="font-mono text-xs">{view.live.key}</span>
              </span>
              <span className="text-slate-500">Source</span>
              <span>
                {view.live.source === "schedule"
                  ? `Schedule · until ${fmtRiyadh(view.live.ends_at)}`
                  : "Manual · no schedule live"}
              </span>
              <span className="text-slate-500">Next schedule</span>
              <span>{view.next ? `${name(view.next.key)} · ${fmtRiyadh(view.next.start_at)}` : "None"}</span>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Loading…</p>
        )}
      </Paper>
      <ConfigKeyEditor<LobbyBackgroundConfig>
        configKey="lobby_background"
        title="Lobby background"
        intro="Pick the Lobby background from the backgrounds in the build. A live schedule shows first; otherwise the manual background shows. Changes apply at the next Lobby visit, never mid-match."
        checks={lobbyBackgroundChecks(list)}
        review={LOBBY_BG_REVIEW}
        onSaved={() => void load()}
        renderForm={(props) => <LobbyBackgroundForm {...props} backgrounds={list} now={now} />}
      />
    </div>
  );
};

export default LobbyBackground;
