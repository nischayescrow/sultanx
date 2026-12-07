import { useCallback, useEffect, useState } from "react";
import { fetchLiveCounts } from "../game-config/services/game-config.service";
import type { LiveCounts } from "./overview.type";

/**
 * BF34a #1: live counts for the ADM-03c mode-off preview and ADM-08b "Impact now".
 * Read once when `open` turns true; `refresh` reads again (the game serves a 15 s snapshot).
 */
export function useLiveCounts(open: boolean) {
  const [counts, setCounts] = useState<LiveCounts | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(() => {
    setLoading(true);
    setFailed(false);
    fetchLiveCounts()
      .then((res) => setCounts(res.data.data))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);

  return { counts, failed, loading, refresh };
}

/** "[N]" until the counts arrive, "—" when the read failed. */
export const countText = (n: number | undefined, failed: boolean) =>
  n !== undefined ? n.toLocaleString() : failed ? "—" : "…";

/** "Counts as of 14:05:12 · refreshed every 15 s" (server clock instant, shown in local time). */
export const countsAsOf = (counts: LiveCounts | null) =>
  counts ? `Counts as of ${new Date(counts.at).toLocaleTimeString()} · up to ${counts.ttl_s} s old` : "";
