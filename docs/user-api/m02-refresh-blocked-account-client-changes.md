# M02 Login and account: refresh refuses a blocked account (APP-12): client changes

Backend branch `gdd-build`. The shipped Unity client keeps working: a blocked captain still ends up signed out; showing APP-12 straight from the refresh needs the client change in §3.

## 1. What changed

`POST /auth/refresh` (and `GET /auth/refresh`) now reads the account status after the refresh token is accepted. When the account is not ACTIVE (blocked / suspended):

- no new tokens are issued;
- the session is revoked (Redis session deleted, captain marked offline, socket presence torn down);
- the reply is **400** with a stable `code`.

Every guarded route then answers **401** "No active session, please login again!", and sign-in answers 400 "User account is not active" (unchanged).

Blocking from the admin panel already deleted the session (guarded routes 401 at once). This change covers blocks written any other way (DB edit, scripts) and the moment between the block and the session delete.

A user that no longer exists gets **401** "No active session, please login again!" from refresh (session revoked).

## 2. Response

Schema:

```json
{
  "statusCode": "number",
  "code": "string",
  "message": "string"
}
```

Example:

```json
{
  "statusCode": 400,
  "code": "ACCOUNT_NOT_ACTIVE",
  "message": "User account is not active"
}
```

`message` keeps the sign-in wording, so `AppShellFlow.IsAccountNotActive` matches it. Prefer `code == "ACCOUNT_NOT_ACTIVE"` when the body is parsed.

## 3. Client gap

`ApiHandler.RefreshAccessTokenCoroutine` passes only `request.error` ("HTTP/1.1 400 Bad Request") to `OnRefreshFailed` on a protocol error, not the response body. `AppShellFlow.OnRefreshFailed` also only acts during the boot check. So today a blocked captain is sent to sign-in, and APP-12 shows after "Play as guest" / Google / Apple returns 400.

To show APP-12 straight from the refresh:

- include the response body (or its `code` / `message`) in the `OnRefreshFailed` string on a protocol error;
- in `AppShellFlow.OnRefreshFailed`, check `IsAccountNotActive(error)` (or the code) **before** the phase check and call `ShowSuspended(null, null)` in any phase;
- clear the saved session as for any failed refresh.

## Unity checklist

- [ ] On refresh 400 with `code` `ACCOUNT_NOT_ACTIVE` (or message containing "User account is not active"): show APP-12, at boot and mid-session.
- [ ] Pass the refresh response body into `OnRefreshFailed` so the check above can see it.
- [ ] Do not retry the refresh after this 400; the session is already revoked.
- [ ] A 401 from any guarded route after a block still goes through the normal refresh → sign-in path.
