# MF10 Progression + account rule fixes — client changes

Backend branch `gdd-build`. Rules (GDD 2026-11-03): Mission Machine #1 (SR1 Play Time), Achievements #7 (ACH-002 Win in a row), Authentication #15 (link / unlink rate limit) and #16 (no email), Legal #1 (minimum data).

## 1. SR1 Play Time in seconds (Mission Machine #1)

SR1 progress is counted in **seconds**, summed across matches (match start → match end or elimination). It used to be whole minutes per match (a 3:40 match counted 3).

- `GET /missions/board` rows gain `taskType` (`SR1` … `SR6`). For `SR1`, `count` **and** `target` are seconds: show `mm:ss / mm:ss` (`765 / 1200` → `12:45 / 20:00`; minutes keep counting past 59: `5400` → `90:00`). Every other task is unchanged.
- Post-match `progress.missions[]` (`before`, `after`, `target`) for `task: "SR1"` are seconds too.
- The admin / catalog target stays in minutes (`Play Drift Duel for 20 Minutes`, target 20). The API converts at one point: the board's catalog load (`toProgressUnits`, target × 60).
- Existing progress: migration `20261103090000-mf10Sr1PlayTimeSeconds` multiplies stored SR1 counts by 60 (minutes kept, as seconds). Run it with the API deploy, then clear Redis `driftgame:missionProgress:*` (or wait `CACHE_TTL`).

```json
{ "missionId": 12, "taskType": "SR1", "target": 1200, "count": 765, "missionText": "Play Drift Duel for 20 Minutes", "status": "ACTIVE", "assetName": "55 Royal Coin", "assetId": 1, "assetType": "CURRENCY" }
```

## 2. ACH-002 Win in a row (Achievements #7)

Server settlement only: a win +1, a draw keeps the run, a loss or a quit (leaving a Duel mid-match is settled as a loss) resets it to 0; the value persists across sessions. The legacy `PATCH /match-player-data/update` path no longer touches ACH-002 (it cannot tell a draw from a loss). No payload change.

## 3. Link / unlink limit (Authentication #15)

`POST /auth/link/provider` and `POST /auth/unlink/provider` share one limit: **5 actions an hour per account**, failed attempts included. The limiter is the M12 one (see `m12-settings-client-changes.md`): after the 5th action the account waits a full hour. Over the limit:

```json
{ "statusCode": 429, "code": "LINK_RATE_LIMITED", "message": "Too many link or unlink actions. Try again later.", "retry_after_s": 3600 }
```

`retry_after_s` is the seconds left until the account can link or unlink again.

Requests refused by body validation (400 before the route runs, e.g. an unknown `authType`) are not counted.

## 4. No email (Authentication #16, Legal #1)

- The server never stores or returns a provider email. Google sign-in no longer needs the email claim (only the provider user id), so the client can stop asking for the email scope.
- Migration `20261103091000-mf10NoStoredEmail` deletes the retired email sign-in rows (`authType: 4`) and unsets any leftover `email` / `metaData.email*` fields. `down` restores nothing (by design).

## Unity checklist

- [x] Post-match Missions row: SR1 `before / after / target` as mm:ss (`PostMatchModel.MissionValue`).
- [x] Mission list (`MissionItemUI`): read `taskType`; SR1 `count / target` as mm:ss.
- [ ] M14 Missions screen (when built): same mm:ss rule for `taskType: "SR1"`.
- [ ] Settings / link flow (M12, PC-2): show `LINK_RATE_LIMITED` copy for a 429 on link / unlink.
- [ ] `PlayGamesLogin.cs`: drop `AuthScope.EMAIL` once this backend is deployed (the server no longer needs it; Legal #1: no extended OAuth permissions).
