# M02 Login and account: guest link prompt (Delta B12): client changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update: the new profile keys are additive and the new route is optional.

Rules (Authentication R4/R5, Module_Plan M02 decision A1):

- The server counts **completed matches**: every finished match in any mode (Training, Drift Duel, Elimination, Drift Club, Custom Room), **once per matchId**, at settle (`PATCH /match-player-data/update`). Training attempts that share a matchId count once.
- Quits and disconnects (`dnf_reason` 1 or 2) do not count. A replayed settle does not count again.
- Guests see the link prompt (APP-11) **once**, on the first lobby return after their 10th completed match.
- A guest must link before any purchase (RG, subscription, Battle Pass). `accountLinked` is the flag for that gate (M18).

## 1. `GET /user/find`: three new keys

| Key | Type | Meaning |
|---|---|---|
| `completedMatches` | number | Server counter (above). Display only. |
| `accountLinked` | boolean | `true` once any non-guest provider (Google / Apple) is linked. |
| `showLinkPrompt` | boolean | Show APP-11 now: guest **and** `completedMatches ≥ 10` **and** not yet dismissed. |

The three keys also work with the `fields` filter, e.g. `GET /user/find?fields=showLinkPrompt,accountLinked,completedMatches`.

Schema (new keys only):

```json
{
  "data": {
    "completedMatches": "number",
    "accountLinked": "boolean",
    "showLinkPrompt": "boolean"
  }
}
```

Example (guest after the 10th match):

```json
{
  "data": {
    "id": "4821937465",
    "first_name": "Captain7731",
    "completedMatches": 10,
    "accountLinked": false,
    "showLinkPrompt": true
  }
}
```

The login responses are unchanged (they already carry `providers`). Call `/user/find` on lobby return to read the flag.

## 2. `POST /user/link-prompt/dismiss` (new)

Bearer access token. No body. Marks APP-11 as shown so it never shows again. Call it **when APP-11 is shown** (not only on "Later"), so a kill/relaunch does not show it twice.

- Idempotent: a repeat call returns **200** with the same result.
- `401` without a token.

Schema:

```json
{
  "data": {
    "completedMatches": "number",
    "accountLinked": "boolean",
    "showLinkPrompt": "boolean"
  }
}
```

Example:

```json
{ "data": { "completedMatches": 10, "accountLinked": false, "showLinkPrompt": false } }
```

## 3. Link / unlink

`POST /auth/link/provider` and the unlink route now drop the cached profile, so the next `/user/find` returns the new `accountLinked`. No request or response change.

## 4. Data notes

- New user fields: `completedMatches` (default 0), `linkPromptDismissedAt` (default null) and an internal capped `recentCompletedMatchIds` list (the idempotency guard, never returned).
- No migration: users created before this change read as `completedMatches: 0` and count from their next completed match.
- Follow-up (Full_Plan finding 4): set `GUEST_LEGACY_LOGIN=false` once the Unity guest-secret client has shipped.

## Unity checklist

- [ ] Add `completedMatches`, `accountLinked`, `showLinkPrompt` to the `/user/find` DTO.
- [ ] On the first lobby return where `showLinkPrompt` is `true`, show APP-11 and call `POST /user/link-prompt/dismiss`.
- [ ] Delete the PlayerPrefs `sx_sessions_` counter and the `sessions < 2` path in `AppShellFlow`.
- [ ] Gate every purchase (RG, subscription, Battle Pass) on `accountLinked` (M18).
- [ ] Never send match counts from the client; the server counts at settle.
