# BF33 · Follow-ups from Ashish §56–§63: client changes

GDD 2026-11-28: Content Plan › Year-1 Drop Calendar, Store Catalog › Cars (CAR-005 Release 07 Jan 2027), Store Design #13 / #21, Rank Algorithm #4, Elimination #21, Game Modes #18.

## What changed on the server

- **Drop 02 on Thu 7 Jan (Content Plan W2):** Drop 02 = **CAR-005 Stallion Gold** (Legendary, 6,000 RG), live **Thu 7 Jan 2027 8 PM GST**. Drop 01 (the launch line-up, live at soft launch Fri 1 Jan) now ends when Drop 02 opens, so `GET /store/front` `drop.endsAt` reads **2027-01-07T16:00:00Z** during launch week (it read 14 Jan before) and `footer.nextDrop.at` is 7 Jan. A drop's window now ends at the earlier of its 7-day slot and the next drop's opening (also at a country's EX-011 hour). The 14 / 21 / 28 Jan drops are new themes not authored yet, so they are not in the config. Live config: migration **`20261128120000-bf33StoreDrop02Jan7`** (moves only the date of the CAR-005 drop; the hour stays as stored).
- **Archived → Live only through a Re-Drop (Store Design #13):** ADM-15b refuses a direct Archived → Live with **400 `CATALOG_REDROP_ONLY`** and a message saying why. The move is allowed only while a Re-Drop in `store.redrops` that lists the item is open (its week: Thursday 8 PM GST + 7 days). `store.redrops` may now list an item Archived in ADM-15. `GET /catalog/admin/items/:code` adds `relist` (admin only; see below).
- **A disconnect whose match ends inside the 90 s (Rank #4, Elimination #21, Game Modes #18):** no disconnect penalty. The Captain keeps the result reached (Duel: by points; Elimination: the place by the cuts / race end), the match counts as **completed**, **Base pay is paid**, and RXP is the normal result RXP. The −20 RXP (Duel: loss, the opponent wins; Elimination: the lowest open place when the 90 s run out) applies only when the 90 s run out **before** the match ends. In `GET /matches/:id/result` such a Captain's `exit` is **`finished`** (the stored participant exit stays `disconnected`).

## Admin: `relist` in the ADM-15b item detail

Schema (added field only; `null` unless the item is Archived):

```json
{ "relist": { "allowed": "boolean", "redrop": { "id": "string", "name": "string", "at": "string", "open": "boolean" } } }
```

Example (Archived, in a Re-Drop that has not opened yet):

```json
{ "relist": { "allowed": false, "redrop": { "id": "RD-2027-03", "name": "March Re-Drop", "at": "2027-03-18T16:00:00.000Z", "open": false } } }
```

- `redrop` = the open Re-Drop that lists the item, else the next planned one, else `null`.

## Unity checklist

- [ ] Nothing required: the Store already shows `drop.endsAt` / `footer.nextDrop.at` from the server, and G06 already shows the normal result when `exit` is `finished`.
- [ ] (Check) In launch week the Featured countdown reads "Ends in …" to Thu 7 Jan 8 PM GST.
- [ ] (Check) A Captain who drops inside the last 90 s of a Duel / Elimination sees the normal result with Base pay, not "DISCONNECTED · NO RETURN WITHIN 90 S".
