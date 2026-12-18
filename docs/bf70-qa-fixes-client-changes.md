# BF70 QA fixes: client changes

Backend branch `gdd-build`. Every field is added or wider than before: an older client keeps working.

## 1. Blocks: hidden Captains by Player ID (TC-660)

`GET /v1/friends/blocks/hidden?ids=`: `ids` takes 10-digit Player IDs as well as backend user ids (1 to 16, comma-separated, mixed is fine). The answer repeats each hidden id as it was asked. The race and the Drift Club know the other Captains only by Player ID.

## 2. Friends › Recent: mode name (TC-183)

`mode.name` is the game's own name for a known mode code ("Drift Duel"), not the text stored with the mode row ("DRIFT DUAL").

## 3. Leaderboards › Friends (TC-283)

A Qualifying friend's row carries `matches` (ranked matches this season): "QUALIFYING · 2/5". Other rows don't have the field.

## 4. Inbox: subscription mails (TC-896)

`subscription_renewal` vars, new: `kind` (`falcon` / `royal` / `vip`), `plan` ("Falcon Vault · $4.99 per week"; "weekly" / "monthly" when the store price isn't known), `next_renewal` (date text). Vaults only: `granted_rg`, `daily_claim` ("75 a day for 6 days"). There is no `per_day`: Subscriptions #12 never shows a daily price.

The VIP car mail has `membership` ("VIP · Season 1").

## 5. Store › Souk: the shelf is always 8 items (TC-328)

No shape change. A new Captain has no wishlist, views or purchases: the slots that stay empty take the Souk's best-sellers of any category (#11).

## 6. Match end: a silent rival (Duel)

No shape change. When the Captain finishes at the race end and the rival has already been silent, the result waits 10 s more, not end + 60 s. The rival's result and penalty don't change.

## 7. Post-match achievements: a level is earned once (TC-277)

`achievements[].tier_before` / `tier_after` never go below the level already earned. A win streak that ends used to send 0, so the post-match showed the first level as the next step. No shape change.

## 8. NT-005 push: VIP (TC-110)

The renewal and end pushes of the VIP Circle send `deeplink: sultanx://store/vip`. The vaults keep `sultanx://house/subscriptions` (the client opens Store › Vaults).

## 9. Photo packs (TC-304, TC-303)

A photo pack (PHO-001, PHO-002, PHO-003) gives its photos, from the Store and as a reward. The order's `granted` names only the pack.

- `GET /inventory/user` (`owned_avatars`) and `GET /inventory/user/items` list the photos with `packCode` / `packName`, and leave the pack itself out.
- Equip with the pack's asset id (1001, 1002, 1003) puts on its first photo (0, 6, 12). The answer and `equipped_avatar` carry the photo's id.
- Migration `20261217120000-bf70PhotoPackPhotos`: owners from before get the photos, an equipped pack becomes its first photo. No RC or RG moves. After it: `node --env-file=.env scripts/bf35-starter-photo-frame-clear-cache.mjs --yes`.

## 10. Royal Pack off sale

PHO-003 has 4 of its 6 photos (`photosToMake: 2`). A pack with photos to make is not `sellable` and is in no Store list. A purchase answers `NOT_FOR_SALE`. It sells again when `photosToMake` is 0. Then owners need the two new photos: run the migration's `up` again.

## 11. Vaults and VIP: renewals the server missed (TC-110)

No shape change. When a renewal arrives, and once for every membership that ended in the last 60 days, the server asks Google about each order it has not seen. A paid one opens as a normal week or month: instant RG at once, its daily claims saved up for the next claim, one Inbox mail, one NT-005 push. Unpaid and refunded orders give nothing, and no order pays twice.

The hourly subscription job does it. The Play service account needs the right to read orders ("View financial data, orders, and cancellation survey responses"); without it the job logs the refusal and tries again.
