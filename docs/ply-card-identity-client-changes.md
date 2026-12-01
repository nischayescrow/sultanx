# Matchmaking search / versus cards show each Captain's identity: client changes

GDD: Rank Rewards (TTL-013 "Every surface: lobby, pre-race, leaderboard, post-match"), Garage System › Starter Loadout (BF11 blank photo / frame). Screens: Matchmaking PLY-04 (Drift Duel search / rival / versus), PLY-07 (Elimination), PLY-10.

The search and versus cards showed the board's sample photo (man in a ghutra), gold crescent frame and "Al-Amir" title for every Captain, the player's own card included (user report 2026-12-01, live server). The queue's players now carry each seat's identity, the same way the G06 result cards do (`g06-result-card-identity-client-changes.md`).

## `GET /matchmaking/queue` and the `matchmaking:queue` socket event · `match.players[]` (added fields)

Every row (Captains and bots) gains:

| Field | Type | Meaning |
|---|---|---|
| `photo_id` | number | Equipped photo asset id; **-1 = none** (0 is a real item, BF10) |
| `photo_frame_id` | number | Equipped photo frame; -1 = none |
| `name_frame_id` | number | Equipped name frame; -1 = none |
| `title` | `{ id, name }` or null | Equipped Player Title; `name` from the item master (EN) |

- A bot is a leased bot account: its own equipped items (often none, so the blank art).
- The existing `car` key stays the queued Garage car key (a string or null). The result card's `car` object is not sent here.
- The read never fails the queue: if it fails, every card gets the blank identity (-1 / null).
- An empty photo / photo frame shows the admin's blank art. The client uses the keys from its last profile / friend read (`blank_art`), as the Leaderboard rows do; no `blank_art` block is added here.

### Schema (one row)

```json
{
  "player_id": "string",
  "display_name": "string",
  "level": "number",
  "rank": { "rank": "string", "rank_id": "number" },
  "car": "string",
  "plate": { "country": "string", "code": "string", "number": "string" },
  "you": "boolean",
  "photo_id": "number",
  "photo_frame_id": "number",
  "name_frame_id": "number",
  "title": { "id": "number", "name": "string" }
}
```

### Example (one row)

```json
{
  "player_id": "3746024202",
  "display_name": "MaulikPC123",
  "level": 2,
  "rank": { "rank": "SALIK", "rank_id": 6 },
  "car": "stallion",
  "plate": null,
  "you": true,
  "photo_id": -1,
  "photo_frame_id": 0,
  "name_frame_id": 3,
  "title": { "id": 1, "name": "Starter Captain" }
}
```

Code: `src/modules/matchmaking/matchmaking.service.ts` (`players`, `cardIdentity`), reader `src/modules/match-settle/match-identity.ts` (G06). Tests: `matchmaking.identity.spec.ts`.

## Unity checklist

- [ ] `QueuePlayer` parses `photo_id`, `photo_frame_id`, `name_frame_id`, `title`.
- [ ] Search / versus cards: the identity slots (photo, photo frame, name frame, title plate + title name) bind through `ProfileFlow.BindIdentitySlot`, like the post-match cards; the board's sample art is baked out of the card sprites.
- [ ] The player's own card binds from the profile read before a match forms (searching), then from the row with `you: true`.
- [ ] Rolling candidate cards while searching (the board's sample Captains) keep the blank identity, never the board sample.
