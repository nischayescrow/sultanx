# Admin Panel — Improvements & Bugs

**For:** Smit (design) · Kanak (admin FE/BE)
**Tested by:** Nischay
**Started:** 2026-12-14
**Build tested:** `main` @ `c7de8bc`
**Environment:** local (admin FE `:3001`, admin BE `:5001`, local Mongo/Redis)

This doc lists the design suggestions and bugs found while manually testing the Sultan X admin panel. Nothing here has been fixed yet. Screenshots are in [`images/`](images/), named after the item ID (for example `ADM-IMP-001.png`).

**Total: 4 items**
- 1 functional bug, open on the Unity side (ADM-IMP-001)
- 2 suggestions across the whole panel (ADM-IMP-002, ADM-IMP-003)
- 1 suggestion for the Item catalog (ADM-IMP-004)

## Summary

| ID | Page / area | Type | Severity | Owner | Status | Title |
|---|---|---|---|---|---|---|
| [ADM-IMP-001](#adm-imp-001--training-mode-still-playable-in-unity-after-admin-turns-it-off) | Live Ops › Lobby Config › Training | Func (Unity) | High | Kanak (Unity) | Open | Training mode still playable in Unity after admin turns it off |
| [ADM-IMP-002](#adm-imp-002--show-roles-not-peoples-names-across-the-admin-panel) | Whole panel (first seen on Live Ops › Ranked activation) | Suggestion | Medium | Kanak | Built, not deployed | Show roles, not people's names, across the admin panel |
| [ADM-IMP-003](#adm-imp-003--admin-can-edit-every-game-value-with-a-warning-before-big-changes) | Whole panel (first seen on Design Config › Scoring constants) | Suggestion | High | Smit → Kanak | Open | Admin can edit every game value, with a warning before big changes |
| [ADM-IMP-004](#adm-imp-004--show-and-upload-item-images-in-the-item-catalog-same-image-as-the-game) | Live Ops › Item catalog / Item edit | Suggestion | Medium | Smit → Kanak (+ Unity) | Open | Show and upload item images in the Item catalog (same image as the game) |

## Suggested order of work

1. **ADM-IMP-001:** Unity ignores the Training "Mode on" switch, so admins can't close the mode. Fix this first.
2. **ADM-IMP-002:** replace hard-coded names with role names across the panel. It's one pass over the files listed in the item. Do it before the next staff change makes the text wrong.
3. **ADM-IMP-003:** the biggest change. Agree on it with Design/Lead first, then Smit designs the warning dialog, then Kanak opens the screens one by one, starting with Scoring constants. It also needs changes in the user backend (DriftGame).
4. **ADM-IMP-004:** item images. Smit sets the image size and the default image first. Showing a thumbnail is quick. Uploading images that Unity then shows without an app update is the larger part, and it needs the Unity side.

## How to read this

- **ID:** `ADM-IMP-###`, in the order found. If the same issue shows up on another page, it gets an extra screenshot (`ADM-IMP-001b`) on the existing item, not a new ID.
- **Type:** `UI` (layout, styling, text, responsiveness) · `Func` (wrong behaviour, API errors, data issues) · `Suggestion` (improvement, not a defect)
- **Severity:** `High` (blocks a task or corrupts/loses data) · `Medium` (wrong behaviour with a workaround) · `Low` (cosmetic or minor)
- **Owner:** `Smit` (needs a design decision or new visual) · `Kanak` (code change) · `Smit → Kanak` (design first, then code)
- **Status:** `Open` until fixed.

---

## Items

### ADM-IMP-001 · Training mode still playable in Unity after admin turns it off

- **Page / area:** Live Ops › Lobby Config (`/lobby-config`) › Modes › Edit · Training
- **Type:** Func (Unity client)
- **Severity:** High. The admin switch has no effect, so ops can't close a mode.
- **Owner:** Kanak (Unity)
- **Status:** Open (Unity side)

**Steps to reproduce**
1. In the admin panel, open Live Ops › Lobby Config and click **Edit** on **Training**.
2. Turn **Mode on** off. Leave **When off** as "Show 'Temporarily Unavailable'" and enter a message (for example "Testing admin").
3. Save, and make the new lobby config version live.
4. Open the Unity game and go to Mode Select.

**Expected:** The Training tile is locked and shows "Temporarily Unavailable" with the admin message, plus the "Will open by" timer if one is set. Tapping it does not start a Training match.
**Actual:** The Training button still works, and the player can start Training as if the mode were on.

**Screenshot:** ![ADM-IMP-001](images/ADM-IMP-001.png)

**Note:** The admin side saves the setting. This issue is **open on the Unity side**: the client doesn't read or respect the Training `enabled` flag.

**Likely area:**
- Admin: the toggle sets `modes.training.enabled` in the `lobby` game config (`frontend/src/features/game-config/components/LobbyForm.tsx:189`, page `frontend/src/pages/LobbyConfig.tsx:41`).
- Unity: the Mode Select screen and Training button. They should read the live `lobby` config from the user backend.

**Suggested fix (Unity):**
- On Mode Select, read `modes.training.enabled` from the live lobby config.
- When it is `false`, follow the "When off" setting: show the locked "Temporarily Unavailable" tile with the off message (Arabic when filled) and the optional timer, or hide the tile.
- Block the tap, so no Training session starts.
- Re-check when the config refreshes, so a mode turned off mid-session also closes.

---

### ADM-IMP-002 · Show roles, not people's names, across the admin panel

- **Page / area:** Whole admin panel. First seen on Live Ops › Ranked activation (`/ranked-activation`).
- **Type:** Suggestion
- **Severity:** Medium. Nothing is broken today, but the text goes wrong as soon as someone changes role.
- **Owner:** Kanak
- **Status:** Built on branch `pc2/adm-imp-002` (2026-12-18); waits for Kanak's push and Nischay's deploy

**What's wrong**
The panel prints people's names as the approver or owner: "Bilkesh (Lead) approves", "Approves Bilkesh (Lead)", "Send to Ashish", "Smit art", and so on. The permission checks already use **roles** (`LEAD`, `DESIGN`, `ADMIN`…), so any LEAD account can approve, but the screen says a named person must. When the Lead changes, every one of these screens becomes wrong and needs a code change.

**Expected:** The panel names the **role**: "Lead approves", "Approves: Lead", "Send to Design", "Art team". Any account with that role can do the action, and nobody has to edit the panel when the team changes. If a real person must be shown (for example who actually approved something), it comes from the account that did it, such as the audit record's `by_name`, never from hard-coded text.

**Screenshot:** ![ADM-IMP-002](images/ADM-IMP-002.png). The red boxes mark "Bilkesh (Lead)" in the page intro and in each mode card's "Approves" line.

**Suggested wording**

| Today | Change to |
|---|---|
| Bilkesh (Lead) / LEAD (Bilkesh) / Bilkesh / LEAD | Lead |
| Bilkesh (Live Ops manager, LEAD) | Lead |
| Bilkesh picks the items | Lead picks the items |
| Ashish (review, design changes) | Design |
| Smit (art) | Art team |

**Where it appears (user-visible text only)**
Code comments that mention names are only a record of who decided what, so they can stay.

*Bilkesh → Lead*
- `frontend/src/pages/RankedActivation.tsx:26, 30, 37, 135` (the screenshot: intro, "Approves" line, alert row, "Bilkesh was alerted")
- `frontend/src/pages/PriceChanges.tsx:122, 130`
- `frontend/src/pages/ItemEdit.tsx:262, 493, 503, 541`
- `frontend/src/pages/ItemCatalog.tsx:363`
- `frontend/src/pages/Deals.tsx:278, 290, 348, 701`
- `frontend/src/pages/BattlePassEdit.tsx:309, 418, 692, 897, 903`
- `frontend/src/pages/BattlePasses.tsx:21, 24`
- `frontend/src/pages/LiveEventEdit.tsx:182, 464, 649`
- `frontend/src/pages/LiveEvents.tsx:169`
- `frontend/src/pages/DailyRewardCalendar.tsx:65`
- `frontend/src/pages/Staff.tsx:40` ("What each role can do")
- `frontend/src/features/battle-pass/components/PassDraftBar.tsx:72`
- `frontend/src/features/deals/drops.logic.ts:32, 34`
- `frontend/src/features/deals/useDealsData.ts:112`
- `frontend/src/features/experiments/experiments.type.ts:215, 303`
- `frontend/src/features/experiments/useExperimentsData.ts:103`
- `frontend/src/features/game-config/components/LevelRewardsForm.tsx:217, 249`
- `frontend/src/features/game-config/components/LobbyForm.tsx:65`
- `frontend/src/features/game-config/components/ProsperityForm.tsx:65`
- `frontend/src/features/game-config/components/ReviewPanels.tsx:40`
- `frontend/src/features/game-config/missionBoardChecks.ts:15`

*Ashish → Design*
- `frontend/src/features/game-config/components/DesignChangePanel.tsx:111, 130, 145, 193` ("Send to Ashish", "Only Ashish closes…")
- `frontend/src/features/game-config/components/LevelRewardsForm.tsx:249`
- `frontend/src/features/game-config/missionBoardChecks.ts:16`
- `frontend/src/pages/BattlePassEdit.tsx:905`
- `frontend/src/pages/BattlePasses.tsx:23`
- `frontend/src/pages/DailyRewardCalendar.tsx:64, 77`
- `frontend/src/pages/Economy.tsx:26`
- `frontend/src/pages/RankSeasonRules.tsx:172`
- `frontend/src/pages/SeasonCalendar.tsx:30`
- `frontend/src/pages/ScoringConstants.tsx:90`
- `frontend/src/pages/Reports.tsx:752` ("Decided by Ashish on 23 Nov…"). This one is a dated decision note: reword it to "Decided by Design on 23 Nov" or drop it.

*Smit → Art team*
- `frontend/src/features/game-config/components/AchDefsForm.tsx:106`
- `frontend/src/features/game-config/components/LevelRewardsForm.tsx:217, 249`
- `frontend/src/pages/BattlePassEdit.tsx:692, 904`
- `frontend/src/pages/BattlePasses.tsx:22`
- `frontend/src/pages/DailyRewardCalendar.tsx:65`

**Suggested fix**
1. Put the role labels in one shared place, for example a `ROLE_LABEL` map next to the role enum in the frontend (`LEAD → "Lead"`, `DESIGN → "Design"`, `ADMIN → "Admin"`…). Every screen then uses `ROLE_LABEL.LEAD` instead of typing a name.
2. Change the strings listed above to use it.
3. Where a screen shows who actually did something (approved by, alerted, submitted by), read the name from the record (`by_name`, `submitted_by_name`, audit entry), not from text in the code.
4. **Check emails and alerts too.** The Ranked activation alert ("one email per mode to Bilkesh") and "Propose a design change" ("emailed to Ashish") are sent by the user backend (DriftGame). Confirm they go to **every active account with that role** (LEAD / DESIGN), not to one fixed address. If an address is fixed, list it for the DriftGame side.
5. Check for the same issue in pages added later: search the frontend for staff first names before each release.

---

### ADM-IMP-003 · Admin can edit every game value, with a warning before big changes

- **Page / area:** Whole admin panel. First seen on Design Config › Scoring constants (`/scoring-constants`).
- **Type:** Suggestion (changes a product rule)
- **Severity:** High. Today an Admin can't change live game values without a GDD change and a code release.
- **Owner:** Smit → Kanak (Smit designs the warning and impact dialog; Kanak builds it, plus the user backend changes)
- **Status:** Open. Needs Design/Lead agreement first (see "Decision needed").

**What's wrong**
Many screens are locked. They say values "change only through a GDD design change: Design proposes, Ashish reviews, Admin publishes". Scoring constants is fully read-only. So the **Admin** role can't change a game value, even though the data is already seeded in the database and the game reads it from there.

**Expected (new rule)**
- **The GDD is a reference document only.** It holds the starting values. After the data is seeded, the **admin panel holds the real values**, and they can change at any time.
- **The Admin role can edit everything.** No screen is read-only for Admin. Other roles keep their own limits (Live Ops, Design, Marketing, Viewer…), as they do today.
- **Warning before every major change.** Before a big change goes live, the Admin sees a clear warning saying what will change and who it affects. The Admin must confirm before it applies.

**Screenshot:** ![ADM-IMP-003](images/ADM-IMP-003.png). Scoring constants: "Read-only here" and "Locked. Scoring changes only through a GDD design change…"

**Screens that are locked or read-only today**

*Locked because "it's a GDD value". These are the ones to open up for Admin:*
| Screen | What's locked | Where |
|---|---|---|
| Design Config › Scoring constants | Whole page: speed points, angle multiplier, drift-end rules, shared rules | `frontend/src/pages/ScoringConstants.tsx:58–90` |
| Design Config › Leaderboard | Whole page ("View-only: values come from the GDD") | `frontend/src/pages/LeaderboardSettings.tsx:26, 97–98` |
| Design Config › Rank rules | Rank ladder, RXP formulas, rank rewards, start positions | `frontend/src/pages/RankSeasonRules.tsx:57–115, 166`, `frontend/src/features/game-config/components/RankKeyForm.tsx:54, 92–154` |
| Design Config › Achievements | "Rules · read-only" | `frontend/src/features/game-config/components/AchDefsForm.tsx:33, 110` |
| Design Config › Level rewards | Category, rarity, LXP curve, level-up RC | `frontend/src/pages/LevelRewards.tsx:13`, `frontend/src/features/game-config/components/LevelRewardsForm.tsx:79, 226` |
| Design Config › Daily Reward calendar | Day 5 car rental rules, car of the week | `frontend/src/pages/DailyRewardCalendar.tsx:20`, `frontend/src/features/game-config/components/DailyRewardWeeksForm.tsx:67, 86` |
| Live Ops › Lobby Config | "Not editable here: scoring, EXP, base RC, LXP and RXP rates, and the player count" | `frontend/src/features/game-config/components/LobbyForm.tsx:59` |
| Live Ops › Lobby popups | Max 1 per session, New Captains rules | `frontend/src/features/game-config/components/PopupsForm.tsx:39` |
| Live Ops › Mission boards | Tasks, targets, texts, RC | `frontend/src/features/game-config/components/MissionBoardsForm.tsx:41` |
| Catalog › Item catalog / Item edit | Starter items (CHR-001, CAR-001, NFR-S01, TTL-S01, STK-S01…S12) | `frontend/src/pages/ItemCatalog.tsx:395`, `frontend/src/pages/ItemEdit.tsx:366` |
| Live Ops › Events calendar | Weekly plate event ("read-only, set in Plates") | `frontend/src/pages/LiveEvents.tsx:117–122` |
| Notifications › Segments | Segment logic | `frontend/src/pages/notif/NotifSegments.tsx:61, 146` |
| Any config key the game marks server-owned | "This setting is shown read-only. The game server changes it…" | `frontend/src/features/game-config/components/ConfigKeyEditor.tsx:335` |

*Read-only because the value is worked out from other values. These can stay read-only, because editing the inputs changes them:*
- Experiment split (sum of the variant weights): `frontend/src/pages/experiments/ExpBuilder.tsx:687`
- Battle Pass close time (00:00 the next day) and cumulative BPXP: `frontend/src/pages/BattlePassEdit.tsx:529, 693`
- Anti-cheat confidence (set by the system, not the reviewer): `frontend/src/pages/AntiCheatQueue.tsx:75`
- A season that has already started: `frontend/src/features/game-config/components/SeasonCalendarForm.tsx:59`. Changing a running season is risky, so if it's opened, it needs the strongest warning.

**The warning before a major change**
Use it for anything that changes scoring, rewards, prices, ranks or economy, or that touches a running season, pass or event. It should show:
1. **What changes:** old value → new value, field by field.
2. **Who it affects:** for example "all ranked matches from now on", "players in Season 3", "1,240 players who own this item". Use live counts where the game can give them.
3. **When it applies:** right away, at the next match, or at the next season.
4. **Risk notes:** for example "scores before and after this change can't be compared fairly", or "leaderboard positions may shift".
5. **Confirm step:** the Admin types a reason (kept in the audit log) and confirms. For the riskiest changes (scoring, ranked, economy) also ask for the password again, as the existing approve step already does.
6. **Undo:** a clear way back to the previous version. Config keys already keep versions, so "Restore previous version" can reuse that.

Smaller changes (text, art, a single date) keep the current simple save.

**What already exists to build on**
- Draft → approve → activate with a reason and password: `frontend/src/features/game-config/components/ConfigKeyEditor.tsx:222–261`
- An impact preview and confirm before a live switch (turning a mode off): `frontend/src/features/game-config/components/ModeOffDialog.tsx`, `frontend/src/features/game-config/components/LobbyForm.tsx:298`

**User backend (DriftGame) side**
Many of these values are also **refused by the game server** when the admin sends them (for example "locked here and refused by the game"). Opening the screens isn't enough: DriftGame's validation must accept these fields from the **ADMIN** role, recompute anything derived from them, and clear its caches. List these changes for the DriftGame side.

**Decision needed (before building)**
This replaces the current rule ("scoring, EXP, base RC, LXP and RXP rates change only in the GDD"), which the GDD and the code both follow today. Design/Lead should confirm:
- that Admin may change these values directly;
- which changes count as "major" and need the full warning;
- whether a scoring or ranked change in the middle of a season is allowed, or only between seasons.

After that, update the GDD so it reads "starting values; live values are in the admin panel".

---

### ADM-IMP-004 · Show and upload item images in the Item catalog (same image as the game)

- **Page / area:** Live Ops › Item catalog (`/item-catalog`) and Item edit
- **Type:** Suggestion
- **Severity:** Medium. Admins can't see what an item looks like before pricing, scheduling or approving it.
- **Owner:** Smit → Kanak (+ Unity). Smit sets the image spec and default image; Kanak builds the admin side and the Unity loading.
- **Status:** Open

**What's wrong**
The Item catalog shows only text (ID, name, category, rarity, price, lifecycle). An admin can't see what "DEC-006 Geometric Islamic" or "DEC-008 Royal Crest" looks like, so they can't check that the right art is attached before an item goes live. Today Item edit has only an **"Art" text field** (an art key such as `dec_006`). It points to art that ships **inside the Unity build**, so there's no image in the admin panel and no way to change art without an app update.

**Expected**
1. **See the image:** each row in the Item catalog has a small thumbnail, and Item edit shows a larger preview. Clicking the thumbnail opens it full size.
2. **Default image:** if an item has no image yet, show one shared placeholder ("No image yet"), so the row never looks broken. Add an **"Image missing" filter** so admins can find these items.
3. **Upload and replace:** the Admin can upload an image for a new item, or replace the image of an existing item, from Item edit, without asking a developer.
4. **Same image in the game:** the image uploaded in the admin is the one the Unity app shows for that item. Admin and game always match, and an image change reaches players without an app update.
5. **Logged:** each upload or replace is written to the Audit log (who, when, old → new image), like other item changes.

**Screenshot:** ![ADM-IMP-004](images/ADM-IMP-004.png). The Item catalog list has no image column today.

**Where it is today**
- Item catalog list: `frontend/src/pages/ItemCatalog.tsx`
- Item edit "Art" field (text key only): `frontend/src/pages/ItemEdit.tsx:430–431` ("Art key of the render + icon the client ships"), and the "Art attached" check at `:483`
- Art key rule: `backend/src/modules/item-catalog/dto/item-catalog.dto.ts:31–32` (DriftGame `ART_KEY_PATTERN`)
- An image upload already exists for push notifications, through DriftGame's media API: `backend/src/modules/notif/notif.controller.ts:111–119` (`media/images`, checks type, size and signature). Item images can reuse that pattern.

**Suggested fix**
- **Smit (design):**
  - Image spec: size, aspect ratio, format (PNG/WebP), max file size and transparent background, per category: cars, car accessories, stickers, identity, utility.
  - The default "No image yet" placeholder.
  - Where the thumbnail and the preview sit in the list and in Item edit.
- **DriftGame (user backend):**
  - Store an image URL (or media ID) on each catalog item next to the art key.
  - Accept uploads from Admin, as the push media API does.
  - Return the URL in the catalog data the game reads, and clear the catalog caches after a change.
- **Admin (Kanak):**
  - Thumbnail column with a placeholder fallback, the "Image missing" filter, and a preview plus upload/replace on Item edit.
  - Show the spec as help text and reject wrong sizes before upload.
- **Unity (Kanak):**
  - Load the item icon from the image URL, with caching.
  - Fall back to the art in the build when there's no URL, then to the default image.
  - Keeps admin and game in sync without an app update.
- **Existing items:** run a one-time export of the current icons from the Unity build and upload them, so all 555 items have an image from day one. Any item still missing one shows the placeholder until someone uploads it.

<!--
Entry template:

### ADM-IMP-0XX · <short title>

- **Page / area:** <page name> (`/route`)
- **Type:** UI | Func | Suggestion
- **Severity:** High | Medium | Low
- **Owner:** Smit | Kanak | Smit → Kanak
- **Status:** Open

**Steps to reproduce**
1. …

**Expected:** …
**Actual:** …

**Screenshot:** ![ADM-IMP-0XX](images/ADM-IMP-0XX.png)

**Likely area:** `frontend/src/...:line`
**Suggested fix:** …
-->
