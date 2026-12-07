import * as z from 'zod';

/**
 * `scene_loading` key (BF35 · Game Modes Structure #47–49, #51; GDD
 * 2026-12-02): the PLY-11 Scene Loading timings, server config values.
 * - `min_s`: the screen stays at least this long, so it never flashes on and
 *   off (#47: 1.5 s);
 * - `still_loading_s`: after this long the tip line reads 'Still loading…
 *   This is taking longer than usual.' (#48: 20 s);
 * - `load_failed_s`: after this long a match or mode load counts as a
 *   disconnect before the start (#37: no penalty, the others re-queue) and
 *   CONNECTION LOST shows (#49: 45 s). A back-to-Lobby load keeps waiting.
 * Sent to the client in `GET /config/client` (`scene_loading`).
 */
export const sceneLoadingSchema = z
  .strictObject({
    min_s: z.number().min(0).max(10),
    still_loading_s: z.number().int().min(5).max(120),
    load_failed_s: z.number().int().min(10).max(300),
  })
  .refine((c) => c.still_loading_s > c.min_s, {
    message: 'still_loading_s must be longer than min_s',
    path: ['still_loading_s'],
  })
  .refine((c) => c.load_failed_s > c.still_loading_s, {
    message: 'load_failed_s must be longer than still_loading_s',
    path: ['load_failed_s'],
  });

export type SceneLoadingConfig = z.infer<typeof sceneLoadingSchema>;

/** The GDD values (Game Modes Structure #47–49). */
export const SCENE_LOADING_DEFAULTS: SceneLoadingConfig = {
  min_s: 1.5,
  still_loading_s: 20,
  load_failed_s: 45,
};
