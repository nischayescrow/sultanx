import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import { countText, countsAsOf, useLiveCounts } from "../../overview/useLiveCounts";
import type { ModeLiveCounts } from "../../overview/overview.type";
import type { LocalizedText } from "../game-config.type";

/** Board copy for ADM-03c "Turn off [MODE]" (Admin canvas config master). Phase 1 is English only. */
export const MODE_OFF_COPY = {
  title: (name: string) => `Turn off ${name}`,
  intro: "Check what players see before you publish. Turning it back on restores the mode at once, with no app update.",
  notQueued: "Players not in a queue",
  showLocked: "Show 'Temporarily Unavailable'",
  hideTile: "Hide the tile",
  message: "Admin message on the tile",
  noMessage: "No message set · edit the mode to add one",
  everyoneElse: "Everyone else",
  rows: (name: string): { key: keyof Omit<ModeLiveCounts, "mode" | "matches_forming">; label: string; what: string }[] => [
    {
      key: "in_queue",
      label: `In the ${name} queue`,
      what: "Removed with 'This mode is temporarily unavailable. You have not been matched.' OK returns to Mode Select. No penalty.",
    },
    { key: "matches_running", label: "Matches running", what: "Finish normally (Auto and Custom). No new match starts." },
    { key: "custom_rooms_not_started", label: "Custom rooms, not started", what: "Close at once." },
    {
      key: "custom_rooms_running",
      label: "Custom rooms, match running",
      what: `Close after that match. New ${name} rooms are blocked.`,
    },
  ],
  failed: "Live counts could not be read. You can still turn the mode off.",
  staged: "Staged: publish the page to apply it.",
  cancel: "Cancel",
} as const;

type WhenOff = "hidden" | "locked";

/**
 * ADM-03c mode-off impact preview (BF34a #1): what players see, with live
 * counts per group from the game (`/admin/overview/live`, 15 s snapshot).
 * Confirming stages both room switches off plus the tile choice; the page's
 * Publish (with its reason and audit row) applies it.
 */
const ModeOffDialog = ({
  open,
  modeKey,
  name,
  whenOff,
  message,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  modeKey: string;
  name: string;
  whenOff: WhenOff;
  message: LocalizedText | null;
  onCancel: () => void;
  onConfirm: (whenOff: WhenOff) => void;
}) => {
  const live = useLiveCounts(open);
  const [tile, setTile] = useState<WhenOff>(whenOff);
  useEffect(() => {
    if (open) setTile(whenOff);
  }, [open, whenOff]);
  const row = live.counts?.modes.find((m) => m.mode === modeKey);

  return (
    <Dialog open={open} onClose={onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>{MODE_OFF_COPY.title(name)}</DialogTitle>
      <DialogContent className="flex flex-col gap-3">
        <p className="text-sm text-slate-600">{MODE_OFF_COPY.intro}</p>

        <div className="flex flex-col gap-1">
          <p className="font-semibold text-sm">{MODE_OFF_COPY.notQueued}</p>
          <RadioGroup row value={tile} onChange={(e) => setTile(e.target.value as WhenOff)}>
            <FormControlLabel value="locked" control={<Radio size="small" />} label={MODE_OFF_COPY.showLocked} />
            <FormControlLabel value="hidden" control={<Radio size="small" />} label={MODE_OFF_COPY.hideTile} />
          </RadioGroup>
          {tile === "locked" && (
            <p className="text-sm">
              <span className="text-slate-500">{MODE_OFF_COPY.message}: </span>
              {message?.en?.trim() ? message.en : <span className="text-slate-500">{MODE_OFF_COPY.noMessage}</span>}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-sm">{MODE_OFF_COPY.everyoneElse}</p>
            <Button size="small" onClick={live.refresh} disabled={live.loading}>Refresh</Button>
          </div>
          <dl className="flex flex-col gap-2 text-sm">
            {MODE_OFF_COPY.rows(name).map((r) => (
              <div key={r.key} className="border-t border-slate-100 pt-2">
                <dt className="font-semibold">
                  {r.label} · {countText(row?.[r.key], live.failed)}
                </dt>
                <dd className="text-slate-600">{r.what}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-500">{live.failed ? MODE_OFF_COPY.failed : countsAsOf(live.counts)}</p>
        </div>
        <p className="text-xs text-slate-500">{MODE_OFF_COPY.staged}</p>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{MODE_OFF_COPY.cancel}</Button>
        <Button color="error" variant="contained" onClick={() => onConfirm(tile)}>
          {MODE_OFF_COPY.title(name)}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ModeOffDialog;
