# Plate auction — Unity / client change notes

Track every API, response, and socket payload change to plate auctions so Unity can update before deployment.

---

## 2026-10-13 — Bid safety fixes (escrow order, concurrency, idempotency, lifecycle)

### Summary

Bidding is now processed one bid at a time per auction, and RG only moves for a bid that ends up leading. Response shapes are **unchanged**. What changes for the client is which status codes can come back, which auctions are listed, and how raising your own bid is charged.

### HTTP APIs

#### `GET /plate-auction/active`

Now returns **only `status: "live"`** auctions (the ones that accept bids). Scheduled auctions are no longer listed early; the server opens them automatically (within ~1 minute of `startsAt`) and emits the existing auction-opened socket event.

**Action:** Refresh the list on the auction-opened event instead of showing scheduled lots as biddable.

#### `POST /plate-auction/:id/place-bid`

Request and success response keys are unchanged (`auctionId`, `bidId`, `amount`, `currentHighestBid`, `endsAt`, `antiSnipeApplied`, `walletTransactionId`).

**New / changed error responses**

| Status | Message | When | Client action |
|-----|-----|-----|-----|
| 409 | `Auction is busy processing another bid, please retry!` | Many bids hit the same auction at once | Retry after a short delay with the **same** `idempotencyKey` |
| 409 | `Bid is still being processed!` | Same `idempotencyKey` re-sent while the first submit is still running | Retry shortly with the same key |
| 409 | `Idempotency key already used!` | Key belongs to another user or another auction | Generate a new key per bid |
| 400 | `Insufficient RG balance!` | Not enough RG for the **full** bid amount | Unchanged; the current leader keeps the lead |
| 400 | `Bid must be at least N RG!` | Someone outbid you between your screen refresh and submit | Refresh `currentHighestBid` and re-bid |

**Idempotency:** re-sending a bid with the same `idempotencyKey` now always returns the original bid (200, same `bidId`) and never charges twice. Use one new key per bid tap and reuse it for retries of that tap.

**Raising your own leading bid:** the player must hold the **full new amount** in RG. The new amount is charged first, then the previous own bid is refunded in full, so the net change equals the difference. The previous own bid shows `status: "outbid"` in my bids.

#### `GET /plate-auction/bids/my`

Bids still being processed (internal `pending` status) are not returned. Status values Unity can see are unchanged: `active`, `outbid`, `won`, `refunded`.

#### `GET /wallet`, `GET /wallet/transactions`

**Removed.** Both routes now return 404. RC/RG balances keep coming from the user payload (`totalRc`, `totalRg`).

### Socket

No payload changes. The auction-opened event now also fires when a scheduled auction opens automatically at `startsAt`.

### Unity checklist

- [ ] Auction list: show only what `GET /plate-auction/active` returns; refresh on auction-opened
- [ ] Place bid: send a fresh `idempotencyKey` per bid tap; reuse it when retrying that tap
- [ ] Place bid: handle 409 (busy / still processing) with a short retry using the same key
- [ ] Place bid: on 400 minimum-bid errors, refresh the auction and show the new minimum
- [ ] Raise own bid: check `totalRg` against the full new amount before enabling the button
- [ ] Remove any calls to `GET /wallet` and `GET /wallet/transactions`
