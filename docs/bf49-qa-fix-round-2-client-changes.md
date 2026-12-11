# BF49 QA fix round 2 (PC-3 Wave 1 on build 0.9.0 (2)): client changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update. No request fields were added or renamed. One error code and some copy are new, and a few server rules changed behind existing routes.

## 1. `POST /match/:id/rejoin`: 409 `CLUB_ROOM_ENDING` (TC-618, Drift Club #65)

A Drift Club Captain who comes back within the 90 s rejoin window returns to the same room only while more than 5 min of the room are left. Otherwise the call returns 409 `{ code: "CLUB_ROOM_ENDING" }`. Nothing is recorded against the Captain: no RXP penalty, no quit.

The client then goes to Drift Club matchmaking. BF49 Unity: `SxRejoinDriver` requeues and PLY-09 shows no RXP penalty row.

## 2. Duel: a silent rival is a drop, not a win by quit (TC-830)

The `RIVAL_SILENT_MS` (12 s) rule is an engineering placeholder, not a GDD rule. A Duel rival who has sent no telemetry for 12 s has dropped. The other Captain's early `finished` is therefore settled as the rival dropping, not as that Captain quitting.

No payload change.

## 3. `POST /auth/refresh`: previous refresh token accepted for 5 min (TC-219 / TC-346)

Sometimes a launch is killed right after a refresh, or the response is lost, so the phone never saved the new pair. Its previous refresh token now still rotates for 5 min after the rotation it missed. Later it is refused (401), as before. Two refreshes sent at the same time with the same token still get one success and one 401, as before: a request that had to wait for the refresh lock gets no grace.

The session stores `prevHashedToken` and `rotatedAt` (Redis session hash; nothing to migrate). No payload change.

## 4. Achievements view: tier targets from `ach_defs` (TC-897)

`requireAmount` and the progress cap in the achievements list now come from the tier thresholds in `ach_defs`, the same config the grants use (ADM-46). The legacy catalog is used only when no def lists the task. Same keys.

## 5. Inbox: RG pack receipt copy is NT-030 (TC-108)

Template `receipt` / `rg_pack` (EN):

| | Text |
|---|---|
| Before | "Royal Gold pack credited" / "Your purchase was validated and the Royal Gold is in your balance." |
| Now | "Purchase delivered" / "{pack_name} is yours. Receipt {order_id}: {price}." |

This is the GDD Notifications NT-030 copy (`{item_name}` = the pack name, `{receipt_no}` = the store order id). The template now requires `pack_name`, `order_id` and `price`. The IAP writer has always sent all three.

When Play gives no price, `{price}` is the pack's list price in USD.

The AR copy is unchanged; Phase 2 will cover it. Older receipts re-render with the new copy, because copy is applied on read.

## 6. Anti-cheat physics thresholds (TC-557)

The physics rule limits were updated (see `anti-cheat/rules/thresholds.ts`). No payload change.

## Unity checklist

- [x] `CLUB_ROOM_ENDING` on rejoin → Drift Club matchmaking, no penalty row (BF49 `SxRejoinDriver`, `HudFlows.HidePenalty`).
- [x] The refresh grace needs no client change. `NetworkMonitor_SocketReconnect` now keeps the session on a refresh timeout (BF49).
- [x] The Inbox renders the receipt `title` / `body` from the server; nothing to change.
- [ ] Kanak: the TC-897 achievement targets come from `ach_defs` (the seed changed in `achievement-catalog.seed.ts`).
