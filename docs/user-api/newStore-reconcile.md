# feature/newStore reconcile (2026-10-21)

Analysis only. Nothing was merged, cherry-picked or committed.

## Baseline

- `origin/gdd-build` and `origin/main` point to the same commit (`88f1fe2`). "Port onto gdd-build" therefore means **port onto a new branch from `main`**.
- Merge base: `fdbffe9`.
  - newStore: 4 commits since the base, 205 files, +24.5k / -8.7k.
  - gdd-build/main: 17 commits since the base, 335 files, +46.7k.
  - A direct diff between the two tips shows 520 files.
- gdd-build has **not touched** `modules/store`, `plate-auction` or `plate-lease` since the base, and it has no `iap` or `player-subscription` module. Nothing duplicates newStore's code. gdd-build only prepared some hooks:
  - `WalletSource.IAP / SUBSCRIPTION / VAULT / BUNDLE / PROMO`
  - inbox types `SUBSCRIPTION_RENEWAL` / `SUBSCRIPTION_LAPSE` (`inbox/types/inbox.types.ts:6,8`), which nothing produces yet
- newStore only calls `WalletService.applyCredit / applyDebit / getBalances`. Their signatures are unchanged on gdd-build. Every newStore credit also passes gdd-build's `assertCreditAllowed` (`wallet/ledger-policy.ts`).

## Verdict

| Module | Recommendation | Effort |
|---|---|---|
| store | **Port** onto a branch from main, with the fixes below | together with iap + subscription: ~3–4 dev-days |
| iap | **Port**, with fixes | (included above) |
| player-subscription | **Port**, together with store + iap (the three import each other) | (included above) |
| plate-lease | **Port** (small atomicity fix) | ~30 lines |
| plate-auction | **Port** after player-subscription lands | ~½ day + DriftGameAdmin change |

**Do not merge the branch as-is.** It also deletes unrelated files:
- `docs/feature-invCarThemeFlow-client-changes.md`, which is the docs template named in CLAUDE.md
- the crew and friends Unity docs, `Crew-Screens-Unity.docx` and `promts.md`
- test results and e2e cases

It also commits `tsconfig.tsbuildinfo`.

## GDD hard rules

| Rule | Result |
|---|---|
| RC earn-only / RG purchase-only, no exchange | **Pass.** No RC↔RG conversion code exists. Plates are RC-only (`store-purchase.service.ts:277`). Rare items have separate RC and RG prices (`:189-193`); confirm this matches the GDD. |
| A purchase never credits RC | **Pass.** IAP packs credit RG only (`iap.service.ts:178-185`). RC is credited only as a REFUND of an RC debit. |
| Every grant goes through the ledger with an idempotency key | **Pass for currency, one gap:** `resolveListingGrants` (`store-purchase.service.ts:613-661`) does not reject `AssetType.CURRENCY` / `XP` item grants. Those reach `game-data-transaction.service.ts:243-249` and `incrementWallet` directly, skipping the ledger. Block them in store and IAP grants. |
| A purchase needs a linked account | **IAP: pass.** Guests are blocked at `iap.service.ts:128` and `iap-subscription.service.ts:142`. **Plate bids (RG): no check, on either branch.** RG should only reach a guest through IAP, but add an explicit check or document why none is needed. |

## store

**Endpoints** (all need auth):
- **Reads (GET under `/store`):** `front`, `drop`, `showroom`, `rg-packs`, `subscriptions`, `catalog`, `item/:id`, `bundles`, `plates`, `archive`, `sale`, `wishlist`, `rename-cards`, `rentals`
- **Writes:**
  - `POST /store/purchase`, keyed by `idempotencyKey`
  - `POST /store/rent`, keyed by `idempotencyKey`
  - `POST /store/archive/:id/vote`
  - `POST` / `DELETE /store/wishlist/:id`
  - `POST /store/test-drive/:id`

**Breaking change for Unity:** `GET /store/list` is removed and its e2e tests are deleted.

**Collections:**
- `store` (~20 new fields)
- `store_shelves`, `store_purchases`, `store_wishlist`, `store_drops`, `store_showrooms`, `store_sales`, `store_votes`, `store_redrop_picks`
- `car_rentals`, `car_test_drives`

**Crons:**
- Rental expiry, every 5 min
- Re-Drop shortlist, 03:00 Riyadh on the 1st of each month

**Migrations:** `20261014100000-storeOfferModel`, `20261016300000-storeBundlesSales`, `20261016400000-storeArchiveVotes`.

**Size:** ~7.3k lines of source + 4.0k lines of specs.

**Ledger:** correct.
- Debits use `STORE` with key `store:purchase:{id}`.
- Refunds use `REFUND` with key `store:refund:{id}`.
- Rentals use `store:rent:` and `store:rent-refund:`.

**Cache keys (DriftGameAdmin must change its invalidation):**
- `store:{id}`: kept.
- `store:list:{assetType}:{lang}`: **removed**, so the admin's existing invalidation of it becomes dead code.
- New keys the admin must invalidate:
  - `store:house:{lang}`
  - `store:catalog:{offerType}:{lang}`
  - `store:item:{storeId}:{lang}`
  - `store:souk:shelf:{day}`
  - `store:drops:state`
  - `store:showroom:{kind}:{period}`
  - `store:sale:state`

**Fixes needed when porting:**
1. **Stale PENDING purchases.** There is no transaction around debit → grant → mark COMPLETED. A crash in between leaves a PENDING `store_purchases` row with the money already taken, and a replay returns `PURCHASE_IN_PROGRESS` forever. Add a reconciler, as IAP already has. gdd-build's `applyDebit` takes no session, so `runInMongoTransaction` cannot wrap it as-is.
2. **Debit errors.** Every debit error, including `LedgerPolicyException`, is mapped to `INSUFFICIENT_FUNDS` (`store-purchase.service.ts:543-551`). Map each error correctly.
3. **Item grants.** Reject CURRENCY / XP item grants (see the rules table).
4. **Tunables are hardcoded.** Move them into `config/keys` with DESIGN as editor:
   - `DISCOUNT_RULES`
   - `REFERENCE_RC_PER_DAY = 315` (this ignores gdd-build's Prosperity Index)
   - `SOUK_RULES`
   - rental prices
5. **Clock.** The store has its own time logic. Use gdd-build's `ClockService` (Asia/Riyadh). **GDD flag:** the Souk shelf day turns over at 8 PM **GST (UTC+4)**, but the platform runs on Riyadh time (UTC+3). Ask the GDD owner which is correct.
6. **Admin side.** newStore has no admin routes. Store authoring stays in DriftGameAdmin, outside gdd-build's `admin-audit` interceptor.

## iap

**Endpoints:**
- `POST /iap/google/verify`
- `POST /iap/google/subscription/verify`
- `POST /iap/google/rtdn`: `@Public`, `@SkipThrottle`, protected by a Pub/Sub OIDC token
- `GET /iap/vault`
- `POST /iap/vault/claim`
- `GET /iap/subscription-card`
- `POST /iap/subscription-card/dismiss`

**Collections:** `iap_purchases`, `iap_rtdn_events`.

**Crons:**
- Subscription re-sync, hourly at :07
- Voided purchases, daily at 03:20 Riyadh

**Verifier:** Google Play Developer API over REST, using `google-auth-library` (already a dependency), plus a `MockIapVerifier`.

**New env vars** (in the shared `env.validation.ts`): `IAP_VERIFIER`, `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_SERVICE_ACCOUNT`, `IAP_ALLOW_TEST_PURCHASES`, `IAP_RTDN_AUDIENCE`, `IAP_RTDN_SERVICE_ACCOUNT_EMAIL`.

**Size:** ~2.5k lines of source + 1.0k lines of specs.

**Fixes needed when porting:**
1. **Vault claim source.** Vault claims credit with `WalletSource.IAP` (`iap-subscription.service.ts:663`); use `VAULT`. Instant subscription RG (`:323`) must stay `IAP`, because `SUBSCRIPTION` is not in gdd-build's RG credit sources.
2. **Mock verifier in production.** Nothing stops the mock verifier from running in production (`iap.module.ts:56`). Refuse `IAP_VERIFIER=mock` when the environment is production. DG has no `NODE_ENV` today, so key this on a staging/prod flag.
3. **Subscription inbox messages.** Write the gdd-build inbox messages `SUBSCRIPTION_RENEWAL` and `SUBSCRIPTION_LAPSE` on renewal and lapse.
4. **Policy decision (Nischay / GDD):** refund clawback is capped at the current balance (`iap.service.ts:369`, `iap-subscription.service.ts:383`). RG the player already spent is never recorded as owed.

## player-subscription

- No controller: a service, a repository and a vault-days util.
- **Collections:** `player_subscriptions`, `player_prompts`.
- **Cache key:** `iap:subs:{userId}`. DriftGameAdmin must invalidate it if it edits subscriptions.
- **Migration:** `20261016200000-playerSubscriptions`.
- **Hardcoded tunables:** `CIRCLE_RG_PACK_BONUS_PERCENT=10`, `CIRCLE_AUCTION_EARLY_MS` (2 h) and `SUBSCRIPTION_CARD_RULES`. Move them to a config key with DESIGN as editor.
- No rule violations. Nothing in it boosts RC.

## plate-lease

- `grantLease` / `revokeLease` move from a read-modify-write `updateById` to the atomic `applyOwnedOps` `put`/`pull`. This fixes a lost-update race with concurrent plate grants.
- It depends on `PlayerInventoryRepository.applyOwnedOps`, which exists only on newStore, so port it with the inventory changes.

## plate-auction

**What changes:**
- **Circle early access:** Sultan's Circle members see and can bid on SCHEDULED lots that open within 2 h.
  - `GET /plate-auction/active` adds `earlyAccess: boolean`.
  - `applyLeadingBid` accepts `status ∈ {LIVE, SCHEDULED}`.
- `findNextStart()` feeds the store's `nextAuctionAt` teaser.
- No new socket events, crons, cache keys or migrations.

**Escrow and ledger:** unchanged and sound on both branches.
- Bids debit RG with key `debit(bidId)`.
- All refund paths credit RG through `REFUND` with key `refund(bidId)`, so a double refund is impossible.
- A Redis lock and a CAS on the leading bid protect concurrent bids.

**New risk: stranded escrow on SCHEDULED lots.** `closeDueAuctions` only processes LIVE lots. If DriftGameAdmin cancels, deletes or edits (`minBid` / `reservePrice` / `startsAt`) a SCHEDULED lot that already has Circle bids, that RG stays in escrow. DriftGameAdmin must either refund those bids with the same `refund(bidId)` key or block such edits once `bidCount > 0`.

**Smaller items:**
- `findScheduledOpeningBy` has no limit and no cache.
- Early bids are broadcast to the auction room, including to non-members.
- **GDD check:** confirm that "Circle 2 h early" (Subscriptions › Rules #17) really means *bidding* before the lot opens, not only seeing it early.
- **Unity note:** the `earlyAccess` note lives in `feature-newStore-client-changes.md`. Copy it into `feature-plateAuction-client-changes.md` with a Unity checklist line.

## Cross-cutting conflicts

| Area | newStore | gdd-build/main | Risk |
|---|---|---|---|
| user | `username` / `usernameLower` + unique index, `renameCards`, `firstPurchaseAt`, `POST /user/rename`, migration `20261016100000-userUsername`. `user_name_history` is `{username, usernameLower}` | `user_name_history` is `{name, changedAt}`; `firstName` is the username (`isUsernameTaken` → `existsByFirstName`) | **High.** Pick one username model first, then rebuild rename cards on it |
| auth.service | 4 `computeXpFill` substitutions | ~354 lines rewritten | Medium: re-apply by hand |
| playerlevel / level-progress | Level ladder, cap 50, atomic `claimLevelUp`, `GRANT_LEVEL_REWARDS` retry job, unique-index migration `20261016500000`, removes `GET /level-progress/test` | `@AdminOnly` on that route + spec edits | Low (code) / medium (tests) |
| game-data-transaction, queue, player-inventory | `applyOwnedOps` / `OwnedArrayOp`, rental expiry | Unchanged (inventory: controller and spec only) | Low |
| app.module | Adds `IapModule`, `PlayerSubscriptionModule` | Re-enabled missions, added 9 modules | Keep main's version, add the 2 modules |
| env.validation.ts | 6 IAP vars | Many changes | Shared file: merge by hand |
| i18n common.json | ~30 keys | 4 keys at the end of the file | Low (append conflict) |
| migrations | 6 files dated 1014–1016 | Files dated 1017–1020 | They run out of date order on DBs that already have main's migrations. Only `user_name_history` overlaps. |

## Porting plan

1. **Branch:** create a new branch from `main` (e.g. `nischay/store-port`). Check out from `origin/feature/newStore` only these directories:
   - `modules/store`, `modules/iap`, `modules/player-subscription`
   - their migrations, the seed scripts, `scripts/store-smoke.mjs`
   - `docs/feature-newStore-*`
2. **Cross-cutting files:**
   - Take the game-data-transaction, player-inventory (service/repo) and queue changes.
   - Take the playerlevel / level-progress source + the unique-index migration.
   - Take the small car-config, match-player-data, challenge, assetData and plate-* hunks.
3. **User identity (~1 day):**
   - Decide on the username model.
   - Merge the two `user_name_history` shapes and adapt the `userUsername` migration.
   - Re-implement rename cards, `markFirstPurchase` and `getRenameState`.
4. **Hand-merge:** `app.module`, `env.validation`, i18n, auth `computeXpFill`.
5. **Fixes (~1 day):**
   - Vault claims use `VAULT` as the source.
   - Production guard against the mock verifier.
   - Reject CURRENCY / XP item grants.
   - Map debit errors correctly.
   - Reconciler for stale PENDING purchases.
   - Subscription inbox hooks.
   - Move store / Circle tunables into `config/keys`.
   - Use `ClockService`.
   - Turn `CIRCLE_AUCTION_EARLY_MS` into a config key.
   - Add a limit to `findScheduledOpeningBy`.
6. **Verify:**
   - `npm run build`, `npm test`, e2e against **local** Mongo + Redis.
   - Update the e2e tests for the removed `/store/list`.
   - Write the Unity doc for the store API change (`/store/list` → new endpoints) with a checklist.
7. **DriftGameAdmin:**
   - Invalidate the new cache keys + `iap:subs:{userId}`.
   - Mirror the new `store` schema fields.
   - Refund or lock SCHEDULED auction lots that have bids.
