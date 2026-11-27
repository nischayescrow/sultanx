# Dev-only fake Google link (Editor purchase tests): client changes

Guests cannot buy (`403 guest_must_link` on `/iap/google/verify` and `/iap/google/subscription/verify`), and Google Play Games cannot run in the Unity Editor. So a guest in the Editor could never link and then test a purchase without a hand-made database row. This change adds a link path that works only on a local development server.

## What changed on the server

- **`POST /auth/link/provider`** with `authType: 0` (Google) now takes `auth_code: "fake.google.<id>"` (`<id>` = 8–64 characters `A–Z a–z 0–9 _ -`) **only when** the server runs with `NODE_ENV=development` **and** `IAP_VALIDATOR=fake` **and** `SOFT_LAUNCH` is not `true`. These are read on every request. The code itself becomes the Google row's `authId` (`metaData.fake: true`), and Google is never called. Everything else works as in a real link: the rate limit (Rule 15), `LINK_CONFLICT`, `PROVIDER_ALREADY_LINKED`, the guest row disabled, profile caches cleared. The response is the same.
- **Fail closed:** on any other server, a `fake.google.` code (in any letter case) is refused before any Google call:

```json
{ "code": "string", "message": "string" }
```

```json
{ "code": "FAKE_GOOGLE_LINK_REFUSED", "message": "Fake Google codes are accepted only for linking on a local development server" }
```

  The HTTP status is 400.
- **`POST /auth/login/google`** never takes a fake code (same 400 everywhere, even on a dev server). Sign-in stays real Google only.
- Code: `src/modules/auth/fake-google-link.ts`; tests: `fake-google-link.spec.ts`.

## Unity checklist

- [x] `PlayGamesLogin.BeginAuth`, Editor only (`#if UNITY_EDITOR`): in Link mode, when the backend override is a loopback origin (Sultan X/Dev/Backend: Local), it sends `fake.google.<guid>` through `ApiHandler.LinkAcc`. On any other server, and on every device build, nothing changes.
- [x] No new parsing: a refused fake link arrives as `Protocol Error: 400 | {...}` → `AccountService` outcome `Failed` (silent reload, as for any other link failure).
- [x] Store: Royal Gold / Vaults / VIP ask the server again when the Store comes back on top after Settings (`StoreView.Revealed`), so `accountLinked: true` is seen right after a link.
