# BF54 HUD layout per mode (SET-05, SET-06i–o, HUD-13) — client changes

Backend branch `gdd-build`. Rules: GDD 2026-12-12 (b), Settings › Rules #9 and the HUD Layout sheet (Movable items #4 / #9 / #10, LAYOUT PER MODE, Editor rules #1 / #2 / #5–#10 / #14 / #15, Saved data #1 / #4–#6), Defaults; UI Screen List SET-05, SET-06, HUD-13, UI Rules › HUD controls. User decision 2026-12-12: each mode saves **one steering choice** (the steer pair or the wheel). This replaces the BF44 shape in `bf44-hud-layout-client-changes.md` §1–2. The layout is display and input placement only: it never reaches scoring.

## 1. `GET /settings` / `PATCH /settings` → `data.hudLayout` (always version 2)

Schema:

```json
{
  "hudLayout": {
    "version": "number",
    "updatedAt": "string",
    "modes": {
      "duel": { "mirror": "boolean", "items": [ { "id": "string", "anchor": "string", "x": "number", "y": "number", "scale": "number", "opacity": "number" } ] },
      "elimination": { "mirror": "boolean", "items": [] },
      "driftClub": { "mirror": "boolean", "items": [] },
      "training": { "mirror": "boolean", "items": [] },
      "royalChase": { "mirror": "boolean", "items": [] },
      "dhc": { "mirror": "boolean", "items": [] }
    }
  }
}
```

Example:

```json
{
  "hudLayout": {
    "version": 2,
    "updatedAt": "2026-12-12T10:00:00.000Z",
    "modes": {
      "elimination": {
        "mirror": false,
        "items": [
          { "id": "gas", "anchor": "BR", "x": 195, "y": 201, "scale": 1.1, "opacity": 0.8 },
          { "id": "standings", "anchor": "TR", "x": 280, "y": 580.5, "scale": 1.15, "opacity": 1 }
        ]
      },
      "driftClub": {
        "mirror": true,
        "items": [
          { "id": "exitCar", "anchor": "BL", "x": 195, "y": 470, "scale": 0.85, "opacity": 1 }
        ]
      }
    }
  }
}
```

- `null` = no saved layout: every mode uses its own default (SET-05 row **Default**).
- A mode key missing from `modes`, or an id missing from a mode's `items` = that mode's default for the item (Saved data #4).
- `mirror` = MIRROR on for that mode. Items are stored **as shown** (anchor + offset already flipped). `mirror` decides the toggle state and makes a missing item use its mirrored default.
- `anchor`, `x`, `y` as in BF44: nearest corner and centre offset in 1920×1080 reference px; the item grows from its anchor corner.
- A **version 1** layout stored by a BF44 build is read as version 2 (copied to every mode, see §3). GET never returns version 1.

## 2. Saving (SET-06 SAVE: every mode changed in the visit, all modes together)

`PATCH /settings` with `{ "hudLayout": { "version": 2, "updatedAt", "modes" } }`, the whole object each time (send every mode you have, not only the changed ones).

| Field | Rule |
|---|---|
| `version` | `2` (`1` still taken from BF44 builds, see §3) |
| `updatedAt` | ISO 8601, when the Captain pressed SAVE on the device |
| `modes` | object; keys only `duel`, `elimination`, `driftClub`, `training`, `royalChase`, `dhc` |
| mode | `{ mirror: boolean, items: [] }`, nothing else |
| `items` | at most **9** per mode, each id once |
| ids per mode | `duel`: steer, gas, brake, handbrake, minimap, speedGauge · `elimination` / `royalChase` / `dhc`: + standings · `driftClub`: + standings, exitCar · `training`: steer, gas, brake, handbrake only |
| steer | `steerLeft` + `steerRight` together, **or** `steerWheel`; never both, never one arrow alone |
| `anchor` | `TL` / `TR` / `BL` / `BR` |
| `x` / `y` | 0–1920 / 0–1080 |
| `scale` | 0.85–1.30; `speedGauge`, `standings` 1.00–1.30 |
| `opacity` | 0.40–1.00 |

- Any bad field, unknown mode key or wrong id for a mode → **400** and nothing is stored (Validation #6: the phone keeps its copy).
- Newest wins and the clock cap work as in BF44; always adopt `data.hudLayout` from the reply.
- The server does not check overlaps or locked zones (the editor does).

## 3. Version 1 → version 2 (Migration #5)

The same copy on read (GET), on a version 1 PATCH (an old BF44 build) and in migration `20261212140000-bf54HudLayoutV2` (dev DB, run on Nischay's go-ahead; idempotent; `down` restores the version 1 copy kept in `bf54.hudLayoutV1` where nobody saved since):

- The version 1 items go to every mode; each mode keeps only the ids it has.
- Only the Captain's steering choice is kept (`controls.steering`; on a PATCH that also changes steering, the new choice). A lone steer arrow is dropped.
- `mirror` = the gas on the left (how the BF44 editor read MIRROR).
- EXIT CAR is not listed (it starts at its default).
- A standings item still on its version 1 default spot (or its mirror) gets Drift Club's own default spot (left 100, top 456) in `driftClub`; size and opacity are copied.
- `updatedAt` is kept.

The client does the same copy for a version 1 device file, then saves it on the device as version 2.

## 4. Defaults (server copy, `src/modules/settings/data/hud-layout.json` › `v2`)

The client keeps its own defaults from the HUD prefabs; the server uses these only for the migration.

| Item | Mode | Anchor | x | y | Min size |
|---|---|---|---|---|---|
| exitCar | driftClub | BR | 195 | 470 | 85 % (150 px thumb, right 120, bottom 395) |
| standings | driftClub | TL | 310 | 586.5 | 100 % (420 × 261, left 100, top 456) |
| standings | elimination, royalChase, dhc | TR | 280 | 580.5 | 100 % |

Every other item: the BF44 defaults (same spot in every mode).

## Unity checklist

- [ ] Parse `hudLayout` v2 (`modes`); keep reading a v1 device file and convert it once (§3).
- [ ] SAVE sends `{ version: 2, updatedAt, modes }` with every mode the device has.
- [ ] Each mode HUD applies `modes[<mode>]`; a missing mode / item = that mode's default (mirrored when `mirror`).
- [ ] Drift Club EXIT CAR (`exitCar`) is its own item; it no longer follows the gas.
- [ ] Send only the current steering choice's items per mode.
- [ ] Royal Chase and DHC have no HUD in the game yet: their layouts are saved and edited only.
