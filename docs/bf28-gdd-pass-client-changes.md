# BF28 · GDD pass for Ashish §54: client changes

GDD 2026-11-26: Tycoon Economy #13, Drift Club #9, Notifications Rules #7 / #9, Elimination #21, Legal #3, Authentication #5, Store Design #21, Player Statistics (Current Win Streak).

## What changed on the server

- **Prosperity Index per Income line (Tycoon #13):** match RC is paid as `floor(from_exp × index) + floor(base_pay × index)`, so the winnings slip adds up. At ×1.05 a Duel with 18 + 10 base pays **28** (it paid 29 before). At ×1.00 nothing changes.
- **Drift Club 30 RC/day cap counts RC paid (Drift Club #9):** the daily counter (`rc.today`, the HUD chip "x / 30 RC TODAY", PST-12 `club.rc_today` / `rc_before` / `rc_counted`) now moves by the RC actually paid after the Prosperity Index, not the base prize. A prize that would pass 30 pays only up to 30. At ×1.00 nothing changes.
- **Notifications:** transactional pushes (receipts, refunds, support replies; NT-005 / 018 Won + Refund / 029 / 030 / 037 / 038 / 039) are sent at once, quiet hours or not. The 72 h dedupe blocks a repeat of the same NT for the **same trigger** only. NT-039 is in the catalog (Inbox only).
- **Elimination leaver (#21):** a disconnect takes its finish position when the 90 s run out without a reconnect (a quit: at the moment of quitting, as before). Base pay / RXP for a disconnect are unchanged.
- **Account deletion (Legal #3):** `DELETE /user/delete/me` now schedules the purge **30 days** later (it was 30 seconds). Signing back in within the 30 days cancels it (as before). The request now also **signs the player out**: the session is ended and the socket is disconnected, so the old access token returns **401** right after the 200. Only a fresh sign-in gets back in (and cancels the deletion), so a player can no longer keep playing on the old session and be purged mid-play.
- **Drop 01 (Store Design #21):** the launch drop goes live at soft launch, **1 Jan 2027 00:00 Riyadh** (a Friday), and stays the store's drop until Drop 02 opens on Thu 14 Jan 8 PM GST. `drop.opensAt` / `drop.endsAt` carry these instants.
- **Win streak (Player Statistics):** a draw keeps the current win streak (it neither adds nor ends it); a loss or a quit ends it. `GET /profile/:playerId/stats` `streak_current` / `streak_best` follow this from the next settled match (rows settled before BF28 have no draw flag). Drift Duel `wins` / `win_rate` no longer count a draw (a draw is a match, not a win); an Elimination draw (R17, everyone 1st) is still a 1st-place finish.

## Match result `rc`: 2 new fields (Drift Duel, Elimination)

Schema (added fields only):

```json
{ "rc": { "from_exp_paid": "number", "base_pay_paid": "number" } }
```

Example (×1.05):

```json
{ "rc": { "base": 28, "from_exp": 18, "base_pay": 10, "from_exp_paid": 18, "base_pay_paid": 10, "prosperity_index": 1.05, "granted": 28 } }
```

- `from_exp_paid + base_pay_paid = granted`. Absent when nothing was paid (held / voided) and on results settled before BF28.

## Unity checklist

- [ ] Account deletion: after `DELETE /user/delete/me` returns 200, clear the saved tokens and go to the sign-in screen (do not auto sign in again: a sign-in cancels the deletion). Tell the player that signing in within 30 days cancels it.
- [ ] Nothing required: the slip already shows `granted` and the Prosperity row `base → granted`; the Club chip already shows the server's `rc.today`.
- [ ] Optional: show each line's paid amount (`from_exp_paid`, `base_pay_paid`) on the Income slip when the index is not 1.00.
- [ ] Store: the launch-day kicker copy says "Thursday drop" while Drop 01 opens on a Friday (GDD copy; no change unless Ashish asks).
