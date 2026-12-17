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
