# M12 Settings and account management (stage B) — client changes

Backend branch `Update-Back-as-per-GDD`. Rules: GDD Settings (SET-04 Audio, SET-05 Controls, SET-10 Account, SET-12 Privacy, SET-14 Data), Settings Defaults sheet, Legal Rules 2–3 (export, deletion), Player Profile Rule 17 (viewer opt-out, SOC-05). Boards: canvas 7 `Set-Master` (SET-04, SET-05, SET-10a/b, SET-12, SET-14a/b), Inbox-Master view `export` (UIX-315).

All routes need the Bearer token. Every refusal is `{ "statusCode": number, "code": "string", "message": "string" }`: show the copy for `code` (table in §5), not `message`.

## 1. Settings sync (SET-04, SET-05, SET-12)

| Route | Returns |
|---|---|
| `GET /settings` | `{ data: SettingsView }` (creates the default doc on first read) |
| `PATCH /settings` `{ audio?, controls?, privacy? }` (any subset) | `{ data: SettingsView }` (the full view after the change) |

```json
{ "audio": { "master": 100, "music": 75, "sfx": 90, "voice": 85 },
  "controls": { "steering": "tap_buttons", "drift_button": null, "sensitivity": null },
  "privacy": { "appear_in_viewer_lists": null, "source": "undecided" },
  "account": { "sign_in_methods": ["guest"] } }
```

- **audio**: integers 0–100. New accounts get the Settings Defaults sheet values above. Older accounts keep their stored values; a missing `voice` reads 85.
- **controls.steering**: `tap_buttons` | `steering_wheel` (stored as the old `gameControlType` 0/1, so `/game-setting` readers keep working). Default = the onboarding choice the client already writes.
- **controls.drift_button**: `left` | `right`. **controls.sensitivity**: integer 1–10. Both are `null` until the Captain picks one: the GDD gives no default. The client shows its own starting position for `null` (board sample: right / 5) and sends the value only when the Captain changes it.
- **privacy.appear_in_viewer_lists**: the SOC-05 "Appear in profile viewer lists" toggle. `source`: `captain` (their own choice) · `config_default` (they never touched it; the value comes from server config) · `undecided` (the per-market default is still a Legal open item, OI-020: value is `null`). How the toggle looks for `undecided` is not in the GDD yet: ask before shipping. Viewer lists themselves come with the Circle feature; this only stores the choice.
- **account.sign_in_methods** (read-only, SET-08): the active methods, any of `google` · `apple` · `guest`, in that order. `guest` drops out once Google or Apple is linked (link disables the guest row), so `["guest"]` = a guest who must see Link account instead of Sign out (Authentication Rule 4). Provider emails are not stored, so the rows show Linked / Not linked only. Refetch after a link, an unlink or a `PROVIDER_ALREADY_LINKED` / `PROVIDER_NOT_LINKED` refusal.
- Unknown fields (e.g. `graphics`) → 400. Graphics quality, FPS cap and Show FPS stay on the device (X.4.11 device-tier table is still open); do not send them.
- `PATCH /game-setting/update/:id` still works for the old client and also accepts `sound.voice`, `controls.driftButtonSide`, `controls.steeringSensitivity`, `privacy.appearInViewerLists`.

## 2. Link / unlink (SET-10)

| Route | Returns |
|---|---|
| `POST /auth/link/provider` `{ authType: 0 (Google) \| 2 (Apple), auth_code? / access_token? }` | `{ message, providers: number[] }` (unchanged) |
| `POST /auth/unlink/provider` `{ authType: 0 \| 2 }` **(re-enabled)** | `{ message }` |

- A sign-in already linked to another account is **blocked, never merged** (GDD rule 9): 409 `LINK_CONFLICT` → SET-10a. The `message` text is unchanged ("…already linked…"), so `AccountManager.BuildLinkFailedMessage` keeps working; switch it to `code`.
- Unlinking the last sign-in method → 409 `UNLINK_BLOCKED` → SET-10b (rule 10). Guest does not count as a sign-in method once Google/Apple is linked.

## 3. Data export (SET-14)

| Route | Returns |
|---|---|
| `POST /settings/data-export` | 202 `{ data: DataExportView }` (status `pending`) |
| `GET /settings/data-export` | `{ data: DataExportView \| null }` — the latest request (expired files are hidden) |
| `GET /settings/data-export/:id` | the file: `application/json`, `Content-Disposition: attachment; filename="sultanx-data-<id>.json"` (owner only) |

`DataExportView` = `{ "id": "string", "status": "pending"|"building"|"ready"|"failed", "requested_at": "ISO", "ready_at": "ISO|null", "expires_at": "ISO|null", "bytes": "number|null" }`.

- SET-14b "Request" → POST. While a request is open (`pending`/`building`) show the `data-sent` view; a second POST returns 409 `EXPORT_PENDING`. After `ready` or `failed` the Captain can request again.
- A server job (every minute) builds the file and then writes an Inbox row (§4). The file is kept 90 days (`expires_at`).
- The file is JSON: `{ format: "sultanx-account-export", version: 1, export_id, generated_at, account, sign_in_methods: [{ method, status }], settings, name_history, inventory, wallet_ledger, reward_grants, daily_reward_claims, lxp_boosts, level_progress, achievement_progress, matches, training_bests, play_sessions, plate_bids, inbox, truncated_sections: string[] }`. No tokens, hashes or provider ids. The client does not parse it; it saves/shares it.

## 4. Inbox row `data_export_ready`

`GET /v1/notif/inbox` row: `type: "data_export_ready"`, title "Your data export is ready", body "The copy of your account data you asked for is ready to download.", `vars: { "export_id": "string" }`, `deeplink: null`. The Inbox-Master `export` view's **Download** button calls `GET /settings/data-export/<vars.export_id>`. Arabic: title "نسخة بياناتك جاهزة", body "نسخة بيانات حسابك التي طلبتها جاهزة للتنزيل." The English copy is from the UI 2 board; there is no Copy sheet row yet, so both texts still need a Copy sheet entry.

## 5. Codes → UI

| Code | HTTP | Board copy |
|---|---|---|
| `LINK_CONFLICT` | 409 | SET-10a (Authentication Rule #9 copy) |
| `PROVIDER_ALREADY_LINKED` | 409 | — (button already shows Linked): refetch providers |
| `UNLINK_BLOCKED` | 409 | SET-10b (Rule #10, only sign-in) |
| `PROVIDER_NOT_LINKED` | 400 | — refetch providers |
| `EXPORT_PENDING` | 409 | SET-14b request already sent (view `data-sent`) |
| `EXPORT_NOT_FOUND` | 404 | file gone (expired) — toast + refetch `GET /settings/data-export` |
| `EXPORT_NOT_READY` | 409 | still building — keep the `data-sent` view |

## 6. Account deletion (unchanged route)

`DELETE /user/delete/me` is unchanged. On the server the purge now also clears the per-account state added since G03 (popup state, LXP boosts, training bests, matchmaking entries, daily claims, progress rows, data exports, play sessions, daily cap counters) and every Redis key holding the user id. Whether wallet ledger and telemetry are anonymised or purged waits on legal (OI-019); no client impact.

## Unity checklist

- [ ] Settings service on `SxBackend`: `GET /settings` on Settings open, `PATCH /settings` on change (debounce sliders); keep PlayerPrefs only as a display cache.
- [ ] SET-04: add the Voice slider; defaults from the server.
- [ ] SET-05: Tap buttons / Steering wheel, drift button Left/Right, sensitivity 1–10; `null` → client starting position, send only on change.
- [ ] SET-12 / SOC-05: viewer-list toggle from `privacy`; follow `source` (§1).
- [ ] SET-10: show SET-10a on `LINK_CONFLICT`, SET-10b on `UNLINK_BLOCKED`; wire the Unlink button.
- [ ] SET-14a/b: request + `data-sent` view from `GET /settings/data-export`; Inbox `export` view Download → file save/share.
- [ ] Graphics, FPS and Show FPS stay device-only.
