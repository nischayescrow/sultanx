# BF62: one active session per account — client changes

GDD Authentication #26: when an account signs in on another device, the first device's session ends and it shows APP-14. The server already kept one session per account; now the first device can tell "signed in elsewhere" from an expired or signed-out session. No request changed. Older clients keep working: status and message are the same, `code` is an extra field.

## 1. REST 401 and `/auth/refresh` 401

The token's session was replaced by another session that is active now:

```json
{ "statusCode": 401, "error": "Unauthorized", "code": "SESSION_REPLACED", "message": "No active session, please login again!" }
```

Every other dead session (expired, signed out, revoked, blocked, deleted) keeps the answer without `code`. A refresh keeps its session, so a stale refresh token of the same session still answers "Invalid refresh token!" without `code`. Linking Google / Apple does not start a new session.

An access token that has itself expired answers a plain 401 first; the refresh that follows carries the code.

A refresh that is still running when the other device signs in gets this answer too; before, it got new tokens that no longer worked, and the new device was signed out at its next refresh.

## 2. Socket (`/socket`)

New event to the replaced device's open socket, sent at the new sign-in just before the server disconnects it:

```
session:replaced
{ "status": 401, "code": "SESSION_REPLACED", "session_id": "string" }
```

`session_id` = the session that ended, i.e. the `session_id` claim in that device's own tokens. The new device's socket never gets it.

A handshake with a replaced session is refused as before (`Unauthorized`); the connect error now has `data: { status: 401, code: "SESSION_REPLACED" }`.

## Unity checklist

- [x] On the code (REST, refresh) or the event: no retry, clear this device's tokens, show APP-14 once; OK → APP-08.
- [x] Same phone signing in again: the event names the session that ended. Ignore it when it is not the session of the tokens you hold now, or while a sign-in is in flight.
- [x] Keep the guest id + secret: they are the way back in on this phone.

Done in Unity with BF62 (`SessionReplaced.cs`, `AppShellFlow`). In a race the popup waits until the Captain is back in the Lobby scene; a call refused during the race ends as a normal failed call.
