# BF82 Guest "Switch to this account": client changes

GDD Authentication #9 (2026-12-18): when a **guest** links Google or Apple and that provider already belongs to another account, the conflict popup also offers **Switch to this account** (SET-10c). A confirm popup (SET-10d) warns that the guest progress is lost. On confirm the phone signs in to the provider's account. The guest is **not merged** and can't be reached again. Signed-in accounts never get the option (SET-10a as before); guests still have no Sign out (#4).

## Why a new route

The game can't just sign in again with the provider token it has:

- Google's server auth code is single-use, and `/auth/link/provider` already spent it.
- `/auth/login/google` never takes a fake Google code, so Editor tests could not switch.

So the link conflict keeps the identity the server has just verified, as a short one-time ticket.

## What changed on the server

- **`POST /auth/link/provider`**: for a guest caller (its only active sign-in is the guest one), a 409 `LINK_CONFLICT` now also carries `can_switch: true`:

```json
{ "code": "LINK_CONFLICT", "message": "This auth provider is already linked to another account", "can_switch": true }
```

  The server keeps the verified identity and the account that owns it for 10 minutes (Redis `auth:switch:<userId>`; engineering placeholder). Signed-in accounts get the old body, without `can_switch`. If the ticket can't be stored (Redis down), the guest gets the old body too. Fake Google codes (`fake-google-link.ts`) work the same way, on the servers where they link.
- **New `POST /auth/switch/provider`** (Bearer = the guest's access token, empty body). It spends the ticket once and checks again:
  - the caller is still a guest, else 403 `SWITCH_GUEST_ONLY`;
  - the provider still belongs to the account the conflict named, else 400 `SWITCH_NOT_AVAILABLE` (also for no ticket, an expired one, or one already used);
  - that account is active; a suspended one gets the sign-in refusal (400 with the APP-12 data, as on `/auth/login/google`).

  Then it retires the guest: the guest's sign-in row is turned off for good (guest login reads active rows only, so its id + secret answer 401 from now on), its push tokens are deleted, and its session ends. Nothing is merged or deleted from the guest's data. Finally it signs in to the provider's account (one-session rule, Authentication #26: that account's session on another phone ends with APP-14) and answers **the same body as `/auth/login/google`** (`message`, `data`, `access_token`, `refresh_token`; no `guest_id` / `guest_secret`). A pending account deletion of that account is cancelled, as at sign-in.
- Codes: `src/modules/auth/auth-link-codes.ts` (`SWITCH_NOT_AVAILABLE`, `SWITCH_GUEST_ONLY`, `SWITCH_TICKET_TTL_S`); logic: `AuthService.linkConflictFor`, `AuthService.switchToLinkedAccount`; tests: `auth.switch-account.spec.ts`.

## What the client does

1. A link answers 409 `LINK_CONFLICT`: with `can_switch: true` show SET-10c, without it SET-10a.
2. SET-10c **Switch to this account** → SET-10d. SET-10d **Cancel** → back to SET-10c.
3. SET-10d **Switch** → `POST /auth/switch/provider`.
   - 2xx: end the guest on this phone as Sign out does, and also forget the stored guest id + secret (as after Delete), then save the answer as a Google (or Apple) sign-in and boot to the Lobby.
   - Any refusal or no answer: close SET-10d, show the error toast; the guest stays signed in. Linking again gives a new ticket.
