# BF71 level items and Match History draws: client changes

Backend branch `gdd-build`. Every field is added: an older client keeps working, so the server can go live first.

## 1. Level track: is the item ready? (Level Rewards #14)

`GET /v1/playerlevel/findall`: `placeholder` is now `true` for every level whose item can't be given yet:

- the level holds a stand-in code (`CAR-TBD-L05`), as before;
- new: the level has a final item code, but that item isn't in this server's catalog, or it is a car whose model isn't in the catalog.

The client shows "Coming soon" instead of the tick on a reached level while it is `true`.

## 2. Level-up after a match

`progress.level.ups[]` carries `item_pending` (boolean). `true`: the item was not given now and arrives later. The client shows "COMING SOON" instead of "NEW REWARD". The 50 RC is paid either way (`rc`).

## 3. The item arrives later

When the level gets its item (ADM-49) and the catalog has it, the server gives it to every Captain who already reached that level, once, within about 5 minutes (a large group takes several runs). It pays no RC. A Captain who already owns the item keeps it and still gets the message.

Inbox message (NT-042), type `level_reward`, category `progression`, kept 90 days, no push:

| Var | Example |
|---|---|
| `level` | `5` |
| `item_name` | the item's catalog name |
| `item_code` | `CAR-…`, `TRL-…` |

CTA: Open Garage. An older client shows the same title and text as a plain notice.

## 4. Reward cars come with their kit

A car given as a reward (level, Battle Pass, Daily Reward) now brings its model and its kit parts, as a bought car does. No shape change: they appear in the inventory read.

## 5. Match History: DRAW (Stats & History › Result)

`GET /v1/profile/history` and `/v1/profile/:playerId/history`: every row carries `draw` (boolean). `true` only for a Drift Duel that ended level. `result` stays `"win"` on such a row, because an older client draws an unknown result as a Drift Club session. Read `draw` first.

An Elimination draw stays the shared 1st place (`position: 1`).
