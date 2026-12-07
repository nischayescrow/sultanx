# M13 Support, Help Centre, legal pages (stage B) — client changes

Backend branch `Update-Back-as-per-GDD`. Rules: GDD Customer Support (rules 2–3 tickets and categories, 8 store links, 11–15 suspension and appeal), Legal (SET-15 documents), Notifications NT-029. Boards: canvas 7 `Set-Master` (SET-15 Legal, SET-16 Help Centre, SET-17 Ban appeal, SET-18 Report a Problem), APP-12 (suspended sign-in), Admin canvas ADM-18b / ADM-20 / ADM-21.

Refusals are `{ "statusCode": number, "code": "string", "message": "string" }`: show the copy for `code` (§6), not `message`.

## 1. Help Centre and legal pages (SET-15, SET-16) — public, no token

| Route | Returns |
|---|---|
| `GET /support/help?lang=en\|ar` | `{ data: { version, topics: Topic[], store_support_urls } }` |
| `GET /support/legal?lang=en\|ar` | `{ data: { version, docs: LegalDoc[] } }` |

```json
{ "category": "purchases",
  "articles": [ { "id": "rg_not_arrived", "title": "My Royal Gold purchase didn't arrive",
                  "body": null, "steps": ["…", "…", "…", "…"], "store_links": true } ] }
```

- Topics come from config key `help_centre`, in GDD rule 3 order: `account`, `purchases`, `gameplay`, `progression`, `bans_reports`, `technical`. There is no Creator Program topic (removed).
- `body` is `null` until Ashish gives the article text; show the title and steps only. `store_links: true` → show the Google Play / App Store buttons from `store_support_urls` (a `null` URL = hide that button).
- Legal docs come from config key `legal`: `terms`, `privacy`, `eula`, `community`, `purchases`, `open_source`, each `{ id, title, url, updated_on, sections: [{ title, body }] }`. `url`, `updated_on` (`YYYY-MM-DD`) and section bodies are `null` until Legal supplies them. When `url` is set, SET-15 opens it (ToS / Privacy URLs from config, M13 acceptance); otherwise show the section titles.
- Language: `lang` picks the text; missing Arabic falls back to English.

## 2. Tickets (SET-16c Contact, SET-18 Report a Problem) — Bearer token

| Route | Returns |
|---|---|
| `POST /support/tickets` (body below) | `{ data: Ticket }` (200) |
| `GET /support/tickets?limit=1..50` | `{ data: Ticket[] }` newest first |
| `GET /support/tickets/:ticketNo` | `{ data: Ticket }` (own tickets only, else 404 `TICKET_NOT_FOUND`) |

```json
{ "category": "gameplay", "source": "report_match", "match_id": "…",
  "description": "Match reward missing\nDuel ended, no RC",
  "device": { "device": "Pixel 8", "os": "Android 15", "app_version": "1.0.0" },
  "screenshot": "<base64>", "screenshot_mime": "image/png",
  "log": "<last client log lines>" }
```

- `category`: one of the six topics. `source` (optional): `help` (default) · `report_match` (post-match, send `match_id`) · `report_purchase` (STO-29, send `order_id` and/or `item`).
- `description`: 1–1000 chars, not blank. The ticket title is its first line (the form has no subject field).
- `device`: required; `app_version` = `Application.version`.
- `screenshot`: optional, base64 JPEG or PNG, at most 140 KB decoded; `screenshot_mime` is then required (`image/jpeg` | `image/png`). A file that is not a real JPEG/PNG → 400 `BAD_ATTACHMENT`, no ticket.
- `log`: optional, at most 16,000 chars (send the tail of the log).
- `Ticket` = `{ ticket_no: "SX-10001", title, category, source, status: open|in_review|resolved, sla_hours, created_at, updated_at, messages: [{ from: player|support, text, at }] }`. Response target: 24 h for `purchases`, 48 h otherwise.

## 3. Support replies → Inbox (M07) and push NT-029

- Each Support reply writes an Inbox row `type: "support_reply"`, `vars.ticket_no`, `text.en` = the reply, `deeplink: "sultanx://support/ticket/<ticket_no>"`, and sends NT-029 variant A ("Support replied" / "Ticket {ticket_no}: {reply_preview}", preview ≤ 60 chars).
- The deep link should open SET-16 on that ticket (`GET /support/tickets/:ticketNo`).

## 4. Suspended sign-in (APP-12) and the support token

- A suspended account's Google / Apple / guest sign-in still returns **400 with the same message** ("User account is not active"), so today's check keeps working, plus:

```json
{ "statusCode": 400, "error": "Bad Request", "message": "User account is not active!",
  "code": "ACCOUNT_SUSPENDED",
  "suspension": { "suspension_id": "…", "reason": "cheating|harassment|offensive_profile",
                  "case_no": "SX-BAN-30001", "status": "active",
                  "starts_at": "…", "ends_at": "… or null (permanent)", "duration_days": 7,
                  "can_appeal": true, "appeal": null },
  "support_token": "<opaque>" }
```

- **The client must read the whole 400 body** (today `ApiHandler` only passes the message text). Keep `support_token` in memory only (never PlayerPrefs); it lasts 1 hour and stops working once the suspension ends.
- A temporary suspension that has run out is lifted at sign-in, and sign-in goes on as normal.
- A blocked account with no suspension (e.g. deletion in progress) gets the plain 400 as before.

Routes for the APP-12 screen (no Bearer token; header `x-support-token: <support_token>`; missing/expired → 401 `SUPPORT_TOKEN_INVALID` → back to sign-in):

| Route | Returns |
|---|---|
| `GET /support/suspension` | `{ data: { suspension, tickets: Ticket[] } }` |
| `POST /support/suspension/appeal` `{ description, device, screenshot?, screenshot_mime?, log? }` | `{ data: { ticket, suspension } }` (SET-17) |
| `POST /support/suspension/tickets` (same body) | `{ data: Ticket }` (SET-18c, category `bans_reports`) |

- One appeal per suspension (rule 15): the appeal's `ticket_no` is the suspension's `case_no`; a second → 409 `APPEAL_USED`. After it, `suspension.can_appeal` is false and `suspension.appeal` = `{ ticket_no, status }`.
- The decision arrives as a Support reply (Inbox row + NT-029 once the Captain can sign in again). Reverse reinstates the account; Uphold keeps the suspension.

## 5. Staff routes (admin web; role Support 7 or Admin)

| Route | Use |
|---|---|
| `GET /support/admin/tickets?status&category&page&limit` | ADM-21a queue, oldest due first, `kpis: { open, over_sla, in_review, resolved }` |
| `GET /support/admin/tickets/:ticketNo` | ADM-21b detail (device, context, attachment list, thread, suspension) |
| `GET /support/admin/tickets/:ticketNo/attachments/screenshot\|log` | the stored file |
| `POST /support/admin/tickets/:ticketNo/reply` `{ text, status: in_review\|resolved }` | Send reply (→ Inbox + NT-029); a resolved ticket → 400 `TICKET_RESOLVED` |
| `GET /support/admin/appeals`, `GET /support/admin/appeals/:ticketNo` | ADM-20 list / detail (suspension, linked report case, appeal text) |
| `POST /support/admin/appeals/:ticketNo/decision` `{ decision: uphold\|reverse, text }` | Uphold / Reverse; not an appeal → 400 `NOT_AN_APPEAL` |
| `POST /support/admin/report-cases/:caseId/suspend` `{ permanent, duration_days?: 1..3650, note? }` | ADM-18b Suspend: closes the case as `suspended`, blocks the account, ends its session; already suspended → 409 `ALREADY_SUSPENDED` |
| `GET /support/admin/players/:playerId/suspensions` | ADM-17b suspension history |

Write routes leave an `admin_audit_log` row.

## 6. Codes

| Code | HTTP | When |
|---|---|---|
| `ACCOUNT_SUSPENDED` | 400 | sign-in refused, APP-12 data attached (§4) |
| `SUPPORT_TOKEN_INVALID` | 401 | missing / expired support token, or suspension over |
| `APPEAL_USED` | 409 | second appeal on one suspension |
| `TICKET_NOT_FOUND` | 404 | unknown ticket or someone else's |
| `TICKET_RESOLVED` | 400 | reply on a resolved ticket |
| `BAD_ATTACHMENT` | 400 | screenshot not a JPEG/PNG or over 140 KB |
| `NOT_AN_APPEAL` | 400 | appeal decision on a normal ticket |
| `ALREADY_SUSPENDED` | 409 | Suspend on an account that is already suspended |
| `PLAYER_NOT_FOUND` | 404 | suspension history for an unknown Player ID |

## 7. Open (not in the GDD yet)

- Help article texts (only the Royal Gold article has board text), legal document texts / URLs / dates, the App Store support URL.
- Suspension lengths offered to staff (the board shows none; the server takes 1–3650 days or permanent).
- Circle tickets' 24 h target (comes with M19).
