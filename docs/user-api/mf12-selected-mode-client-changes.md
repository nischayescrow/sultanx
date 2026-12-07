# MF12 Lobby selected mode — client changes

Backend branch `gdd-build`. Rules (GDD 2026-11-03): Lobby Config #25–28 (selected-mode card, SELECT, PLAY direct, saving & default).

## 1. `selected_mode` at login and profile load

- `POST /auth/login/guest`, `/auth/login/google`, `/auth/login/apple` → `data.selected_mode`.
- `GET /user/find` → `data.selected_mode` (also with `?fields=selected_mode`).
- Values: `drift_duel` · `elimination` · `drift_club` · `royal_chase` · `dhc_mini` · `dhc_long` (never `training`).
- **Default** for a new Captain: `drift_duel`.
- **Fallback:** when the saved mode is locked, hidden or custom-only (Lobby Config R3: its auto queue / public room is off) the server answers `drift_duel`. The stored choice is kept, so it comes back when the admin reopens the mode.

```json
{ "data": { "id": "1234567890", "first_name": "Captain", "selected_mode": "elimination" } }
```

## 2. SELECT: `PUT /user/selected-mode`

Request:

```json
{ "mode": "drift_club" }
```

`200`:

```json
{ "data": { "selected_mode": "drift_club" } }
```

Refusals (nothing stored):

- `400`: `mode` missing, unknown, or `training` (Training stays a direct button in Mode Select).
- `409 MODE_UNAVAILABLE`: the mode's auto queue / public room is off (locked, hidden, post-launch not open). `message` is the admin message when set (same body as the match / queue gate):

```json
{ "statusCode": 409, "code": "MODE_UNAVAILABLE", "mode": "elimination", "message": "This mode is temporarily unavailable." }
```

No migration: accounts without the field read as `drift_duel`.

## Unity checklist

- [ ] Lobby LOB-01j: mode card above PLAY from `selected_mode` (art, name, players · Ranked / Unranked); tap → Mode Select.
- [ ] Mode Select PLY-01: gold SELECT → `PUT /user/selected-mode` → back to the Lobby with the new card; LOCKED tile can't be selected; on `409` refresh config and keep the old mode.
- [ ] PLAY starts `selected_mode` directly (Duel / Elimination queue, Drift Club public room).
- [ ] CANCEL SEARCH, leaving before the match starts and PLY-03 OK return to the Lobby.
