# Backend API Changelog

Comparison:
- Production reference commit: `f21c6dbfaf18e412157172a99e2ba1c8c3dc914b`
- Local reference: current local `main`
- Base server URL: `http://64.227.171.181:5000`

Scope:
- Reviewed client-facing backend HTTP APIs under `backend/src`
- Excluded seed/reset/internal-only endpoints where they are clearly not Unity-facing
- Focused on URL changes, request/input changes, response/output changes, and notable behavior changes that can affect Unity integration

## APIs With Client-Facing Changes

### 1. `GET /inventory/profile/:playerId`

Status:
- New endpoint in local code

Full URL:
- `http://64.227.171.181:5000/inventory/profile/:playerId`

Request:
- Path param: `playerId`
- Validation: must be a 10-digit numeric player id string
- Auth required: yes

Response:
- New response shape:

```json
{
  "data": {
    "level": 0,
    "level_target": 0,
    "currentBase_XP": 0,
    "xpFillImage_Percentage": 0,
    "equipped_character": 0,
    "equipped_car": 0,
    "equipped_globalSkin": 0,
    "car_config": {
      "assetId": 0,
      "assetUniqueId": "string",
      "assetName": "string",
      "assetRarity": "string",
      "isNew": false,
      "carAssetId": 0,
      "eqpDecals": [],
      "eqpRims": 0,
      "eqpExhaustFx": 0,
      "eqpUnderglow": 0,
      "eqpPlateNumber": 0,
      "eqpDriftTail": 0,
      "eqpEngineSound": 0,
      "eqpHornSound": 0
    }
  }
}
```

Unity impact:
- This is a newly available player-profile garage endpoint
- Useful for viewing another player’s equipped car/skin setup without using the authenticated user inventory endpoint

---

### 2. `GET /auth/refresh`

Status:
- Same URL
- Same auth input pattern
- Response structure changed

Full URL:
- `http://64.227.171.181:5000/auth/refresh`

Request:
- Method: `GET`
- Header required:

```http
Authorization: Bearer <refresh_token>
```

Old production response:

```json
{
  "message": "You have logged in successfully",
  "data": {
    "...": "full user payload"
  },
  "access_token": "string",
  "refresh_token": "string"
}
```

New local response:

```json
{
  "access_token": "string",
  "refresh_token": "string"
}
```

Unity impact:
- `message` is removed
- `data` is removed
- Unity must not expect a refreshed user profile from this API anymore
- After refresh, if fresh user data is needed, Unity should call `GET /user/find`

---

### 3. `PATCH /match-player-data/update`

Status:
- Same URL
- Same request body
- Response structure expanded

Full URL:
- `http://64.227.171.181:5000/match-player-data/update`

Request:
- Auth required: yes
- Request body shape: unchanged from production

Old production response:

```json
{
  "status": true,
  "userAchieved": [
    {
      "...": "achievement payload"
    }
  ]
}
```

New local response:

```json
{
  "status": true,
  "userAchieved": [
    {
      "...": "achievement payload"
    }
  ],
  "levelPopUp": {
    "current_level": 0,
    "assetType": "string",
    "assetId": 0,
    "amt_text": "+0"
  }
}
```

Notes:
- `levelPopUp` is optional
- It appears only when the submitted match rewards trigger a level-up
- `userAchieved` remains optional as before

Unity impact:
- Client should parse an optional new `levelPopUp` object
- This can be used to show post-match level-up reward UI immediately from the settlement response

---

### 4. `GET /leaderboard/table`

Status:
- Same URL
- Same query params
- Response field shape is effectively unchanged
- Returned data behavior changed

Full URL:
- `http://64.227.171.181:5000/leaderboard/table`

Request:
- Query params unchanged:
  - `limit`
  - `page`
  - `filter`
  - `mode`
- Auth required: yes

Response:
- Top-level structure remains:

```json
{
  "total": 0,
  "user": {
    "rank": 0,
    "totalDriftScore": 0,
    "totalXp": 0,
    "leaderboardScore": 0
  },
  "data": [
    {
      "id": "string",
      "rank": 1,
      "user_id": "string",
      "first_name": "string",
      "last_name": "string",
      "picture": "string",
      "avatar_id": 0,
      "totalDriftScore": 0,
      "totalXp": 0,
      "matchesPlayed": 0,
      "wins": 0,
      "leaderboardScore": 0
    }
  ],
  "limit": 50,
  "page": 1
}
```

Behavior change:
- Local code now joins users directly while building leaderboard rows
- Rows for inactive users and admin users are filtered out before response

Unity impact:
- No parser change needed
- Visible leaderboard entries may differ from production because some users can disappear from returned rows

## Reviewed APIs With No Contract Change Found

The following changed backend modules were reviewed, but no Unity-facing URL/input/output contract change was found from the production commit:

- `GET /user/find`
- `PATCH /user/update`
- `GET /game-setting/user`
- `GET /reward/claim`
- `GET /reward/daily-reward`
- `GET /reward/reward-progress`
- `GET /game-data/find/:id`
- `GET /game-data/findall`
- `POST /match-history/create`
- `GET /level-progress/user/popup`

These changes appear to be internal refactors, caching/session-language improvements, Redis invalidation fixes, response-timing changes, or server-side data-flow improvements rather than request/response contract changes.

## Summary For Unity Team

Main action items:
- Update refresh-token handling for `GET /auth/refresh` because the response is now token-only
- Support optional `levelPopUp` in `PATCH /match-player-data/update`
- Use new `GET /inventory/profile/:playerId` if other-player garage/profile data is needed
- Expect possible leaderboard row differences in `GET /leaderboard/table` even though the JSON shape is the same
