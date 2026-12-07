# Crew rows: the Captain's photo, photo frame and name frame — client changes

**Why (user report 2026-12-03):** Crew › Members, Chat, Requests, Invite, Make Leader and the public crew's top members drew
the board's sample face, frame and plate, while the Lobby card showed the Captain's equipped (starter) items. The crew
endpoints sent only the legacy `avatar_id` / `equipped_avatarFrame` / `equipped_nameFrame`.

**What changed:** every crew player row now also sends the identity ids the friend cards send (`identityIds()` in
`catalog/starter-identity.ts`): the UI 2 ids first, else the legacy ones; photo / photo frame never empty (PHO-S01 /
PFR-S01 = 901), name frame `-1` = none. All fields are **added**; nothing is renamed or removed (old clients keep working).

| Source (service) | Rows | Added fields |
| --- | --- | --- |
| `CrewService.toViewerDetail` (crew detail `members[]`) | `CrewDetailMember` | `photo_id`, `photo_frame_id`, `name_frame_id` |
| `CrewMemberService` members list | member rows | same |
| `CrewJoinRequestService.listJoinRequests` `requests[]` | join requests | same |
| `CrewJoinRequestService` invite targets (friends / recent) | target rows | same |
| socket `crew:join:requested` | the requester | same |
| `CrewSeasonScoreService` summary `contributors[]` (public crew top members) | contributors | same |
| `CrewChatService` message `sender` (history + live messages) | message sender | `photo_id`, `photo_frame_id` |

## Schema (one member row)

```json
{
  "id": "string",
  "first_name": "string",
  "avatar_id": "number",
  "equipped_avatarFrame": "number",
  "equipped_nameFrame": "number",
  "photo_id": "number",
  "photo_frame_id": "number",
  "name_frame_id": "number",
  "equipped_title": "object",
  "rank_text": "string",
  "rank_id": "number",
  "level": "number",
  "role": "number",
  "isMe": "boolean",
  "live_status": "number",
  "season_rxp": "number",
  "ranked_matches": "number",
  "qualified": "boolean"
}
```

## Example

```json
{
  "id": "1000000008",
  "first_name": "Yousef Haddad",
  "avatar_id": 901,
  "equipped_avatarFrame": 901,
  "equipped_nameFrame": 10,
  "photo_id": 901,
  "photo_frame_id": 901,
  "name_frame_id": 10,
  "equipped_title": { "20": "Starter Captain" },
  "rank_text": "SALIK",
  "rank_id": 6,
  "level": 12,
  "role": 2,
  "isMe": false,
  "live_status": 1,
  "season_rxp": 0,
  "ranked_matches": 0,
  "qualified": false
}
```

## Unity checklist

- [x] `CrewMemberInfo`, `CrewJoinReq`, `CrewTargetRow` carry `int? photo_id, photo_frame_id, name_frame_id`;
  `CrewChatSender` carries `int? photo_id, photo_frame_id` (null from an older server: fall back to the legacy fields).
- [x] Every crew row draws them through `CaptainArt` (`ProfileFlow.BindIdentitySlot`): Members, Online now, Requests,
  Invite targets, Make Leader popup, top members, chat bubbles.
- [x] The row sprites no longer carry the board's sample (`tools/ui_refs/crew_identity.py`), the prefabs have live
  Photo / PhotoFrame / NameFrame images.
- No `blank_art` on crew rows: the client uses the starter art keys from the last profile / friend read (or the shipped
  defaults `profile_100` / `frame_01`).
