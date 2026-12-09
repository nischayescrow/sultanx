# BF44 HUD Layout editor (SET-05, SET-06, HUD-01c) — client changes

Backend branch `Update-Back-as-per-GDD`. Rules: GDD Settings › Rules #2 / #9, sheets HUD Layout and Defaults; UI Screen List SET-05 / SET-06 / HUD-01 (UI Rules › HUD controls); Maulik §128. The layout is display and input placement only: it never reaches scoring.

## 1. `GET /settings` / `PATCH /settings` → `data.hudLayout`

```json
{
  "hudLayout": {
    "version": 1,
    "updatedAt": "2026-12-09T10:00:00.000Z",
    "items": [
      { "id": "handbrake", "anchor": "BL", "x": 540.5, "y": 338.5, "scale": 1, "opacity": 1 },
      { "id": "speedGauge", "anchor": "TR", "x": 294.5, "y": 263.5, "scale": 1.15, "opacity": 1 }
    ]
  }
}
```

- `null` = no saved layout: every item uses its designed default (SET-05 row shows **Default**).
- Field names follow the GDD Saved data (`hudLayout`, `updatedAt`), not the snake_case of the other settings sections.
- `anchor` = the item's nearest corner (`TL` / `TR` / `BL` / `BR`); `x`, `y` = the item's centre offset from that corner in 1920×1080 reference px. The centre is the item's at 100 %; the item grows from its own corner on the anchor side (Maulik's hand-off §2, canvas 7 HudLayout-Master), so a scaled item's centre moves away from the anchor. The server only stores the numbers.
- An id the client doesn't know, or one missing from `items`, uses that item's default (Saved data #4).

## 2. Saving (SET-06 SAVE)

`PATCH /settings` with `{ "hudLayout": { version, updatedAt, items } }`, the whole layout every time.

| Field | Rule |
|---|---|
| `version` | integer ≥ 1 (send `1`) |
| `updatedAt` | ISO 8601, when the Captain pressed SAVE on the device |
| `items` | ≤ 9, each id once |
| `id` | `steerLeft`, `steerRight`, `steerWheel`, `gas`, `brake`, `handbrake`, `minimap`, `speedGauge`, `standings` |
| `anchor` | `TL` / `TR` / `BL` / `BR` |
| `x` | 0–1920 |
| `y` | 0–1080 |
| `scale` | 0.85–1.30; `speedGauge` and `standings` 1.00–1.30 |
| `opacity` | 0.40–1.00 |

- Any bad field → **400** and nothing of the layout is stored (whole-object check).
- **Newest wins** (Editor rule 10): the server keeps its copy when it is newer than the one sent and replies with it. Always adopt `data.hudLayout` from the reply into the device copy.
- A device clock ahead of the server is capped at the server's time, so a wrong phone clock can't lock the layout.
- Save on the device first, then the server. On launch / Settings open: take whichever of the device copy and `data.hudLayout` has the newer `updatedAt`; if the device copy is newer, PATCH it.

## 3. Drift button side removed

- `controls.drift_button` is gone from GET and PATCH. Sending it now gets **400** (the API refuses unknown fields), so SET-05 must stop sending it.
- Migration `20261209120000-bf44HudLayout` (dev DB, run on the go-ahead): a left-handed Captain with no saved layout gets the designed layout **mirrored** once (8 items; the steering wheel has no default yet, Ashish §78), then `controls.driftButtonSide` is removed from every doc. Dry run `scripts/bf44-hud-layout-dryrun.mjs`; afterwards `scripts/bf44-hud-layout-clear-cache.mjs --yes` drops the cached settings docs.
- Client side, for a device that still holds an old local "drift button = Left" and gets `hudLayout: null`: apply MIRROR once and save (Maulik §128).

## 4. Defaults (server copy)

`src/modules/settings/data/hud-layout.json` (canvas 7 HudLayout-Master = canvas 2 HUD-Chrome-Master, 2026-12-09). The server uses them only for the migration; the client keeps its own defaults from the HUD prefabs.

| Item | Anchor | x | y | Min size |
|---|---|---|---|---|
| steerLeft | BL | 181 | 141 | 85 % |
| steerRight | BL | 370 | 141 | 85 % |
| steerWheel | — (no board yet; hand-off: BL, centre of the steer pair 275.5, 141, size per its HUD design) | | | 85 % |
| gas | BR | 195 | 201 | 85 % |
| brake | BR | 414.5 | 159 | 85 % |
| handbrake | BR | 540.5 | 338.5 | 85 % |
| minimap | TL | 297 | 270 | 85 % |
| speedGauge | TR | 294.5 | 263.5 | 100 % |
| standings | TR | 280 | 580.5 | 100 % |
