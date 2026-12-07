# BF22 · Rejoin a race within 90 s: client changes

GDD: Rank Algorithm #4 ("No reconnect within 90 s = −20 RXP … A killed and relaunched app that is back within 90 s counts as a reconnect"), Formulas #15, Game Modes #18, Elimination #12 / #21, UI Screen List PLY-09.

## What changed on the server

- **`POST /matches/:id/rejoin`** answers with 4 more fields, so a relaunched app can find its race again (see below).
- **The window is [last seen, +90 s).** "Last seen" = the later of the match start and the Captain's last accepted telemetry batch / rejoin. A rejoin at 89.999 s works; at **90.000 s** it is refused (it was accepted at exactly 90 s before), which matches PLY-09 reaching 0:00. Refused = `410 REJOIN_WINDOW_CLOSED`, and the Captain is marked `disconnected` (−20 RXP and no Base pay at settle; Drift Duel: the opponent wins; Elimination: placed when the 90 s ran out, #21).
- **New `GET /matches/:id/telemetry/head`** (needs `X-Match-Ticket`): where this slot's telemetry chain stands. A relaunched app lost its recorder; it continues the chain from here.
- **Telemetry gap rule:** a tick gap is accepted only when a rejoin tick lies inside it (`last end tick ≤ rejoin tick ≤ new tick_start`). Before, it compared arrival times, so a batch recorded before the drop that arrived after the rejoin call made the next batch fail with `409 TICK_DISCONTINUITY`. Batches queued before the drop can now be flushed in any order around the rejoin call.
- A Captain who drops, rejoins in time and races to the end settles like anyone else (no penalty, Base pay paid). Nothing changed in settlement.
- **Drift Duel, the rival does not come back (Rank #4 "the opponent wins"):** `POST /finish` with `exit: "finished"` before the end used to be a **quit** (−30 RXP) while the rival had no exit yet, and a dropped rival got one only at the deadline (end + 60 s). Now a Drift Duel rival whose last sign of life is 90 s or more ago is marked `disconnected` at that call and no longer counts as racing: the remaining Captain's early finish is `finished` (win, Base pay) and the match ends. A rival still inside the 90 s keeps the old rule (an early finish is a quit), so the client must wait out the window before ending the race. Elimination, Drift Club and Training are unchanged (an eliminated Captain who spectates sends no telemetry and is not a disconnect).

## `POST /matches/:id/rejoin` (200)

Schema (fields added by BF22 are the last 4):

```json
{
  "data": {
    "ticket": "string",
    "telemetry_key": "string",
    "claims": "TicketClaims",
    "status": "string",
    "resume_tick": "number",
    "server_time": "number",
    "fusion_session": "string | null",
    "started_at": "number | null",
    "ends_at": "number | null",
    "cuts": [
      { "window": "number", "end_tick": "number", "cut": ["number"], "position": "number | null", "draw": "boolean", "match_over": "boolean" }
    ]
  }
}
```

Example (Elimination, back at 2:35 after the 2:00 cut):

```json
{
  "data": {
    "ticket": "eyJ…",
    "telemetry_key": "q1…=",
    "claims": { "match_id": "6747…", "slot": 2, "mode": "elimination", "duration_s": 300 },
    "status": "live",
    "resume_tick": 3100,
    "server_time": 1798802135000,
    "fusion_session": "q-elim-6747…",
    "started_at": 1798801980000,
    "ends_at": 1798802280000,
    "cuts": [
      { "window": 1, "end_tick": 2400, "cut": [4], "position": 5, "draw": false, "match_over": false }
    ]
  }
}
```

- `resume_tick`: the server tick now; the first batch after the rejoin starts at or after it (the gap is stored as INACTIVE).
- `cuts`: every Elimination cut decided so far, in window order (`[]` in a Duel). If the own `claims.slot` is in a `cut`, the Captain was cut while away: show HUD-12, do not resume racing.
- Errors: `410 REJOIN_WINDOW_CLOSED` (90 s passed), `410 MATCH_ENDED` (past the end + 60 s), `410 MATCH_LEFT` (already quit / disconnected), `410 MATCH_CANCELLED`, `401` (ticket expired: end + 10 min).

## `GET /matches/:id/telemetry/head` (200)

```json
{ "data": { "next_seq": "number", "prev_hash": "string | null", "next_tick": "number", "points_total": "number", "server_time": "number" } }
```

```json
{ "data": { "next_seq": 31, "prev_hash": "pY3…", "next_tick": 3000, "points_total": 18420, "server_time": 1798802135400 } }
```

- Next batch: `seq = next_seq`, `prev_hash = prev_hash`, `tick_start ≥ resume_tick` (from the rejoin).
- `points_total`: the last accepted batch's `hud.points_total` (0 if none). Continue the running total from it, or the 2 % divergence check flags the batches after a relaunch.
- Read only: it is not a rejoin and does not count as a sign of life.

## Unity checklist

- [ ] On a mid-race drop: stop sampling, flush the open batch and keep the uploader queue; start the PLY-09 countdown from the **last telemetry ack** (`server_time`), not from when the drop was noticed (the server counts from its last sign of life).
- [ ] When the network is back: call `POST /rejoin`, then join `fusion_session` again; resume the recorder at `resume_tick` (same seq / hash in-process).
- [ ] Persist `{match_id, ticket, telemetry_key, fusion_session, mode, slot, last ack server_time}` while racing; clear it at the match end / quit. On launch, if it is there and the 90 s may not have run out, go straight back (PLY-09 "RECONNECTING…") instead of the lobby.
- [ ] After a relaunch: `POST /rejoin`, then `GET /telemetry/head`, then continue the chain (`next_seq`, `prev_hash`, total from `points_total`).
- [ ] Apply `cuts` missed while away (HUD-12 if the own slot was cut).
- [ ] `410 REJOIN_WINDOW_CLOSED` or the countdown at 0:00: PLY-09's result (the disconnect result: −20 RXP, no Base pay; Duel: the opponent wins).
- [ ] Remaining Captain: keep racing while a rival is away; end a Duel early (the legacy "Other Player is Disconnected" win) only once the rival's 90 s have run out, then `POST /finish` `finished`.
