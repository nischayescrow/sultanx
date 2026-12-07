# BF35 Starter photo / frame, NFR-001 retired, scene-loading timings — client changes

Backend branch `gdd-build`. Rules: Garage System › Starter Loadout + Equip Slots, Categories #3 / #4 + ID Prefixes, Store Catalog › Player Identity, Game Modes Structure #47–51 (GDD 2026-12-02). Migration `20261202120000-bf35StarterPhotoFrame` (dry run: `node --env-file=.env scripts/bf35-starter-photo-frame-dryrun.mjs`; after `migrate:up`: `scripts/bf35-starter-photo-frame-clear-cache.mjs --yes`).

## 1. PHO-S01 Default Photo and PFR-S01 Default Frame

New hidden Common starter items, never sold: **PHO-S01** = `photo` **901**, **PFR-S01** = `photo_frame` **901** (the `-S##` series, 900 + n). Every account owns and has them equipped (new accounts at creation, existing accounts through the migration; an equipped photo / frame stays). Photo and Photo Frame are **never empty**:

- Every read that used to send `-1` for an empty photo / photo frame now sends **901**: `GET /profile/:id` (`photo_id`, `photo_frame_id`), friend cards, the ladder board rows, the post-match standings / identity, the queue cards (PLY-04 / PLY-07). `name_frame_id` keeps -1 for "none".
- `GET /inventory/user/loadout` → `identity.photo` / `identity.photoFrame` are never null (901 when unset).
- `PATCH /inventory/user/equip` with `{ "slot": "photo" | "photoFrame", "assetId": null }` → **400** `GARAGE_SLOT_REQUIRED` (like character / name frame / title). Equip 901 to go back to the default.
- `GET /inventory/user` (`owned_avatars`, `owned_avatarFrame`) and `GET /inventory/user/items` list them with `itemCode` `PHO-S01` / `PFR-S01`. The Garage shows them as the **first** tile of Photos / Photo Frames (client order).
- Their art is the `starter` config (ADM-15 › Defaults), still sent as `blank_art` / `blankArt` (`photo` = `profile_100`, `photo_frame` / `photoFrame` = `frame_01`): draw 901 with that key.

Example (`GET /profile/:id`, a Captain with no bought photo):

```json
{ "photo_id": 901, "photo_frame_id": 901, "name_frame_id": 10, "blank_art": { "photo": "profile_100", "photo_frame": "frame_01" } }
```

## 2. NFR-001 Classic Line retired

NFR-001 (`name_frame` 0) is archived in the catalog: hidden, never sold, its id never reused; owners keep it. Its art `Name_frame_1` is now NFR-S01 Starter Line's (`name_frame` 10): draw name frame 10 with `Name_frame_1`.

## 3. Scene loading timings (PLY-11)

New config key `scene_loading` (server config, admin-only edit, reason required), sent in `GET /config/client` → `data.scene_loading`:

```json
{ "scene_loading": { "min_s": "number", "still_loading_s": "number", "load_failed_s": "number" } }
```

```json
{ "scene_loading": { "min_s": 1.5, "still_loading_s": 20, "load_failed_s": 45 } }
```

`min_s`: PLY-11 stays at least this long. `still_loading_s`: the tip line becomes 'Still loading… This is taking longer than usual.' `load_failed_s`: a match / mode load counts as a disconnect before the start (no penalty; leave the queue with `DELETE /matchmaking/queue` so the others re-queue) and CONNECTION LOST shows; the back-to-Lobby load keeps waiting.

## Unity checklist

- [ ] Draw photo / frame 901 with the `blank_art` keys; treat a stray -1 the same (old cache).
- [ ] Garage › Identity: PHO-S01 / PFR-S01 first in Photos / Photo Frames; no empty / "Default photo" plaque.
- [ ] Name frame 10 (NFR-S01) draws `Name_frame_1`.
- [ ] PLY-11 reads `scene_loading` (defaults 1.5 / 20 / 45 s when missing).
