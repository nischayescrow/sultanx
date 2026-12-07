# M20 · Number plates round 2 (Drop Day feed + Remind me): client changes

Ashish Q14 (Drop Day ticker) and Q15 (Remind me on Drop Day and Auctions › Upcoming, STO-24). Store Design: Plates screen (Drop Day, Auctions "Live and Upcoming rows (Remind me)").

## 1. Drop Day feed: `GET /plates/drops/feed`

Poll it while Drop Day is on screen (Unity: with the drops list, every 20 s; under 60 s keeps the Captain counted). Each read counts the Captain as "here".

```json
{ "data": {
  "serverNow": "2026-11-22T12:00:00.000Z",
  "live": { "id": "…", "endsAt": "…", "plates": [
    { "key": "UAE:A:007", "display": "A 007", "copies": 50, "sold": 34, "left": 16 }
  ] },
  "next": { "id": "…", "startsAt": "…", "endsAt": "…", "reminded": false },
  "recent": [
    { "name": "Faisal", "key": "UAE:A:007", "display": "A 007", "edition": 34, "copies": 50, "at": "…" }
  ],
  "here": 214
} }
```

| Field | Meaning |
|---|---|
| `live` | The drop that is open now, with copies left per plate; `null` when none is open |
| `next` | The next drop to open (its open time) and the Captain's Remind me; `null` when none is scheduled |
| `recent` | The live drop's latest Edition buys, newest first (max 10). `name` is the buyer's display name only; no ids of other Captains are sent. Deleted accounts are left out |
| `here` | Captains whose Drop Day read the feed in the last minute; `null` under 10 (Number Plate Economy #32) or when the count is unavailable: hide the count |

Ticker line (board): `{name} got {display} · #{edition} · {ago}`, `ago` from `serverNow − at`; `name` is the Username, the client shows "A Captain" when it is empty (#33). Count: `{here} players here now`. The Next strip shows whenever `next` is set, also with no live drop (#34).

## 2. Drop Day Remind me

- `GET /plates/drops`: each drop gains `reminded: boolean` (only an upcoming drop can be `true`).
- **`POST /plates/drops/:id/remind`** → `{ reminded: true, opensAt }`. Idempotent.
  - 400 `NOT_UPCOMING`: the drop already opened.
  - 404 `DROP_NOT_FOUND`: unknown or cancelled drop.
- **`DELETE /plates/drops/:id/remind`** → `{ reminded: false }`. Idempotent.
- Button: `Remind me at 8 PM` ↔ `Reminder on · 8 PM` (clock ↔ check icon), toggles.

## 3. Crown auction Remind me (Auctions › Upcoming)

- `GET /plate-auction/active` and `GET /plate-auction/:id`: each auction gains `reminded: boolean` (only a scheduled auction can be `true`).
- `POST /plate-auction/:id/remind` → `{ reminded: true }` (unchanged route, now idempotent and pushed). 400 `NOT_UPCOMING` once it is live.
- **`DELETE /plate-auction/:id/remind`** → `{ reminded: false }`. Idempotent.
- Button: `Remind me` ↔ `Reminder on`, toggles.

## 4. The push

One push per Captain when the drop or auction opens (a minute sweep; claimed once, so never twice). None for a cleared reminder, a cancelled drop or a cancelled auction. Guests can set reminders (only bids need Sign up).

| Target | NT id | Deep link | Copy (Notifications GDD) |
|---|---|---|---|
| Drop Day | `NT-035` | `plates/dropday` | "Plate Drop Day is live" / "{count} numbered plates are on sale for 72 h." · CTA "View plates" |
| Crown auction | `NT-036` | `auction/{id}` | "{plate_number} auction is open" / "Bidding is open for {hours} h. Starting bid {start_rg} RG." · CTA "Bid now" |

Opening the push is the existing `notif_opened` with NT-035 / NT-036. The Unity NotifRouter does not route `plates/dropday` or `auction/{id}` yet (Inbox / Lobby owner; question for Maulik).

## 4b. Analytics: EV-031 `reminder_set`

Sent by the server when a Remind me is set or cleared (only when the state changes): `{ target: 'dropday' | 'auction', target_id, action: 'set' | 'clear' }`. The client sends nothing.

## 4c. Admin (ADM-14 Plate auctions)

- `POST /plate-auction/admin/batch` takes an optional `batchType: 'headline' | 'two_digit'`. When sent, every plate must run on that type's rules: 400 `BATCH_TYPE_MISMATCH` otherwise (code A 2-digit plates run on the headline rules).
- **`GET /plate-auction/admin/two-digit-week?country=UAE&at=…`** (LIVE_OPS) → `{ country, weekStart, weekEnd, count, cap, leadCap }`: 2-digit auctions counted in the country's week (Monday 00:00 GST, cancelled ones left out), `cap` = `plates.two_digit.batch_size`, `leadCap` = `plates.two_digit.lead_cap`. The admin panel proxies both.

## 5. Database

Migration `20261120100000-m20PlateReminders`: creates `plate_reminders` (+ indexes) and the `plates` feed index `dropId_1_acquiredAt_-1`, moves round 1's `plate_auctions.reminders` lists of scheduled auctions into `plate_reminders`, and removes the field.

## Unity checklist (done in `Assets/SultanX/Plates`, M20 round 2)

- [x] `PlatesApi`: `DropsFeed`, `RemindDrop(id, on)` (POST / DELETE), `Remind(id, on)` for auctions (POST / DELETE); `reminded` on `Drop`, `Auction`, `AuctionDetail`.
- [x] Drop Day ticker un-hidden: newest `recent` line ("{name} got {display} · #{edition} · 12s ago") + `here` count; the count hides when `here` is null; the ticker hides when no drop is live or there is neither a buy nor a count. A buyer with no Username reads "A Captain" (#33); the count shows only from 10 (#32).
- [x] Drop Day Remind me un-hidden on the next drop (the "Next" strip now shows whenever a drop is upcoming, also when none is live); toggles with POST / DELETE; state from `reminded`.
- [x] Auctions › Upcoming Remind me toggles (`Remind me` ↔ `Reminder on`, clock ↔ check, green when on); state from `reminded`.
- [x] The feed is read only while Drop Day is the visible tab (the screen's poll).
- [x] Remind me buttons at 25 px (board); the Next strip's hint gives way to the button.
