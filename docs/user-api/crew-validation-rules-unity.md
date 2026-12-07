# M11 Crew + Crew Chat — client changes

Backend branch `Update-Back-as-per-GDD`. Rules: GDD Crew System R11 (score), R13 (emblems), R14 (Crew EXP), R15 (season end), R17 (leave / disband); Chat System R6–R9, R14, R16, R18, R20. Boards: UI 2 canvas 6 `Crew-Master` (SOC-12, SOC-13, SOC-14, SOC-15).

All routes need the Bearer token. Crew HTTP errors stay `{ statusCode, message }` with `message` already localised (show it as the toast). Chat refusals carry `code` + `message` (§5), in the socket ack or the HTTP error body.

## 1. What changed for existing calls

| Call | Before | Now |
|---|---|---|
| `POST /crew` | `emblemId` required, any ID from the crew config | `emblemId` optional. Every Crew starts with Rukn (`1`, `CEM-001`); any other ID → 400 "Your crew has not earned this emblem". Send no `emblemId`; the Create screen has no emblem picker. |
| `POST /crew`, `PATCH /crew/:id` (`name`, `tag`) | length and uniqueness only | Also the server word filter (AR + EN). Blocked → 400 "This crew name or tag is not allowed". |
| `PATCH /crew/:id` `{ emblemId }` | any config ID | Leader only, and only an emblem the Crew owns (`GET /crew/emblems`). |
| `DELETE /crew/:id` | Leader could delete a Crew with members | Only when the Leader is the last member; otherwise 400 "A crew can only be disbanded by its last member". Message on success: "Crew disbanded". |
| Leader leaves (`PATCH` `REMOVE` on self) | always refused | Refused while others are in the Crew (transfer first). As the last member it disbands the Crew. |
| `GET /crew/me` | (new) | The caller's Crew as `GET /crew/:id` data, or `{ data: null }` without a Crew. Use it to pick the SOC-12 entry (Find a crew vs the Crew tabs). |
| `GET /crew/emblems` | config list `{ emblemIds }` (no crew needed) | The caller's Crew emblems (§3). Not in a Crew → 400 "You are not in a crew". |
| `GET /crew/leaderboard` | every crew with a score row | Only **listed** crews (3+ qualified members). New field `rankedCrews` (total listed). |
| `GET /crew/:id`, `POST /crew` data | | New `standing`, `crewExp`; each member gets `season_rxp`, `ranked_matches`, `qualified` (§2). `seasonRank` is `null` while the Crew is not listed. |
| `crew:invite:received`, `GET /crew/invites/received` | `leaderName` only | Also `invitedByName` (the Leader or Officer who sent it: "ZainDrift invited you") and `seasonRank` (`null` while not listed). |

## 2. Crew score (R11) and the detail payload

Crew score = average season RXP of **qualified** members, rounded down. Qualified = at least `standing.minMemberMatches` (config, default 5) ranked matches this season. A Crew is scored and listed only with `standing.minQualifiedMembers` (3) qualified members; below that `score` is 0 and `seasonRank` is `null`. Ties: the Crew that reached the score first ranks higher. Season RXP is the player's position on the season ladder (Saqr I 200 · Fursan I 1,700 · Ameer I 3,950 · Malik I 6,950 · Sultan X 12,950, plus RXP inside the current step).

```json
"standing": {
  "season": { "seasonId": 3, "name": "Season III", "endDate": "2026-12-20T16:00:00.000Z" },
  "listed": true, "qualifiedCount": 4, "minQualifiedMembers": 3, "minMemberMatches": 5,
  "rankedCrews": 42, "tierReached": 2, "tierThresholds": [500, 1500, 3000, 5000, 7500], "nextTierScore": 3000
},
"crewExp": 18420
```

- Members tab: show `qualified` per member, "N / 3 qualified" from `standing.qualifiedCount`, and `ranked_matches / minMemberMatches` for members not qualified yet.
- Progress tab: Tier I–V track from `tierThresholds`, current `score`, `tierReached`, `nextTierScore` (`null` after Tier V).
- Leaderboard header: "of `rankedCrews` ranked crews".
- `crewExp` (R14): lifetime EXP members earned in Auto matches while in the Crew. Display only; it does not rank anything.
- `contributors` (top 5) now lists qualified members only, by season RXP.

## 3. Emblems (R13, R15)

`GET /crew/emblems`:

```json
{ "data": {
  "equippedId": 12, "canChange": true,
  "emblems": [
    { "emblemId": 12, "code": "CEM-012", "name": "Dunes · Tier II", "seasonId": 3, "tier": 2,
      "earnedAt": "ISO", "topStampPlace": 4, "equipped": true },
    { "emblemId": 11, "code": "CEM-011", "name": "Dunes · Tier I", "seasonId": 3, "tier": 1,
      "earnedAt": "ISO", "topStampPlace": 4, "equipped": false },
    { "emblemId": 1, "code": "CEM-001", "name": "Rukn", "seasonId": null, "tier": 0,
      "earnedAt": "ISO", "topStampPlace": null, "equipped": false }
  ],
  "season": { "seasonId": 3, "theme": "Dunes", "score": 2210, "listed": true, "tierReached": 2,
              "tierThresholds": [500, 1500, 3000, 5000, 7500] }
} }
```

- Newest earned first, Rukn last. `canChange` = caller is the Leader.
- A Tier is earned the moment the score reaches it during the season and is kept. The newest earned emblem is equipped automatically.
- `emblemId` / `code` are `null` for a Tier whose art ID is not set in the `crew` config yet; show the Tier name with a placeholder.
- `topStampPlace` (1–10): the Crew finished that season in the Top 10; draw the stamp on that season's emblems.

## 4. Account deletion (M12 carry-in)

Deleting an account removes the player's join requests and invites, removes them from their Crew (online members get `crew:member:presence` with `member: { id }` and the new `memberCount`), and deletes their Crew Chat messages (OI-019, Legal Rule 3). Messages already on other members' screens stay until the next history load. A Leader alone → the Crew is disbanded. A Leader with members → the Crew passes to the longest-serving Officer, else the longest-serving Member (pending GDD rule).

## 5. Crew Chat (Chat System)

Server-side chat on the same Socket.IO namespace `/socket`. The old global chat and the Vivox channel are not used for Crew Chat.

**Send** — `POST /crew-chat/messages` (Unity) or emit `crew:chat:send` with an ack; same body, rules and delivery:

```json
{ "text": "gg captain", "clientId": "local-uuid" }
```

or `{ "sticker": "STK-004", "clientId": "..." }` (exactly one of `text` / `sticker`; `text` max 200 characters).

Ack on success: `{ "ok": true, "clientId": "local-uuid", "message": CrewChatMessage }` — show `message.text` (it may come back masked). Ack on refusal: `{ "ok": false, "clientId": "...", "code": "...", "message": "localised text" }`:

| `code` | Meaning |
|---|---|
| `NOT_IN_CREW` | Caller has no Crew |
| `EMPTY` | Neither or both of `text` / `sticker` |
| `TOO_LONG` | Over 200 characters |
| `STICKER_NOT_EQUIPPED` | Sticker not on the player's wheel. Every sticker gets this until the Garage sticker wheel ships (M16) |
| `RATE_LIMITED` | One message or sticker per 2 seconds |

Over HTTP: success is 200 `{ "data": { "clientId": "...", "message": CrewChatMessage } }`; a refusal is an error `{ "statusCode", "code", "message", "clientId" }` with 403 (`NOT_IN_CREW`), 429 (`RATE_LIMITED`) or 400 (the others).

**Receive** — event `crew:chat:message` with a `CrewChatMessage`, sent to every online member except the sender and anyone in a Block with the sender (either way):

```json
{ "id": "string", "kind": "text", "text": "gg you **** driver", "sticker": null, "createdAt": "ISO", "isMe": false,
  "sender": { "id": "4829105736", "first_name": "Habeeb", "avatar_id": 3, "role": 1 } }
```

`kind`: `"text"` · `"sticker"`. `sender.role`: 0 Leader · 1 Officer · 2 Member · `null` (no longer in the Crew). `sender` is `null` for a deleted account.

**History** — `GET /crew-chat/messages?before=ISO&limit=50` (limit 1–100) → `{ data: { messages: CrewChatMessage[], hasMore, retentionDays: 30 } }`. Newest first; page older with `before` = the oldest `createdAt` you hold. Messages older than 30 days are deleted. Messages from anyone in a Block with the viewer (either way) are left out.

**Filter** — Arabic + English word list on the server (config key `chat_filter`, also used for Crew Name and Tag; a dev list until the production list), before anyone sees the message. A blocked word becomes one `*` per letter; the rest of the message is kept. The original of a masked message is kept 14 days for report review only.
