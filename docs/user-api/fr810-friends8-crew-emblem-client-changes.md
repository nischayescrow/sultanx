# FR-810: Friends #8 (re-add after a reject) + crew emblem on friend cards and profile — client changes

Source: Update-Back-as-per-GDD `5e70741e` (Kanak, 2026-12-03). GDD: Friends #8, Crew #7 (Ashish 2026-12-03).

## 1. Friends #8: adding back someone whose request you rejected

**Before:** B rejects A's request (a silent reject: A still sees "Pending"). If B later taps Add on A, the server treated
A's old request as a mutual one and they became **friends at once**.

**Now:** a rejected request no longer counts. B's Add sends a **new request** to A, and they become friends only when A
accepts it. A request that is still pending (not rejected) still makes them friends at once (R9 mutual, unchanged).

| Call | Before | Now |
| --- | --- | --- |
| `POST /friends/requests` by B (who rejected A) | `status: "friends"` | `status: "pending"` (new `request_id`) |
| A's `GET /friends/requests` | — | B's request appears in `incoming` |
| A's `relation` for B (search / profile / lists) | `friends` | `pending_in` (wins over A's own old `pending_out`) |
| A accepts (`POST /friends/requests/{id}/accept`) or sends to B | — | friends; every other pending / rejected request between them is deleted |

No field was added, renamed or removed: only the value of `status` / `relation` changes in this flow.

**Edge cases the client should handle:**

- After B re-adds, A can briefly see B in **Received** and A's own old request to B in **Sent**. Both go once A accepts
  (refresh the Sent list on the friendship `accepted` event; no `cancelled` event is sent for the old row).
- If A then rejects B's new request too, both players read `pending_out` and get `409 REQUEST_PENDING` on Add. Either
  one can clear it by cancelling their request from the Sent list and adding again.

### `POST /friends/requests` response

Schema:

```json
{
  "data": {
    "status": "string",
    "request_id": "string",
    "player_id": "string"
  }
}
```

Example (B adds back A after rejecting A):

```json
{
  "data": {
    "status": "pending",
    "request_id": "6750a1c2e4b0a1b2c3d4e5f6",
    "player_id": "1000000008"
  }
}
```

## 2. Crew #7: crew emblem next to the crew tag

The crew's equipped emblem id is now sent wherever the crew tag is shown on a player. Both fields are **added**;
nothing is renamed or removed.

| Where | Field | Value |
| --- | --- | --- |
| Every friend card (`/friends` list, requests, recent, search, profile views, custom-room invite lists) | `crew_emblem_id` | emblem asset id; `null` without a crew |
| `GET /profile/{playerId}` → `crew` | `emblemId` | emblem asset id (`crew` itself is `null` without a crew) |

Note the casing differs: the friend card uses `crew_emblem_id` (snake_case, like the other card fields), and profile
`crew` uses `emblemId` (camelCase, like the crew endpoints).

### Friend card schema

```json
{
  "player_id": "string",
  "username": "string",
  "photo_id": "number",
  "photo_frame_id": "number",
  "name_frame_id": "number",
  "blank_art": { "photo": "string", "photo_frame": "string" },
  "level": "number",
  "rank": { "rank_id": "number", "name": "string", "sub_tier": "number" },
  "crew_tag": "string | null",
  "crew_emblem_id": "number | null",
  "renamed": "object | null"
}
```

Example:

```json
{
  "player_id": "1000000008",
  "username": "Yousef Haddad",
  "photo_id": 901,
  "photo_frame_id": 901,
  "name_frame_id": -1,
  "blank_art": { "photo": "profile_100", "photo_frame": "frame_01" },
  "level": 12,
  "rank": { "rank_id": 6, "name": "SALIK", "sub_tier": 2 },
  "crew_tag": "FALC",
  "crew_emblem_id": 7,
  "renamed": null
}
```

### Profile `crew` schema

```json
{
  "crew": {
    "id": "string",
    "tag": "string",
    "name": "string",
    "emblemId": "number"
  }
}
```

Example:

```json
{
  "crew": {
    "id": "6750a1c2e4b0a1b2c3d4e5f7",
    "tag": "FALC",
    "name": "Desert Falcons",
    "emblemId": 7
  }
}
```

## Unity checklist

- [ ] Add friend: handle `status: "pending"` when adding back a player whose request you rejected (show "Request sent",
  not "Friends").
- [ ] Relation badge: `pending_in` (Accept / Reject) can now show for a player you also have an old request to.
- [ ] Refresh the Sent list on the friendship `accepted` event (the old rejected request is deleted with no `cancelled`
  event).
- [ ] Both sides stuck on "Pending" after a double reject: Cancel from the Sent list then Add again must work.
- [ ] Friend card model: add `int? crew_emblem_id`; draw the emblem beside `crew_tag` (hide it when null).
- [ ] Profile crew model: add `int? emblemId`; draw the emblem beside the tag (null from an older server: hide it).
