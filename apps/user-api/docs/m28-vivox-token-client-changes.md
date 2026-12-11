# M28 R2 (A27): Vivox server tokens — client changes

New endpoint `POST /vivox/token`. The server signs Vivox Access Tokens so the Vivox token key no longer ships in the app (Security_Pass L1). Full contract: workspace `docs/release/Vivox_Token_API.md`.

## 1. Request

Bearer access token as for every game call. Body (any other field → 400):

```json
{ "action": "string", "from": "string", "channel": "string", "target": "string", "ttl": "number" }
```

```json
{ "action": "join", "from": "sip:.example-issuer.1234567890.@example.vivox.com", "channel": "sip:confctl-g-example-issuer.global-chat@example.vivox.com", "ttl": 90 }
```

- `action`: `login` or `join` (`mute` / `kick` / `trxn` → 403).
- `from`: the caller's Vivox URI; the player id in it is the 10-digit `playerId` (`USER_ID`).
- `channel`: required for `join`; group channels `global-chat`, `match-{room}`, `privatematch-{room}` only.
- `ttl`: whole seconds; clamped to 30–300, 90 when missing.

## 2. Response 200

```json
{ "data": { "token": "string", "expires_at": "number" } }
```

```json
{ "data": { "token": "e30.eyJpc3MiOi…", "expires_at": 1800000090 } }
```

## 3. Errors

`{ "statusCode", "code", "message" }`: 400 `VIVOX_BAD_REQUEST`, 403 `VIVOX_FROM_MISMATCH` / `VIVOX_CHANNEL_FORBIDDEN` / `VIVOX_ACTION_FORBIDDEN`, 429 (30 a minute), 503 `VIVOX_NOT_CONFIGURED` (until `VIVOX_ISSUER`, `VIVOX_DOMAIN` and `VIVOX_TOKEN_KEY` are set on that server).

## Unity checklist
- [x] `SxVivoxTokens` / `SxVivoxTokenProvider` call this endpoint behind the define `SX_VIVOX_SERVER_TOKENS` (UVCS cs:881).
- [ ] After the endpoint and its env vars are on Dev: turn the define on, Vivox test mode off; check login, `global-chat`, and match voice + text in a Duel.
- [ ] A new Vivox channel name in the client needs a server rule first (else 403).
