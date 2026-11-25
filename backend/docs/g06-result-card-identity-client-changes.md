# G06 · Post-match result cards show each Captain's identity: client changes

GDD: Rank Rewards (TTL-013 "Every surface: lobby, pre-race, leaderboard, post-match"), Garage System › Starter Loadout (BF11 blank photo / frame), Player Profile #7 (the car selected in the Garage). Screens: PST-01 / 02 / 03 result cards (Duel head-to-head, Elimination podium + rows), PST-11 Training, PST-12 Drift Club, PST-17a / 17b.

The result cards showed the board's sample photo, gold frames, "Al-Amir" title and "Desert Stallion" / "Falcon GT" car for every Captain. The match result now carries every seat's identity, read when the match settles.

## `GET /matches/:id/result` · `standings[]` (added fields)

Every row (Captains and bots) gains:

| Field | Type | Meaning |
|---|---|---|
| `photo_id` | number | Equipped photo asset id; **-1 = none** (0 is a real item, BF10) |
| `photo_frame_id` | number | Equipped photo frame; -1 = none |
| `name_frame_id` | number | Equipped name frame; -1 = none |
| `title` | `{ id, name }` or null | Equipped Player Title; `name` from the item master (EN) |
| `car` | `{ car_id, skin_id, name }` or null | The car selected in the Garage (car model id, skin id or null, model name) |

The result also gains `blank_art: { photo, photo_frame }`: the art keys an empty photo / photo frame shows (config `starter`, as on the profile and friend reads).

The result also gains `identity`: the same five fields for the Captain the result belongs to. Training and Drift Club results have **no standings row** for the summary card (PST-11 / PST-12): that card reads `identity`.

Results settled before this change have none of these fields: show the blank identity (grey photo, plain frame, plain plates) and no car name.

### Schema

```json
{
  "standings": [
    {
      "slot": "number", "player_id": "string", "display_name": "string", "drift_points": "number",
      "position": "number | null", "rank": "string", "bot": "boolean", "level": "number | null",
      "photo_id": "number", "photo_frame_id": "number", "name_frame_id": "number",
      "title": { "id": "number", "name": "string" },
      "car": { "car_id": "number", "skin_id": "number | null", "name": "string" }
    }
  ],
  "blank_art": { "photo": "string", "photo_frame": "string" },
  "identity": {
    "photo_id": "number", "photo_frame_id": "number", "name_frame_id": "number",
    "title": { "id": "number", "name": "string" },
    "car": { "car_id": "number", "skin_id": "number | null", "name": "string" }
  }
}
```

### Example (illustrative ids)

```json
{
  "standings": [
    {
      "slot": 0, "player_id": "5923653187", "display_name": "Guest#9594240", "drift_points": 0,
      "position": 1, "rank": "salik", "bot": false, "level": 1,
      "photo_id": -1, "photo_frame_id": -1, "name_frame_id": 1000,
      "title": { "id": 2000, "name": "Starter Captain" },
      "car": { "car_id": 4, "skin_id": 1008, "name": "Desert Stallion" }
    }
  ],
  "blank_art": { "photo": "grey_photo", "photo_frame": "plain_frame" }
}
```

Notes:
- The identity is the one equipped **when the match settled** (a later change in the Garage doesn't rewrite old results).
- Bots are leased accounts: their row carries their own equipped items like any Captain's.
- The read never fails the result: a seat that can't be read gets the blank identity (-1 / null).

## Unity checklist

- [ ] Parse the new `standings[]` fields and `blank_art` (absent = blank identity).
- [ ] Every result card (yours and rivals'): photo, photo frame, name frame and title plate from the ids (`CaptainArt`, `ProfileFlow.BindIdentitySlot`), -1 = the blank art; title text = `title.name`; car strip = `car.name`.
- [ ] Elimination rows below the podium: photo, photo frame and name frame the same way.
- [ ] Training / Drift Club summary card (no standings row): the result's `identity`.
- [ ] No board sample art left on the cards (baked card sprites carry no photo, frames or plates).
