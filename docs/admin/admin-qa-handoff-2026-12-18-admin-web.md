# Admin web QA handoff — 2026-12-18 (Module 30 · Admin web, for Kanak)

This is the local re-run of the 63 "Admin web" cases from Kanak's 18 Dec status report. On the Testing server they stood at 11 Pass, 1 Fail and 51 Blocked. Here they ran on **local** MongoDB and Redis, where config changes, role logins and seeding are allowed. Each case below lists the tracker status next to the local result. Kanak's section 3 bugs were reproduced and logged; no admin or DriftGame code was changed, and the QA Tracker artifact was not touched.

## Setup

- **Builds:**
  - Admin `main` 0845279. Its code is f7c6733 (BF77); 0845279 only adds docs.
  - DriftGame `main` ca6b2415 (= origin/main), newer than Kanak's a850bb4c (it includes BF73).
- **Data:** local MongoDB 127.0.0.1:27017 and local Redis (WSL) 127.0.0.1:6379. Both `.env` files were checked for localhost first, and every test script refused any other host.
- **Servers:**
  - admin API :5001
  - admin Vite :3001
  - DriftGame :5000, from a scratch copy of ca6b2415, push sends off (`FCM_SEND_ENABLED=false`)
  - A test clock was used only for TC-757. All servers were stopped afterwards.
- **Logins:**
  - Temp staff `qa1218.<role>` for all 8 roles, plus spares.
  - Separate `qa1218.uiadmin` and `qa1218.uilead` logins for the browser, because one staff login has one session and an API login signs the browser out.
- **Seeding:** real DriftGame matches played by a scripted Captain (signed 20 Hz telemetry, about 2 min a match), so settlement, flags, boards and crews ran through the normal code paths:
  - Paid, flagged and held Drift Duels for TC-744, 745 and 881.
  - 7 Saqr Captains with 5 ranked matches each, in two crews: "QA1218 Mixed" (3 normal Captains + 1 test account) and "QA1218 Testers" (3 test accounts). Used for TC-756…758, 854 and 855.
- **Cleanup:**
  - Mongo restored from the pre-run dump with `--drop`: 160,232 docs, 0 failed. Afterwards there were no `qa1218` staff and no QA1218 crews, and configs were back to their pre-run versions.
  - Redis: the 8,346 keys added during the run were deleted, plus 30 config and season cache keys so they rebuild from Mongo.
  - Ports 5000, 5001 and 3001 are free.

## Summary

| Local result | Cases |
|---|---|
| Pass | 43 |
| Partial (part checked, rest needs the phone, real sends or a GDD answer) | 8: TC-730, 744, 752, 757, 763, 884, 885, 886 |
| Fail | 4: TC-741, 745, 773, 881 |
| Blocked (board match waits for the UX2 decision; bugs checked) | 7: TC-942…948 |
| Not run | 1: TC-887 |

- **Kanak's one Fail (TC-744 / SX-36) is fixed on DriftGame main:** voiding a *paid* match now sends NT-040 "Match not counted" (BF73). A *held, unpaid* match still gets no notice (QA-027).
- **Of the 49 cases marked Blocked in the tracker, 31 now pass.** The tracker shows 12 Pass, 2 Fail (TC-744, TC-773) and 49 Blocked, slightly different from the 11 / 1 / 51 in Kanak's report; the "Tracker" column below uses the tracker.

## Answers to Kanak's questions

- **"Captain's history doesn't list reports today. Should it?"** Yes, per the case and Customer Support #22. On main the history still has no player reports, no suspension row from the report case, and no Captain-to-Captain block/unblock. Logged as QA-026.
- **Where is the L5 default?**
  - ADM-19 › Layers (`anti_cheat_layers` config): L5 Player reports = **review**, and no layer has an auto-ban.
  - A "cheating" player report goes to ADM-18 Reports and does not open an anti-cheat flag.
- **EX-002 missing on the experiment calendar (SX-58):** by design. BF77 (Maulik §142) dropped EX-002, and EX-001 runs 1–16 Jan, so the board is out of date.
- **SX-59 (ADMIN can't confirm the retro) and SX-63 (ledger "Nothing yet.")** do not reproduce on main; see the bug table.
- **Test accounts on boards and in crews (group D):** all pass locally with real ranked matches. See TC-756, 854 and 855.

## Bugs: Kanak's section 3

| Item | Local result on main | Likely place |
|---|---|---|
| SX-36 Void sends no Inbox notice | **Fixed** for a paid match (NT-040 written at the void, BF73). Not for a held/unpaid match: see QA-027 | DriftGame `anti-cheat-admin.service.ts` `takeBack` (returns null when the match was never paid) |
| SX-55 Official Cups missing | **Confirmed**: no menu entry, `/official-cups` shows the raw router 404. Code says "Official Cups (ADM-16) is post-launch": **GDD question, code vs GDD, confirm with Ashish** | `frontend/src/lib/navigation/nav.config.ts:109` |
| SX-56 Raw placeholders | **Confirmed**: ADM-22a `[N]`, `[CAPS]`, `[STATE]`; Review `[CAMPAIGN]`; Segments `[N]`; Test send `[RAW PAYLOAD]` | Campaign, Review, Segments and Test-send pages under `frontend/src/pages/` (notifications) |
| SX-57 Tables cut at 1920 | **Confirmed** for ADM-46 Achievements: the table is 1215 px in a panel that ends at 1503, so ROYAL FRAME is cut at first view. It scrolls inside the panel, but the scrollbar is at the bottom of the long table. ADM-49 MILESTONE overflows by about 5 px only | Achievements and Level rewards pages |
| SX-58 Experiment calendar dates | No EX-002 row: **by design** (BF77). Bars are fixed GDD text, not each test's stored dates ("No test has planned dates yet"): **confirmed**. EX-005 label cut "23–31 Jan · dai…": **confirmed** | experiments calendar page |
| SX-59 ADMIN can't confirm the surfacing retro | **Not reproduced** on main: ADMIN is a store editor (ADMIN, LIVE_OPS) and sees no role message. CONFIRM RETRO is only disabled while a store draft waits for LEAD approval | `frontend/src/pages/SurfacingRetro.tsx:251`, `features/deals/useDealsData.ts:92` |
| SX-60 Drops page | **Not reproducible** locally: there is no live drop (NEXT DROP = DROP-01) | — |
| SX-61 Level rewards / title IDs | Level rewards' own check fails "✕ Same category never within 6 levels": **confirmed**. Achievement title IDs vs the item catalog: not checked | Level rewards page and its seed |
| SX-62 Live monitor bars | **Not reproducible**: there are no sends locally ("No sends in the last hour") | — |
| SX-63 Ledger "Nothing yet." | **Not reproduced** on main: ADM-17b ledger shows 5 rows, Fortune 126, Account Sign-in Guest, Rename Cards 1 | — |
| SX-64 Staff role / deactivate | Role change: the row shows the new role at once with a "Role updated" toast (**not reproduced**). Deactivate: no confirm step (**confirmed**) | `frontend/src/pages/Staff.tsx` (Deactivate button calls `setStaffActive` directly) |
| SX-65 Text below 25 px | **Confirmed**: smallest 13.3 px (Lobby Config "When off"); Overview and Modes 15.5 px. Layout fits at 1920 | global admin type scale |
| ADM-26 kill switch | **Confirmed**: "Sends today" numbers sit right-aligned beside the toggle, so they read as under SENDING | kill-switch page |
| ADM-32 Layers "Used" 0 % | **By design**: counts only running and paused tests. Check EX-039's state | `frontend/src/pages/experiments/ExpLayers.tsx` |
| ADM-15b CAR-003 "Art attached OK" | **Confirmed**: art is null but the check says OK, for any saved item (QA-029) | `frontend/src/pages/ItemEdit.tsx:483`; server `checks.artAttached` |
| ADM-17a Created / Last seen | Filled on main. App shows "—" for the scripted Captain, which sends no app version | — |
| ADM-17b gift picker kit parts | The API picker has no `CAR-###-K#` kit parts on main, so Kanak's pending_catalog item doesn't reproduce | — |
| ADM-39 audit rows | Staff role, reset and deactivate rows are filed under module **"Audit"** with target `staff:<ObjectId>:role`, not the staff name (QA-025, still open). WHEN is in the browser's time (IST 01:46 PM) while the header clock says Riyadh 11:16: **confirmed** | audit page time format; staff audit writer |
| TC-730 top bar | Still only the server clock and avatar. Name and role appear only in the avatar menu, not the board's `[USER] ROLE` chip (QA-021, UX2) | dashboard top bar |
| Unknown route (`/signup`) | **Confirmed**: raw React Router "Unexpected Application Error! 404" page | `frontend/src/router/AppRouter.tsx` (no catch-all route) |

## New findings (QA-026 onward)

| ID | Case | Severity | Finding | Likely place |
|---|---|---|---|---|
| QA-026 | TC-881 | S3 | Captain's history (ADM-17b) is missing (1) player reports against the Captain, (2) the suspension from the ADM-18 report case (only the appeal decision shows), (3) Captain-to-Captain block/unblock. Present: unblocked, blocked, appeal_decided, inbox_notice, anti_cheat_voided, name_removed | where moderation rows are written to the Captain's history (ADM-18 suspend, player report create, client `/friends/blocks`) |
| QA-027 | TC-744 | GDD question | Voiding a **held** (unpaid) match sends no NT-040; only a paid match gets "Match not counted". The case says "held or flagged". **Code vs GDD: confirm with Ashish** whether a held match needs the notice | DriftGame `anti-cheat-admin.service.ts` `takeBack`; `notif.catalog.ts` NT-040 trigger "staff void of an already-paid match" |
| QA-028 | TC-744 | S4 | The NT-040 notice has no row in the Captain's history, and its ADM-17b Inbox row shows TEXT "—" | Captain history / Inbox list on the player record |
| QA-029 | ADM-15b | S3 | "Art attached" shows OK for every saved item even when `art` is null (CAR-003); the server `checks.artAttached` is also true | `frontend/src/pages/ItemEdit.tsx:483` and the catalog `checks` builder |
| QA-030 | TC-757 | **S1 (DriftGame, data)** | After the season change, `GET /missions/board` returns **500 for every Captain**. The local DB still has two old unique indexes on `mission-progress` (`userId_1_missionId_1_windowKey_1`, `userId_1_missionId_1`), while the schema now keeps one document per user per season (`userId+seasonId`). The 31,482 existing docs have `missionId: null`, so the first season-2 doc per Captain is a duplicate key, also inside match settlement (`MissionEvaluatorService.applyForSettledMatch failed`). No DriftGame migration drops these indexes. **Check the Testing and production DBs for the same indexes before the 31 Jan season reset**; if they are there, a migration must drop them | DriftGame `mission-progress` schema (`index({userId:1, seasonId:1})`) + a new migration; add to `backend/docs/driftgame-handoff.md` |
| QA-031 | TC-757 | S4 | The crew season-end recompute counts matches from the season's calendar start (launch), but the live crew board counts pre-launch ranked matches too (start = epoch while pre-launch). Crew A showed 266 live and 0 / not listed at season end. Only matters if ranked matches are played before launch | DriftGame `crew-season-score.service.ts` `recompute`; `rank-season.service.ts` `view` (preLaunch start) |
| QA-032 | TC-757 | Config / GDD open item | `season_trails` (ADM-41) has no season IDs, so at the season-1 end nobody gets the Drift Trail (`SEASON_TRAIL_IDS_MISSING`). The catalog has no rank-season TRL items either. Rank Rewards open item 1 (Smit · Live Ops) | ADM-41 config + item catalog |

Still open from 15 Dec: QA-019 (TC-741, no reason/GDD ref needed), QA-021 (top bar), QA-022 / SX-65 (text size), QA-024 (TC-745, reclaim has no RG/items), QA-025 (audit module and target). Fixed since 15 Dec: QA-018 (audit log only ADMIN + LEAD, TC-740) and QA-020 (scoring draft refused, TC-742).

## All 63 cases

"Tracker" is Kanak's latest status on the Testing server. "Local" is this run.

| Case | Pri | Title | Tracker | Local | Evidence / note |
|---|---|---|---|---|---|
| TC-730 | P1 | Username + password, no 2FA | Blocked | Partial | Login → 200 with a token; no 2FA in API or browser; shell opens on Overview. Top bar has no name/role chip (QA-021). Board sign-off waits for UX2 |
| TC-731 | P1 | Every saved change writes one audit row | Blocked | Pass | Lobby bot-fill 30→35: draft 201, activate 200, live 35; audit rows for draft/activate with actor, reason, before/after; restored |
| TC-732 | P1 | Single-admin change, no second approver | Blocked | Pass | Lobby room_min: draft 201, activate 200 "lobby v47 is live", no approval step; restored |
| TC-733 | P0 | Prosperity waits for LEAD | Blocked | Pass | Activate before approval → 409 "LEAD approval required (Prosperity Index change)"; LEAD approve → 200; activate → 200; restored |
| TC-734 | P0 | DESIGN reads Prosperity only | Pass | Pass | Read 200; draft 403 "DESIGN cannot edit config \"prosperity\"" |
| TC-735 | P0 | LEAD approves, can't edit | Blocked | Pass | LEAD lobby draft 403; audit read 200; approve works (TC-733) |
| TC-736 | P0 | MARKETING/VIEWER/SUPPORT 403 on writes | Pass | Pass | Drafts of lobby/economy/season_calendar/prosperity → 403 for MARKETING, VIEWER, SUPPORT, QA |
| TC-737 | P1 | Only ADMIN opens Staff; role changes logged | Blocked | Pass | LIVE_OPS /admin/staff 403, ADMIN 200; VIEWER→MARKETING 200; audit row present but module "Audit" + ObjectId target (QA-025). UI row refreshes at once (SX-64 part 1 not reproduced) |
| TC-738 | P1 | Reset gives a one-time password | Blocked | Pass | Reset 200; sign-in with it → "Set a new password to continue", no session until changed; audit row (QA-025 note) |
| TC-739 | P1 | Staff (roles 4–7) not in Player lookup | Pass | Pass | Search (page 0) for temp staff → 0 hits; Captain by name/ID → 1 hit |
| TC-740 | P1 | Audit log only ADMIN and LEAD | Blocked | Pass | ADMIN 200, LEAD 200; LIVE_OPS, DESIGN, MARKETING, VIEWER, SUPPORT, QA 403. QA-018 fixed |
| TC-741 | P1 | Economy/Rank saves need a GDD reference | Blocked | **Fail** | Economy draft with empty or no reason → 201, activate 200; rank draft empty reason → 201 (QA-019) |
| TC-742 | P0 | Scoring read-only | Pass | Pass | Scoring draft → 409 for ADMIN and DESIGN; tables match canonical (QA-020 fixed) |
| TC-743 | P0 | SUPPORT grants only Rename Cards | Pass | Pass | RC/RG/item gift 403; Rename Card 200, cards 1→2 |
| TC-744 | P0 | Void pays nothing; generic notice | Fail | Partial | Paid flagged match: void → RC 26, LXP 83, RXP 46 taken; NT-040 "Match not counted" in Inbox (**SX-36 fixed**, BF73). Held match: no notice (QA-027). No history row for the notice; Inbox TEXT "—" (QA-028). Phone Inbox not seen |
| TC-745 | P0 | Reclaim takes back RC, RG and items | Blocked | **Fail** | Reclaim 200: RC 26, LXP 83, RXP 46 with ledger rows "RC DEBIT 26 reclaim" / "LXP DEBIT 83 reclaim" and 3 audit rows; no RG or item part at all (QA-024, code vs GDD Anti-Cheat #14: confirm with Ashish) |
| TC-746 | P1 | Catalog lifecycle; no delete | Blocked | Pass | List 200 with live/scheduled/archived; archived filter; DELETE → 404 (no route) |
| TC-747 | P1 | New Live item reaches the Store | Blocked | Pass | RIM-014 Live → in client `/catalog` and `/catalog/item/RIM-014` (price 1500). Not on a phone |
| TC-748 | P0 | Live price change waits for sign-off | Blocked | Pass | 1500→1200 pending; client keeps 1500; LEAD wrong password 403; approve 200 → 1200 everywhere. STO-11b popup is client-only |
| TC-749 | P0 | Price outside rarity band refused | Blocked | Pass | 1600 and 250 → 400 "outside the common band 300–1500 RC"; 1500 → 200 |
| TC-750 | P0 | Owned items never repriced/taken | Blocked | Pass | Owned RIM-014 repriced and archived: inventory and RC unchanged, no ledger rows |
| TC-751 | P1 | Item IDs not editable or reused | Blocked | Pass | Server picks the next id (RIM-014, RIM-015); editing code → 400; archived id NFR-001 → 400 |
| TC-752 | P2 | Defaults set starter photo/frame | Blocked | Partial | Defaults photo profile_100, frame frame_01 (PHO-S01, PFR-S01, art null). Step 2 is in the Unity client |
| TC-753 | P0 | Only ADMIN sets Test account | Pass | Pass | LIVE_OPS/QA/SUPPORT 403; ADMIN 200; audit row |
| TC-754 | P0 | Gift lands once, logged | Pass | Pass | 500 RC + 100 RG with a parallel double-tap counted once; CAR-002 gift 200; 8 audit rows with reason |
| TC-755 | P0 | QA gifts test accounts only | Pass | Pass | QA config drafts 403; gift 100 RC + 500 LXP 200 (level 1→3) |
| TC-756 | P1 | Test accounts hidden from boards | Blocked | Pass | As normal Captain N1: Seasonal = R1–R3 only; Friends hides friend T1; Duel board R1–R3, no T1–T4; crew board lists crews only. Through the board API the phone calls |
| TC-757 | P0 | No season-end rewards for test accounts; BP works | Blocked | Partial | Test clock past 31 Jan 21:00 UTC: rank reset 1→2; trail run "eligible=163": R1, R2, R3 got TRL-901 (Saqr, pending_catalog), T1–T4 none (**trail part passes**; trail IDs had to be set first, QA-032). Crew rewards not checkable: pre-launch seeding scored 0 at season end (QA-031). BP: state 200 and match settles on T1, but no tier reachable (BPXP only from missions; season 2 has no missions locally; dev grant off). Found QA-030 |
| TC-758 | P1 | Test accounts' cases auto-closed | Blocked | Pass | T1 match with bad telemetry → L2 flag closed at once, auto_closed_reason test_account, no void/reclaim/suspension; visible in ADM-19a |
| TC-759 | P1 | Event across a season boundary refused | Blocked | Pass | 29 Jan→5 Feb → 409 "crosses the season boundary at 2027-01-31T21:00:00.000Z"; inside → 201 |
| TC-760 | P0 | New deal hidden until LEAD approves | Blocked | Pass | Activate before approval 409; LEAD wrong password 403; approve 200; deal in live store config |
| TC-761 | P0 | High-risk test: DESIGN review then LEAD | Blocked | Pass | Approved with LEAD only → 400 "High needs the Design review first"; after DESIGN + LEAD → approved; MARKETING/VIEWER 403 |
| TC-762 | P1 | Auto-stop armed; High can't disarm | Blocked | Pass | Armed L/M/H at create; disarm Low/Medium 200, High 409 |
| TC-763 | P1 | Ship ramp follows the risk tier | Blocked | Partial | First step per tier: High 1 %, Medium 10 %, Low 100 %; next step refused "soaks … 24 h per step". Later steps need a 24 h clock run |
| TC-764 | P1 | Freeze windows block starts | Blocked | Pass | Medium in GCC launch month → 400; Low allowed; economy test in Ramadan → 400; after Ramadan → 200 |
| TC-765 | P1 | LY-03 traffic caps | Blocked | Pass | Pricing 45 % invalid / 40 % valid; non-pricing 55 % invalid / 50 % valid; pricing in SA refused |
| TC-766 | P1 | Wrong password / no session shows nothing | Blocked | Pass | Wrong password 401; data route with no token 401 |
| TC-767 | P1 | Sign-in form opens empty | Pass | Pass | By code: production build opens empty (`pages/Login.tsx:58`); only `vite dev` prefills from env. No browser recheck |
| TC-768 | P1 | Deactivated staff can't sign in | Blocked | Pass | Deactivate 200; sign-in 400 "User account is not active"; audit row (QA-025 note) |
| TC-769 | P1 | Last Admin can't be removed | Blocked | Pass | Self-deactivate and demote → 400 "The last active Admin cannot be deactivated or moved" |
| TC-770 | P0 | Wrong approval password refused | Blocked | Pass | 403 "Password does not match", live unchanged; right password 200 |
| TC-771 | P0 | Test flag refused after a real purchase | Blocked | Pass | 409 "This account has a real purchase; it cannot be a test account"; gift 403 |
| TC-772 | P0 | Gift refused on a real account | Pass | Pass | ADMIN and QA gift → 403 "Gifts go to test accounts only"; balances unchanged |
| TC-773 | P2 | Pages fit 1920×1080 | Fail | **Fail** | Layout fits (no page wider than the window, tables scroll in their box); text 13.3–15.5 px vs 25 px rule (SX-65 / QA-022). Confirm the 25 px board rule applies 1:1 in the browser |
| TC-853 | P0 | LXP gift levels up with rewards | Pass | Pass | Level 11→12: RC +50, Rename Cards +1 |
| TC-854 | P1 | Test-account RXP not in crew score | Blocked | Pass | Crew A score 266 from R1–R3; T1 won 2 more matches (66→219 RXP), score stayed 266 and #1 |
| TC-855 | P1 | Test-only crew unlisted but searchable | Blocked | Pass | "QA1218 Testers" not on the crew board (rankedCrews 1); `/crew/search` by name and CR-98266 finds it; page 200 |
| TC-864 | P1 | Archived → Live only via Re-Drop | Blocked | Pass | Direct Live → 400 "only through a Re-Drop"; Re-Drop RD-2026-12 in store config (LEAD approved) → Live 200. ADM-15 has no "add to Re-Drop" control; it lives in the store config |
| TC-881 | P1 | History files every moderation action | Blocked | **Fail** | 6 rows with time, role, reason; missing reports, the report-case suspension and Captain block/unblock (QA-026) |
| TC-882 | P1 | Support sees moderation rows only | Blocked | Pass | SUPPORT history 200 (no config/staff rows); audit 403 |
| TC-883 | P1 | Each anti-cheat layer's default | Blocked | Pass | L2 void, L3 review, L4 review, L5 review; no auto-ban |
| TC-884 | P1 | Push caps only lowered | Blocked | Partial | Daily 3 / weekly 7 → 400; daily 1 → 200; restored. Sends to a Captain need FCM and a device |
| TC-885 | P1 | Error spike auto-pauses; manual Resume | Blocked | Partial | Thresholds editable; auto-pause needs 500+ real sends (push off locally). Code: `notif-scheduler errorSpike()` pauses a running campaign |
| TC-886 | P2 | Segment requests: ADMIN moves; reject needs reason | Blocked | Partial | LIVE_OPS move 403, ADMIN 201; reject without reason 400. Step 4 needs a game code change |
| TC-887 | P2 | Clash warning counts players | Blocked | Not run | Needs scheduled campaigns and a drag in ADM-24. Code reading (`NotifScheduler.tsx` `collisions()`): warns only while dragging, only above the daily cap, and counts campaigns, not players, so it is likely a Fail. Confirm in the UI |
| TC-888 | P2 | Drop times in GST with Riyadh | Pass | Pass | ADM-34: "THU 20:00 GST (19:00 RIYADH)"; each drop row shows both |
| TC-942 | P1 | Boards: sign-in…versions | Blocked | Blocked | UX2 decision. Pages open at 1920; unknown routes show the raw 404 page |
| TC-943 | P1 | Boards: season…leaderboards | Blocked | Blocked | UX2 decision. SX-57 and SX-61 confirmed |
| TC-944 | P1 | Boards: staff and audit | Blocked | Blocked | UX2 decision. SX-64 deactivate confirm missing; ADM-39 time zone and module rows |
| TC-945 | P1 | Boards: events…Official Cups | Blocked | Blocked | UX2 decision. SX-55 GDD question; SX-59 and SX-60 not reproduced; ADM-15b art check (QA-029) |
| TC-946 | P1 | Boards: players…tickets | Blocked | Blocked | UX2 decision. SX-63 not reproduced; Inbox TEXT "—" (QA-028) |
| TC-947 | P1 | Boards: notifications | Blocked | Blocked | UX2 decision. SX-56 confirmed; ADM-26 confirmed; SX-62 not reproducible |
| TC-948 | P1 | Boards: experiments | Blocked | Blocked | UX2 decision. SX-58 by design (BF77) plus label cut; ADM-32 by design |

## What local can't cover

- **Phone screens** (Unity client): Store popup STO-11b, the Inbox view, art on Garage, Profile and Lobby (TC-744, 747, 748, 752). The client APIs were checked instead.
- **Real push sends** (FCM off locally): TC-884 send step, TC-885 auto-pause, SX-62 monitor bars.
- **Board match** for TC-942…948: waits for the UX2 decision. Pages were checked for function and bugs only.
- **24 h soak steps** of the ship ramp (TC-763), and a full season with in-season matches for crew season rewards (TC-757).

## Notes for whoever re-runs this

- DriftGame refuses self-approval ("The login that drafted ab vN cannot approve it"): draft as one login, approve as LEAD.
- One staff login = one Redis session. Use separate logins for the browser and for API scripts.
- `GET /admin/user/search` pages from 0.
- NT-040 is sent only when the voided match was paid.
- Test-account flag route: `POST /admin/test-accounts/:userId/flag {on, reason}`.
