# P0 security: client changes

Backend branch `gdd-build`. Changes the Unity client depends on.

## 1. Facebook login removed

- `POST /auth/login/facebook` is gone (404).
- `POST /auth/link/provider` no longer accepts `authType: 1` (Facebook): 400.
- `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` env vars removed.

### Existing Facebook-linked accounts

No migration needed: the game has no live Facebook-linked players. Any leftover `userAuthProviders` rows with `authType: 1` (test accounts) are inert; they can no longer sign in.

## 2. Guest login hardening

`POST /auth/login/guest` body:

| Field | Type | When |
|---|---|---|
| `auth_id` | string, optional | Omit to create a new guest. Send the stored `guest_id` on later logins. |
| `guest_secret` | string, optional | Send with `auth_id` on every login after the first. |
| `claim_secret` | boolean, optional | Existing (pre-P0) guests only: send `auth_id` + `claim_secret: true` once to receive a secret. |
| `primaryPlatform` | number, optional | Unchanged. |

Response: unchanged, plus `guest_id` and `guest_secret` **only** on the login that issued a secret.

Schema (new fields only):

```json
{ "guest_id": "string", "guest_secret": "string" }
```

Example (new guest):

```json
{
  "message": "Logged in successfully",
  "data": { "id": "string" },
  "access_token": "string",
  "refresh_token": "string",
  "guest_id": "g_7f9c2b1e-4d0a-4c47-9a3e-2b8f1c6d5e40",
  "guest_secret": "string"
}
```

Errors: `401 Invalid guest credentials` (wrong secret or unknown id with a secret), `401 Guest secret required` (account already has a secret, or `GUEST_LEGACY_LOGIN=false`).

Server keeps only a SHA-256 hash of the secret. Legacy `auth_id`-only login keeps working while `GUEST_LEGACY_LOGIN=true` and the account has no secret yet.

## 3. Seed / reset / test routes

These now return 403 for normal players (admin role only): `inventory/seed`, `inventory/seedEquipe`, `leaderboard/seed`, `leaderboard/reset`, `missions/seed`, `player-rank-state/seed`, `achievement-progress/seed`, `reward/seed`, `reward/progress/reset`, `game-setting/seed`, `recent-player/seed`, `level-progress/test`.

## 4. New

- `GET /health/ready`: readiness (Mongo + Redis), 200 or 503.

## Unity checklist

- [ ] Remove Facebook login (button, `ApiHandler.FacebookLogin`, events). Handle 404 if an old flow still calls it.
- [ ] First launch with no stored guest: call `login/guest` **without** `auth_id`; store `guest_id` + `guest_secret` in secure storage (Android Keystore-backed), not PlayerPrefs.
- [ ] Returning guest: send `auth_id` = stored `guest_id` + `guest_secret`.
- [ ] Upgrading pre-P0 install (device id stored, no secret): send `auth_id` + `claim_secret: true` once, then store the returned `guest_secret` and use it from then on.
- [ ] On `401 Guest secret required` / `Invalid guest credentials`: do not create a new guest silently; show account-recovery / sign-in options.
- [ ] Do not call any seed/reset/test route from the client.
