# `<module>`: module note

> **Tracker row:** #NN · Phase N · Risk High/Medium/Low · BFP card Fxx
> **Studied:** YYYY-MM-DD → YYYY-MM-DD · Actual N h · Confidence N/5
> **Code read at:** main @ `<commit>`

## 1. In one paragraph

- **What it does:** one or two sentences.
- **Why it exists:** the GDD rule or design reason, with the GDD file › sheet.
- **Who uses it:** the Unity screen or feature, and the modules that call it.

## 2. Where it sits

| | |
| --- | --- |
| **Uses** (modules it calls) | |
| **Used by** (modules that call it) | |
| **Unity doc** | `docs/…-client-changes.md` |
| **Config keys read** | |

### Entry points

| Type | Method / event | Path / schedule | Access | Called by (Unity screen, DriftGameAdmin, cron) |
| --- | --- | --- | --- | --- |
| HTTP | GET | `/…` | player | |

## 3. Files

One row per file, in reading order: module → schemas → repositories → services → controller → DTOs → types/helpers → tests.

| File | Kind | What it does | Key functions |
| --- | --- | --- | --- |
| `x.module.ts` | module | | |

## 4. Data

### MongoDB

| Collection | One document is… | Key fields (plain words) | Indexes | Written by | Read by |
| --- | --- | --- | --- | --- | --- |

**One real document** (from the local database, with personal data removed):

```json
{}
```

### Redis

| Key | Holds | TTL | Deleted by (incl. DriftGameAdmin) |
| --- | --- | --- | --- |

## 5. Flows

### Flow 1: <name>

```mermaid
sequenceDiagram
  participant U as Unity
  participant C as Controller
  participant S as Service
  participant DB as MongoDB
  U->>C: …
  C->>S: …
  S->>DB: …
```

1. Step in plain words.

## 6. Safety

What stops it acting twice or wrongly: idempotency keys, locks, unique indexes, transactions, validation, rate limits.

## 7. Edge cases and gaps

- ⚠ Anything the code does differently from the GDD, or leaves unfinished. Log the important ones on the BFP **Gaps** sheet.

## 8. Debug cheat sheet

| Player or admin says… | Check first |
| --- | --- |

## 9. The six questions (answer without notes)

1. What does it do, and which GDD rule makes it necessary?
2. Who calls it: which Unity screen, route or socket event, which modules, which cron?
3. What does it store: which collection, what is one document, which Redis keys?
4. What does it change outside itself (wallet, inventory, notifications, other collections)?
5. What stops it acting twice or wrongly?
6. If it broke, what would players notice, and what else would break?

## 10. Changes since I studied it

| Date | Commit | What changed | Note updated? |
| --- | --- | --- | --- |
