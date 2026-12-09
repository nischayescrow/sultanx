# BF42 Lobby background (LOB-01, ADM-51) — client changes

Backend branch `gdd-build`. Rules: Lobby Config #33–35 (with #9–13) and sheet Lobby Backgrounds, UI Screen List LOB-01 / ADM-51; final spec `docs/decisions/Handoff_Maulik_Lobby_Background_FINAL_2026-12-09.md` (Sultan X docs). No migration: the new config key seeds its default (v1) when the server starts.

## 1. `GET /config/client` → `data.lobby_bg_key`

New config key `lobby_background` (ADM-51, Admin / Live Ops, one admin, optional reason, audited). The server resolves it on the server clock and sends only the key that shows now; the client never sees the schedules.

```json
{ "lobby_bg_key": "string", "versions": { "lobby_background": "number" } }
```

```json
{ "lobby_bg_key": "lobby_bg_desert_plaza", "versions": { "lobby_background": 1 } }
```

- `lobby_bg_key`: the background the Lobby shows. The live schedule's background, else the manual one; default `lobby_bg_desert_plaza` (Desert Plaza, the current Lobby art).
- Fetched with the rest of the client config (launch, every 5 min, on resume; #12–13). The ETag changes when a schedule starts or ends.
- Naming: the spec writes `lobbyBgKey` / `manualKey` / `startAt` / `endAt`; the backend keeps its snake_case convention (`lobby_bg_key`, `manual_key`, `start_at`, `end_at`).

## 2. Backgrounds in the build

The admin picks only from the 5 backgrounds the server lists (`LOBBY_BACKGROUNDS` in `config/keys/lobby-background.schema.ts`; staff read `GET /config/admin/lobby-backgrounds`):

| Key | Name |
|---|---|
| `lobby_bg_desert_plaza` | Desert Plaza (default) |
| `lobby_bg_desert_road` | Desert Road |
| `lobby_bg_corniche` | Corniche |
| `lobby_bg_desert_crown` | Desert Crown · Royal Circuit |
| `lobby_bg_night_falcon` | Night Falcon · City of Lights |

A new background needs its art in an app update first, then its key on the server list and in the client registry.

## 3. Stored config (admin only)

```json
{ "manual_key": "string", "schedules": [{ "id": "string", "key": "string", "start_at": "string", "end_at": "string" }] }
```

```json
{ "manual_key": "lobby_bg_desert_plaza", "schedules": [{ "id": "bp1", "key": "lobby_bg_desert_crown", "start_at": "2027-02-01T00:00:00+03:00", "end_at": "2027-02-28T23:59:59+03:00" }] }
```

Keys must be in the list; a schedule's end is after its start ([start, end), offsets allowed); schedules cannot overlap; ids are unique. Edits go through `config/admin/lobby_background/drafts` → `versions/:v/activate` (audited: who, old → new, when, reason).

## Unity checklist

- [ ] LOB-01 reads `lobby_bg_key` and swaps the background at the next Lobby visit (never mid-match).
- [ ] A key the build does not have (older build) or a missing field → `lobby_bg_desert_plaza`.
- [ ] The 5 arts ship in the build, only the shown one is loaded.
- [ ] Full screen, never flips in RTL; Lobby UI, car and base unchanged.
