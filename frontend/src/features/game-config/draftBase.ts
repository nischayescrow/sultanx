import type { ConfigVersionRow } from "./game-config.type";

/**
 * BF68 B2: may a stored draft seed an editor? A draft remembers the live
 * version it was made from (`baseVersion`). If another version is live now,
 * editing on top of that draft and saving would carry the older copy over the
 * newer live one, so the editor starts from live instead. A draft with no
 * stored base (saved before the field existed) can't be judged and is opened
 * as before. Pure, so the rule can be run on its own with node (the frontend
 * has no test runner).
 */
export const mayDraftSeed = (
  draft: { baseVersion?: number | null },
  activeVersion: number,
): boolean => draft.baseVersion === null || draft.baseVersion === undefined || draft.baseVersion === activeVersion;

type Pickable = Pick<ConfigVersionRow, "version" | "status" | "baseVersion">;

/**
 * Of the drafts ahead of the live version, the newest one that may seed the
 * editor (`seed`), and the newest one that may not (`stale`, made from an
 * older live version; it stays in the history).
 */
export const pickSeedDraft = <R extends Pickable>(
  versions: readonly R[],
  activeVersion: number,
): { seed: R | null; stale: R | null } => {
  const ahead = versions
    .filter((v) => v.status === "draft" && v.version > activeVersion)
    .sort((a, b) => b.version - a.version);
  return {
    seed: ahead.find((v) => mayDraftSeed(v, activeVersion)) ?? null,
    stale: ahead.find((v) => !mayDraftSeed(v, activeVersion)) ?? null,
  };
};

/** What to tell the user when a draft was not opened. */
export const staleDraftMessage = (stale: Pickable, activeVersion: number): string =>
  `Draft v${stale.version} was made from v${stale.baseVersion}, but v${activeVersion} is live now, so it is not opened. You are editing the live version; the draft stays in the history.`;
