# BF15 · M19 follow-ups: grace / hold, member car day 1, NT-039 VIP, NT-004, NT-020 (client changes)

GDD Subscriptions #7, #17–#20, Notifications NT-004 / NT-020 / NT-039 (VIP refund), Number Plate Economy #17. Builds on `m19-subscriptions-client-changes.md`; nothing there is removed or renamed. **BF15b (GDD 2026-11-26)** marks the round-2 changes.

## 1. `GET /iap/vaults` and `POST /iap/vaults/claim` (LOB-05): grace fields per vault
```json
{ "data": { "vaults": [ { "kind": "string", "productId": "string", "name": "string", "active": "boolean",
  "paymentPending": "boolean", "pendingClaims": "number", "pendingRg": "number",
  "dailyRg": "number", "readyClaims": "number", "readyRg": "number", "claimed": "number", "claims": "number",
  "claimedToday": "boolean", "nextClaimAt": "string|null", "renewsAt": "string|null", "endsAt": "string" } ] } }
```
```json
{ "data": { "vaults": [ { "kind": "royal", "productId": "royal_vault", "name": "Royal Vault", "active": true,
  "paymentPending": true, "pendingClaims": 4, "pendingRg": 200,
  "dailyRg": 50, "readyClaims": 0, "readyRg": 0, "claimed": 0, "claims": 30,
  "claimedToday": false, "nextClaimAt": null, "renewsAt": "2027-04-08T07:00:00.000Z", "endsAt": "2027-04-08T07:00:00.000Z" } ] } }
```
- `paymentPending`: the renewal payment failed and the store is in its grace period (Falcon 3 days, Royal 7, set in Play Console). The vault stays listed and `active`, but nothing is claimable: daily claims bank (`pendingClaims`, their RG `pendingRg`) and become ready together the moment the payment goes through. The renewal's instant RG (250 / 750) and its renewal receipt also wait for the payment. If the payment fails, the store moves to account hold = a lapse (NT-005 lapse notice, `active: false`) and the pending days never pay.
- BF15b: while `paymentPending`, `claimed` / `claims` describe the renewal being retried (e.g. 0 of 30), and the saved days are counted even before Play shows the new order (from the end of the last paid term).
- **BF15b · Subscriptions #20 (boards LOB-05c / LOB-05d):** a vault in grace **stays visible**. Lobby pill: amber **"Fix payment"**, no "n ready". Popup card: chip "Payment issue", "Claims saved" + `pendingRg`, "{n} days saved · granted when payment goes through", Renews "Payment pending", the line "Google Play couldn't take payment for {name}. Your daily claims are saved until it goes through.", button **"Fix payment"** (no Claim button) → the store's subscription page. Google Play in-app messaging for payment problems is on (client).
- A lapsed vault still lists its paid term's banked claims (`active: false`, `readyClaims` > 0): one claim takes them all (#18), no new daily claims start.

## 2. VIP member car timing (Subscriptions #17)
- The season's member car + kit arrives on the season's first day for every active VIP (daily server job, 03:40 Riyadh), or at purchase for a Captain who joins later in month 1. Once per season. A VIP in grace on that day gets it when the payment goes through, while still in grace; grace ending unpaid = no car.
- Nothing changes in the payloads: `GET /iap/subscriptions` → `vip.memberCarOwned`, Inbox `member_car` (NT-019) and its push, as in M19.
- Month-2 accessory placeholder `RIM-M01` (rim, asset id 801, Epic, source `vip`, never sold, no art yet). BF15b (#7): a one-month season (Season 1) gives the member car only; the accessory rotation starts with Rims in **Season 2 month 2** (config defaults; the live config moves with the new season calendar).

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
| NT-004 | 19:00 local, to Captains with a paid, auto-renewing vault whose claim today is open (not claimed today; cancelled-pending and grace excluded); expires at the daily reset (Asia/Riyadh) | A: "Your vault is open" / "{rg_daily} RG ready to claim today." · BF15b **B** "Banked note" / "{rg_daily} RG today. Unclaimed days bank for {bank_days} days." when the Captain has 1+ earlier days banked in the current term (`bank_days` = days left in the term) | `sultanx://house/vault` → LOB-05b claim popup |
| NT-020 | At a Crown / 2-digit auction's VIP early window start, to VIP Captains with Monetization on who show plate interest: any auction bid, any plate Remind me (NT-035 / 036), or a bought or won plate (the default 4235 does not count); expires at the window end | "Your VIP plate window is open" / "{plate_number} opens to VIP members 2 h before everyone. Bid now." CTA "View auction" | `sultanx://store/plates` → Plates › Auctions (STO-24) |

- Push data carries `nt`, `variant`, `deeplink` as for every push (EV-032 / EV-033 on the client as today).

## Unity checklist
- [ ] Deep link `sultanx://house/vault` opens the LOB-05b vault popup over the Lobby (not the Store front); no vault held → just the Lobby.
- [ ] Deep link `sultanx://store/plates` opens Plates › Auctions (STO-24).
- [ ] Deep link `sultanx://store/vip` opens Store › VIP; the NT-039 VIP Inbox row's CTA reads "View VIP".
- [ ] BF15b: grace state per LOB-05c / LOB-05d from `paymentPending` / `pendingClaims` / `pendingRg` (pill "Fix payment", card without a Claim button, "Fix payment" → the store subscription page); Play in-app messaging for payment problems on.
- [ ] LOB-06a copy per the fixed board: "$4.99 a week" / "$14.99 a month"; Royal "750 now + 50 RG a day, 30 claims".
