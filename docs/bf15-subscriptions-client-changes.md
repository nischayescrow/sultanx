# BF15 · M19 follow-ups: grace / hold, member car day 1, NT-039 VIP, NT-004, NT-020 (client changes)

GDD Subscriptions #17–#19, Notifications NT-004 / NT-020 / NT-039 (VIP refund), Number Plate Economy #17. Builds on `m19-subscriptions-client-changes.md`; nothing there is removed or renamed.

## 1. `GET /iap/vaults` and `POST /iap/vaults/claim` (LOB-05): two new fields per vault
```json
{ "data": { "vaults": [ { "kind": "string", "productId": "string", "name": "string", "active": "boolean",
  "paymentPending": "boolean", "pendingClaims": "number",
  "dailyRg": "number", "readyClaims": "number", "readyRg": "number", "claimed": "number", "claims": "number",
  "claimedToday": "boolean", "nextClaimAt": "string|null", "renewsAt": "string|null", "endsAt": "string" } ] } }
```
```json
{ "data": { "vaults": [ { "kind": "royal", "productId": "royal_vault", "name": "Royal Vault", "active": true,
  "paymentPending": true, "pendingClaims": 4,
  "dailyRg": 50, "readyClaims": 0, "readyRg": 0, "claimed": 0, "claims": 30,
  "claimedToday": false, "nextClaimAt": null, "renewsAt": "2027-04-08T07:00:00.000Z", "endsAt": "2027-04-08T07:00:00.000Z" } ] } }
```
- `paymentPending`: the renewal payment failed and the store is in its grace period (Falcon 3 days, Royal 7, set in Play Console). The vault stays listed and `active`, but nothing is claimable: daily claims bank (`pendingClaims`) and become ready together the moment the payment goes through. The renewal's instant RG (250 / 750) and its renewal receipt also wait for the payment. If the payment fails, the store moves to account hold = a lapse (NT-005 lapse notice, `active: false`) and the pending days never pay.
- A lapsed vault still lists its paid term's banked claims (`active: false`, `readyClaims` > 0): one claim takes them all (#18), no new daily claims start.
- The boards have no grace state; showing `paymentPending` is optional (no copy in the GDD yet).

## 2. VIP member car timing (Subscriptions #17)
- The season's member car + kit now arrives on the season's first day for every active VIP (daily server job, 03:40 Riyadh), or at purchase for a Captain who joins later in month 1. Once per season. A VIP in grace gets it once the payment goes through.
- Nothing changes in the payloads: `GET /iap/subscriptions` → `vip.memberCarOwned`, Inbox `member_car` (NT-019) and its push, as in M19.
- Month-2 accessory placeholder: `RIM-M01` (rim, asset id 801, Epic, source `vip`, never sold, no art yet), like `CAR-M01`. It is granted only when live ops puts it on a season that has a month 2 (Season 1 has one month).

## 3. Inbox: NT-039 "VIP refund" variant
A refunded VIP term writes `type: "refund"` with the VIP copy instead of variant A:
```json
{ "type": "refund", "nt": "NT-039", "title": "Purchase refunded",
  "body": "Google Play refunded your VIP membership. This term's VIP perks and member items have been removed.",
  "vars": { "store": "Google Play", "order_id": "GPA.1234-5678-9012-34567" },
  "deeplink": "sultanx://store/vip", "retention": "life" }
```
- CTA "View VIP" (Notifications Copy) → Store › VIP (STO-22). Vault refunds keep variant A (`deeplink` `sultanx://store/rg`, CTA "View balance").

## 4. Pushes
| NT | When | Copy | Deep link |
|---|---|---|---|
| NT-004 | 19:00 local, to Captains with a paid, auto-renewing vault whose claim today is open (not claimed today; cancelled-pending and grace excluded); expires at the daily reset (Asia/Riyadh) | A: "Your vault is open" / "{rg_daily} RG ready to claim today." | `sultanx://house/vault` → LOB-05b claim popup |
| NT-020 | At a Crown / 2-digit auction's VIP early window start, to VIP Captains with Monetization on who bid before or show a plate interest (a Remind me or an owned plate); expires at the window end | "Your VIP plate window is open" / "{plate_number} opens to VIP members 2 h before everyone. Bid now." CTA "View auction" | `sultanx://store/plates` → Plates › Auctions (STO-24) |

- Push data carries `nt`, `variant`, `deeplink` as for every push (EV-032 / EV-033 on the client as today).
- NT-004 copy B ("Banked note", Falcon only) is in the catalog but not sent: the GDD has no rule for who gets it.

## Unity checklist
- [ ] Deep link `sultanx://house/vault` opens the LOB-05b vault popup over the Lobby (not the Store front); no vault held → just the Lobby.
- [ ] Deep link `sultanx://store/plates` opens Plates › Auctions (STO-24).
- [ ] Deep link `sultanx://store/vip` opens Store › VIP; the NT-039 VIP Inbox row's CTA reads "View VIP".
- [ ] `paymentPending` / `pendingClaims` parsed (optional display; the claim button stays off while `readyClaims` = 0).
- [ ] LOB-06a copy per the fixed board: "$4.99 a week" / "$14.99 a month"; Royal "750 now + 50 RG a day, 30 claims".
