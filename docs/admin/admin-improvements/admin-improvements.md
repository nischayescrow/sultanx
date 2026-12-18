# Admin Panel — Improvements & Bugs

**For:** Smit (design) · Kanak (admin FE/BE)
**Tested by:** Nischay
**Started:** 2026-12-14
**Build tested:** `main` @ `c7de8bc`
**Environment:** local (admin FE `:3001`, admin BE `:5001`, local Mongo/Redis)

This doc lists the design suggestions and bugs found while manually testing the Sultan X admin panel. Nothing here has been fixed yet. Screenshots are in [`images/`](images/), named after the item ID (for example `ADM-IMP-001.png`).

**Total: 6 items**
- 1 functional bug, open on the Unity side (ADM-IMP-001)
- 2 functional bugs, settings with no effect in the game (ADM-IMP-005, ADM-IMP-006)
- 2 suggestions across the whole panel (ADM-IMP-002, ADM-IMP-003)
- 1 suggestion for the Item catalog (ADM-IMP-004)

## Summary

| ID | Page / area | Type | Severity | Owner | Status | Title |
|---|---|---|---|---|---|---|
| [ADM-IMP-001](#adm-imp-001--training-mode-still-playable-in-unity-after-admin-turns-it-off) | Live Ops › Lobby Config › Training | Func (Unity) | High | Kanak (Unity) | Open | Training mode still playable in Unity after admin turns it off |
| [ADM-IMP-002](#adm-imp-002--show-roles-not-peoples-names-across-the-admin-panel) | Whole panel (first seen on Live Ops › Ranked activation) | Suggestion | Medium | Kanak | Built, not deployed | Show roles, not people's names, across the admin panel (seen again 2026-12-18, `002b`) |
| [ADM-IMP-003](#adm-imp-003--admin-can-edit-every-game-value-with-a-warning-before-big-changes) | Whole panel (first seen on Design Config › Scoring constants) | Suggestion | High | Smit → Kanak | Open | Admin can edit every game value, with a warning before big changes |
| [ADM-IMP-004](#adm-imp-004--show-and-upload-item-images-in-the-item-catalog-same-image-as-the-game) | Live Ops › Item catalog / Item edit | Suggestion | Medium | Smit → Kanak (+ Unity) | Open | Show and upload item images in the Item catalog (same image as the game) |
| [ADM-IMP-005](#adm-imp-005--max-concurrent-shards-in-drift-club-rooms-has-no-effect) | Live Ops › Lobby Config › Drift Club › Rooms | Func (DriftGame) | Medium | Kanak | Open | "Max concurrent shards" in Drift Club rooms has no effect |
| [ADM-IMP-006](#adm-imp-006--car-grab-never-runs-empty-car-stack-and-consolation-reward-has-no-effect) | Live Ops › Lobby Config › Car Grab | Func (config + DriftGame) | Medium | Live Ops · Kanak | Open | Car Grab never runs (empty car stack), and "Consolation reward" has no effect |

## Suggested order of work

1. **ADM-IMP-001:** Unity ignores the Training "Mode on" switch, so admins can't close the mode. Fix this first.
2. **ADM-IMP-002:** replace hard-coded names with role names across the panel. It's one pass over the files listed in the item. Do it before the next staff change makes the text wrong.
3. **ADM-IMP-003:** the biggest change. Agree on it with Design/Lead first, then Smit designs the warning dialog, then Kanak opens the screens one by one, starting with Scoring constants. It also needs changes in the user backend (DriftGame).
4. **ADM-IMP-004:** item images. Smit sets the image size and the default image first. Showing a thumbnail is quick. Uploading images that Unity then shows without an app update is the larger part, and it needs the Unity side.
5. **ADM-IMP-005:** Max concurrent shards. Get a yes/no from Design/Lead on the room cap. If no, hiding or disabling the field is a few minutes' work. If yes, it's a DriftGame change in room creation.
6. **ADM-IMP-006:** Car Grab. Live Ops can fill the car stack right away, with no code change. Then add the empty-stack warning in admin, and get a decision on Consolation reward.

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

**Screenshot (re-test 2026-12-18):** ![ADM-IMP-002b](images/ADM-IMP-002b.png). Ranked activation is still unchanged. "Bilkesh (Lead)" appears in four places: the intro ("Bilkesh (Lead) approves…", red box), "Approves Bilkesh (Lead)" on both the Royal Chase and DHC Mini cards, and the "Alert" row in "How the bar is measured" ("one email per mode to Bilkesh (Lead)"). Each should read **Lead**: "Lead approves…", "Approves: Lead", "one email per mode to every Lead account". The rule applies to the **whole admin panel**: no screen names a person, only the user role.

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

---

### ADM-IMP-005 · "Max concurrent shards" in Drift Club rooms has no effect

- **Page / area:** Live Ops › Lobby Config (`/lobby-config`) › Drift Club tab › Rooms
- **Type:** Func (user backend: DriftGame)
- **Severity:** Medium. The admin can save a limit, but the game ignores it, so the admin believes public rooms are capped when they aren't.
- **Owner:** Kanak (DriftGame + admin)
- **Status:** Open

**Background:** a **shard** is one copy of a public (Auto) Drift Club room. When one room is full (Max players per room, default 8), the server opens another. "Max concurrent shards" is meant to cap how many public rooms can run at the same time, for example to protect server load.

**Steps to reproduce**
1. Open Live Ops › Lobby Config › **Drift Club** tab.
2. Set **Max concurrent shards** to a small number (for example `1`) and make the new lobby version live.
3. Have more players start a public Drift Club match than one room can hold (more than Max players per room).

**Expected:** no more than the set number of public rooms run at once. Players who arrive when the cap is reached see a clear outcome: a queue/wait, a "Drift Club is full, try again shortly" message, or whatever Design decides.
**Actual:** the value is saved, but nothing in DriftGame reads it. A new room opens anyway, so there is no limit.

**Screenshot:** ![ADM-IMP-005](images/ADM-IMP-005.png). Red box: the Drift Club room settings. "Max concurrent shards" is the last field ("Not set", hint "No default in the GDD (empty = no limit)").

**Findings (code check)**
- Admin: the field saves `club.max_shards` (`frontend/src/features/game-config/components/LobbyForm.tsx:514–516`, type at `frontend/src/features/game-config/game-config.type.ts:85`).
- DriftGame: `max_shards` is only declared and validated in `backend/src/modules/config/keys/lobby.schema.ts:148–149` (default `null` at `:238`). Nothing else reads it:
  - Room creation (`match/match.service.ts` `createMatch`, around `:476–490`) uses `room_size` and `room_min` but never counts the open public rooms.
  - The client config sent to Unity (`config/client-config-view.service.ts:112–118`) sends `room_size`, `challenge_s`, `roam_s` and `room_min`, but not `max_shards`.
- The other four room settings (Max players per room, Challenge length, Free roam between, Room length) are used by the server and sent to Unity. Only this one is dead.
- The GDD has no default or rule for it (hint: "No default in the GDD").

**Suggested fix**
1. **Decide first (Design/Lead):** is a public room cap needed at launch? If yes, what should a player see when the cap is reached (wait in a queue, a "full" message, or join the least-full room over capacity)? Does the cap apply only to public (Auto) rooms, or to Custom rooms too?
2. **If the cap is wanted (DriftGame):** before `createMatch` opens a new public Drift Club room, count the open public club rooms (not closed, not past `ends_at`). If the count has reached `max_shards`, don't open another one; return the agreed outcome with an en/ar message. Do the count and create under a lock so two players can't both pass the check at once.
3. **If the cap isn't wanted yet (Admin):** hide the field, or disable it with the hint "Not used by the game yet", so nobody thinks it's working.
4. Either way, fix the hint text: today it says only "No default in the GDD", which reads as if the setting works.

---

### ADM-IMP-006 · Car Grab never runs (empty car stack), and "Consolation reward" has no effect

- **Page / area:** Live Ops › Lobby Config › Car Grab (`club_car_grab` config key, Live v1)
- **Type:** Func (config data + DriftGame)
- **Severity:** Medium. Drift Club rooms never get a Car Grab, and one toggle on the page does nothing.
- **Owner:** Live Ops (fill the stack) · Kanak (DriftGame + admin)
- **Status:** Open

**Background:** Car Grab replaces every Nth Drift Club Micro Challenge slot in public rooms. A promoted car from the **Car stack** spawns, the room is told **Announce lead** seconds ahead, and players race to take it. The page also has two toggles: **Winner delay** (the last winner starts 10 s late) and **Consolation reward** (a small reward for players who join but don't win).

**Two problems**

**1. The car stack is empty, so no Car Grab ever happens**
- The live version (v1) shows "No cars yet". DriftGame turns a slot into a Grab only when `car_stack.length > 0` (`match-settle/club/club.service.ts:373–378`). With an empty stack every Grab slot quietly runs a normal challenge, so players never see Car Grab.
- The admin form already has the check "The car stack has at least one car" (`frontend/src/features/game-config/components/CarGrabForm.tsx:35`), but v1 is live anyway, and nothing on the page says "Car Grab is effectively off".
- **Side effect:** the store's weekly pedestal ("mirage") falls back to the first car in this stack when no car is picked for the week (`store/front/store-context.service.ts:513–517`, `store-retro-admin.service.ts:90`). An empty stack means no fallback car there either.
- **Also note:** "Grab every Nth slot" is set to **Every 5th**, not the default of 4. Confirm with Live Ops that this was intended.

**2. "Consolation reward" is saved but never used**
- The admin toggle saves `consolation_reward_enabled` (`CarGrabForm.tsx:198`). In DriftGame the field is only declared, in `config/keys/club.schema.ts:20` (default `false` at `:46`). No code reads it: no reward is granted, and it isn't sent to Unity in the room data (`club.service.ts:290–295` sends `slot_frequency`, `announce_lead_s`, `min_room_players`, `winner_delay_enabled`, but not this). Turning it on does nothing.
- Related: **Winner delay** is only passed to Unity. The server doesn't enforce the 10 s delay, so it works only if Unity reads `winner_delay_enabled` and applies it. Unity should confirm that.

**Screenshot:** ![ADM-IMP-006](images/ADM-IMP-006.png). Red box: the Car Grab form. "No cars yet" in the car stack, "Every 5th", and the Winner delay / Consolation reward toggles.

**Expected**
- The live Car Grab config has at least one promoted car (`CAR-###`) in the stack, or the page clearly shows **"Car Grab is off: no cars in the stack"**. If an empty stack is a deliberate way to switch it off, say so on the page.
- Every toggle on the page changes something in the game, or it's hidden or disabled with a note such as "Not used by the game yet".

**Suggested fix**
1. **Live Ops / Design:** choose the promoted cars and their order, add them to the stack, and make a new version live. Confirm whether every 5th slot is intended.
2. **Admin (Kanak):**
   - Show a warning banner on Car Grab when the stack is empty ("Car Grab won't run in any room").
   - Consider blocking approve or activate while "The car stack has at least one car" fails, or at least showing a warning in the approve dialog.
3. **Consolation reward:** Design/Lead decides whether it's needed. If yes, the GDD must say what the reward is (RC amount, how many players, and the rule, for example "joined the Grab but didn't win"); then DriftGame grants it when the Grab settles, and it's sent to Unity for the result screen. If no, hide or disable the toggle with "Not used by the game yet".
4. **Unity:** confirm the client applies `winner_delay_enabled` (the previous winner starts the next Grab 10 s late), since the server doesn't enforce it.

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
