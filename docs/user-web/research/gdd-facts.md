# Sultan X: Royal Drift — GDD facts for the marketing website

Read-only research, 2026-11-26. Sources: GDD on `G:\Shared drives\Bilkesh\Sultan X\GDD` (63 docs; Master Index last reviewed 2026-11-13), `C:\Users\Sanket-Win10\Downloads\driftgame_localization_en_ar_reviewed.xlsx` (sheets Localization + Change Log, file dated 2026-09-23; it holds the **old Unity build strings**, not GDD-locked terms), `C:\Users\Sanket-Win10\Downloads\Decision_GDD_Pending_Batch_2026-11-24.md` (nothing in it touches website facts: crew rename, refunds, wishlist, analytics, test accounts).

Citation format: `File › Sheet › row`. "Reviewed loc" = the downloads localization file. "Backend copy" = Arabic strings in this repo's `backend/src/i18n/ar/*.json` (in-game copy, **not** GDD).

Method note: Python is not installed on this machine (only the Microsoft Store stub), so the xlsx files were read with a small read-only Node script (built-in zlib + XML parsing) instead of openpyxl. Lock files `~$*` were skipped.

> **Rule for the site:** no prices (USD, RC, RG, rental %, plate prices), no launch / season / drop dates, no revenue, install, KPI or UA figures. They are listed in section 10 only as categories.

---

## 1. Game modes

**Official list: 7 modes, no more** (Game_Modes_Structure › Overview KP1; Master Index › Rules #11).

| Mode | Launch? | Players / length | Ranked | Map | Source |
|---|---|---|---|---|---|
| Training | **Launch** | 1, no timer | Never | Desert Road | Game_Modes_Structure › Mode Roster R4 |
| Drift Club | **Launch** | up to 8 (admin config, default 8), 60-min rooms | Never | Desert Road | Mode Roster R5 |
| Drift Duel | **Launch** | 2, 2 min | **Primary ranked** ladder, "brand anchor" | Desert Road | Mode Roster R6; Overview KP3 |
| Elimination | **Launch** | 5, 5 min | Ranked (secondary) | Desert Road | Mode Roster R7 |
| Royal Chase | Post-launch | 5, 3 min | Ranked only after "ranked activation" | Desert Road | Mode Roster R8; Rules #22 |
| Dune Hill Climb Mini | Post-launch | 2, max 5 min | Ranked after activation | Dune Ascent — Short | Mode Roster R9 |
| Dune Hill Climb Long | Post-launch | 5, max 5 min | Never | Dune Ascent — Long | Mode Roster R10 |

- Game_Modes_Structure › Rules #21: "Training, Drift Club, Drift Duel and Elimination at soft launch and global launch."
- Rules #22: "Royal Chase, Dune Hill Climb Mini and Dune Hill Climb Long are not in soft launch or global launch. They are built behind Lobby Config and go live later in production."
- Also post-launch (not a mode): **Official Sultan X Cups** (Community Tournaments › Overview KP5; single-elimination brackets, Drift Duel and DHC Mini only, cosmetic/recognition rewards, no real-money prizes).
- **"Elimination", not "Eliminator".** The word "Eliminator" does not appear anywhere in the GDD or the reviewed loc. Doc: `Sultan_X_Elimination_Scoring.xlsx`.
- **"Dune Hill Climb" is two modes** (Mini and Long), not one. Only Mini can become ranked.
- **Drift Club is not "open-world" in GDD wording.** GDD calls it "the persistent social sandbox" / "Social venue". The old UI called it "Free to Play" — Production_Plan › GDD Open Items OI-015: "rename 'Free to Play' to 'Drift Club'".

### One-line player-facing descriptions (GDD wording)

| Mode | GDD line (source) |
|---|---|
| Training | "Solo practice mode that teaches the real drift scoring before players enter ranked." · "Uses the exact ranked drift formula, shown live on the HUD." · "Teaching first, rewarding second." (Training_Mode › Overview R6, KP2, KP5) |
| Drift Duel | "the 2-player, 2-minute primary ranked mode" · "Highest drift score at the timer wins." · identity "Pure precision drift" (Drift_Duel_Scoring › Overview R6, KP1; Mode Roster R6) |
| Elimination | "the 5-player, 5-minute survival ranked mode" · "Lowest scorer is cut at 2:00, then every 60 s" · "Each window scores independently — no coasting on an early lead." · "No power-ups." (Elimination_Scoring › Overview R6, KP1, KP2, KP5) |
| Drift Club | "Social venue: strangers meet, show builds, race Car Grabs. Not competitive." · "Car Grab & Swap is the signature event" (Drift_Club › Overview KP1, KP4). Extras: walk on foot, ride as a passenger, Micro Challenges, lock your car (Drift_Club › Rules #15–47). |
| Royal Chase | "a 5-player free-for-all where everyone hunts the current leader" · "The current score leader is 'The Royal' (crown visible to all, live)." · "No eliminations — everyone plays the full match." (Royal_Chase_Scoring › Overview R6, KP1, KP2) |
| Dune Hill Climb Mini | "a 2-player summit race on the short dune course" · "First to the summit wins." (DHC_Mini_Scoring › Overview R6, KP1) |
| Dune Hill Climb Long | "a relaxed 5-player endurance climb. Never ranked." · "Personal-best bonus instead of a streak." (DHC_Long_Scoring › Overview R6, KP3) |

Older Unity mode blurbs exist in the reviewed loc (EN + AR), usable as a starting point but **not GDD-approved**:
- R381 Training: "Practice alone in training mode to improve your drifting skills, controls, and car handling without competition." / "تدرب بمفردك في وضع التدريب لتحسين مهارات الانجراف (الدريفت) والتحكم والتعامل مع السيارة، بعيداً عن المنافسة."
- R15 Drift Duel: "A 2-player drift battle where the driver with the higher drift score wins the competition." / "معركة انجراف بين لاعبين حيث يفوز السائق الذي يحقق أعلى نقاط انجراف في المسابقة."
- R343 Elimination: "Multiple players compete together, and every minute the driver with the lowest drift score is eliminated." / "يتنافس العديد من اللاعبين معًا، وفي كل دقيقة يتم استبعاد السائق الذي يحصل على أقل درجة في الانجراف." (GDD: first cut at 2:00, then every 60 s.)
- R120 (probably Drift Club): "Compete with other players in an open multiplayer drift session and score as many drift points as possible." / "تنافس مع لاعبين آخرين في جلسة دريفت مفتوحة متعددة اللاعبين وسجّل أكبر عدد ممكن من نقاط الدريفت." (GDD: Drift Club is "Not competitive" — this blurb contradicts it.)
- R487 (old Royal Chase design): "Take the diamond and drift for 2x points…" — **outdated**: current GDD has "The Royal" crown, not a diamond. Do not use.

### Official Arabic mode names

**The GDD has no Arabic name for any mode.** (Only 9 GDD files contain Arabic at all; none of it is a mode name.) What exists:

| Mode | Arabic found | Source | Status |
|---|---|---|---|
| Training | التدريب | Reviewed loc R513 "TRAINING" | Old Unity string, consistent |
| Drift Duel | الدريفت الثنائية | Reviewed loc R23–R35, R540, R561–562; backend achievement seed | Used in all achievement strings |
| Drift Duel (mode label) | دريفت ديوال | Reviewed loc R168 "DRIFT DUAL" (typo "Dual") | Transliteration of a typo — conflicts with الدريفت الثنائية |
| Elimination | الإقصاء | Reviewed loc R191; Change Log R17 fixed "الإزالة" → "الإقصاء" as "the term used for this same mode everywhere else" | Best-supported |
| Drift Club | — | none | **Gap** |
| Royal Chase | — | none | **Gap** |
| Dune Hill Climb Mini / Long | — (only "DUNE" = الكثبان, R174) | none | **Gap** |

---

## 2. Ranks

Rank_Algorithm › Ranks (status LOCKED) and Rank_Rewards › Rank Names (LOCKED):

| # | Rank | Arabic (GDD) | Sub-tiers | Meaning (Rank_Rewards › Rank Names) |
|---|---|---|---|---|
| 1 | Salik | سالك | Single tier | "The Seeker — one who has started on the path. Every player starts here." |
| 2 | Saqr | صقر | I · II · III | "The Falcon — UAE national symbol; falconry is a living Gulf tradition." |
| 3 | Fursan | فرسان | I · II · III | "The Knights — noble mounted warriors (Furusiyya tradition)." |
| 4 | Ameer | أمير | I · II · III | "The Prince — a real title across every Gulf state." |
| 5 | Malik | ملك | I · II · III | "The King — one step below the throne." |
| 6 | Sultan X | سلطان | Single tier | "The Sultan — the supreme ruler and the game's own name." |

- Localization › Rules #13: "Rank names | Written in Arabic script, never translated or transliterated: سالك · صقر · فرسان · أمير · ملك · سلطان".
- **Conflict:** reviewed loc R469 has "SULTAN X" = **سلطان إكس**; the GDD rank is **سلطان** (no إكس). Backend spec also uses سلطان (`player-rank-state.service.spec.ts`). Follow the GDD.
- Sub-tier promotions are silent; each first full-rank promotion gives one cosmetic (Rank_Algorithm › Rules #6–7). Malik → Sultan X is the "Grand promotion; 'Sultan X' Player Title delivered" (Rules #9).
- Onboarding › Showcase R6: "Rank ladder | Salik → Sultan X as an identity journey."

### Seasonal ranked play — website-safe facts
- One ladder across all ranked modes; launch ranked modes are Drift Duel and Elimination (Rank_Algorithm › Overview KP1–2).
- A season = 2 calendar months = 2 monthly Battle Passes; 6 seasons a year (Rank_Algorithm › Overview KP3). Season 1 (soft launch) is a one-month exception.
- Soft reset at season end (Season Reset sheet); you can't drop below the highest rank reached that season (Rules #11, "Rank floor").
- No decay with inactivity; no placement matches; new Captains start in Salik (Rules #27).
- New players' first 10 ranked matches are only against other new players (Room_System › Overview KP4).
- Rank rewards are "never sold — not in the store, not in the Battle Pass" (Rank_Rewards › Overview KP3). First-promotion items: Saqr Wing Name Frame, Fursan Crest Plate Deco, Ameer's Royal Seal Decal, Malik Crown Photo Frame, "Sultan X" Player Title with its own animated frame (Rank_Rewards › Rewards). Season-end Drift Trail in the colour of the highest rank reached (Saqr+) (Rules #4).
- Leaderboards (Leaderboards › Overview, LOCKED): Seasonal, Friends, Crew, plus Drift Duel and Elimination stat boards (High Score, Longest Drift, Longest Win Streak; Seasonal + All-Time tabs). Sorted by season RXP. Qualify with 5 ranked matches. "Prestige only"; the only placement reward is Crew emblems. Top 100 + your own position. Server-authoritative.
- Avoid publishing simulation stats (e.g. "4.6% of all Captains reach Sultan X", Rank_Algorithm › Overview KP4) — they are tuning targets.

---

## 3. Fixed Arabic terms and glossary

### GDD-locked terms
| English | Arabic | Source |
|---|---|---|
| Royal Coins (RC) | العملات الملكية | Localization › Rules #14; Tycoon_Economy › Arabic Vocabulary R5 |
| Royal Gold (RG) | الذهب الملكي | Localization › Rules #14; Arabic Vocabulary R6 |
| Starter Captain (title TTL-S01) | قبطان مبتدئ | Localization › Rules #15; Garage_System › Starter Loadout R6 |
| Rank names | سالك · صقر · فرسان · أمير · ملك · سلطان | Localization › Rules #13 |

**Captain:** UI_Screen_List › UI Rules R23: "A player is a 'Captain' in all UI copy (never Driver or Player in labels)". The only Arabic is inside "قبطان مبتدئ", so Captain = **قبطان** by inference — not a standalone locked entry. The reviewed loc uses سائق (driver) and لاعب (player) instead (e.g. R20, R107); backend copy has no Arabic "Captain".

### Tycoon Economy › Arabic Vocabulary (the only glossary sheet in the GDD — "ARABIC VOCABULARY — FINAL", "One English term = one Arabic term everywhere in UI")
| English | Arabic | Transliteration | Where |
|---|---|---|---|
| Royal Coins (RC) | العملات الملكية | al-ʿumlāt al-malakiyya | Currency chip, Race Income, rewards |
| Royal Gold (RG) | الذهب الملكي | adh-dhahab al-malakī | Currency chip, Store |
| Race Income | دخل السباق | dakhl as-sibāq | Post-match panel, Weekly Income |
| Contracts | العقود | al-ʿuqūd | Missions board |
| Daily Reward | المكافأة اليومية | al-mukāfaʾa al-yawmiyya | Daily calendar |
| Challenge Prizes | جوائز التحدي | jawāʾiz at-taḥaddī | Drift Club |
| Tournament Prizes / Prize Pool | جوائز البطولة / مجموع الجوائز | jawāʾiz al-buṭūla / majmūʿ al-jawāʾiz | Tournaments |
| Milestone Rewards | مكافآت الإنجاز | mukāfaʾāt al-injāz | Achievements, level, rank |
| Weekly Income | الدخل الأسبوعي | ad-dakhl al-usbūʿī | Wallet |
| Fortune | الثروة | ath-tharwa | Profile (only use) |
| Wishlist | قائمة الأمنيات | qāʾimat al-umniyāt | Store / wallet |
| Earned Edition | إصدار الجدارة | iṣdār al-jadāra | RC-only drops |
| Prosperity Index | مؤشر الازدهار | muʾashshir al-izdihār | Patch notes |
| Royal Treasury Rate | سعر الخزينة الملكية | siʿr al-khazīna al-malakiyya | Monetary policy (internal — keep off the site) |
| **Built, not bought (motto)** | **بالجدارة، لا بالشراء** | bil-jadāra, lā bish-shirāʾ | **Marketing** |

Other Arabic in the GDD: Falcon Vault = خزنة الصقر, Royal Vault = الخزنة الملكية (Subscriptions › Rules #1–2; product names only, prices must stay off); Race Income panel title "RACE INCOME" (دخل السباق) (UI_Screen_List › Issues UIX-066).

### Terms the website needs that are **not** in the GDD
| Term | Best available Arabic | Source | Status |
|---|---|---|---|
| Garage | المرآب | Backend copy `inbox.json` ("…في المرآب الخاص بك") | Not GDD — confirm |
| Season | الموسم (Season I = الموسم الأول) | Reviewed loc R431; backend copy | Not GDD — confirm |
| Crew | الطاقم | Backend copy `common.json` | Not GDD — confirm |
| Battle Pass | **undecided** — Lobby draft "تذكرة المعركة" vs backend "باتل باس" | UI_Screen_List › Issues UIX-316 ("the BP Arabic name is undecided"); backend `inbox.json` | **Open** |
| Pre-register / Coming soon | none | — | **Gap** |
| "Sultan X: Royal Drift" (game name) | none official | — | **Gap**. Reviewed loc R469 transliterates "SULTAN X" as سلطان إكس (that row is the rank label). In-game Arabic copy keeps the brand in Latin: "شعار Sultan X الملكي" (reviewed loc R470), "رسالة من فريق Sultan X" (backend `inbox.json`). "Royal Drift" has no Arabic anywhere. |
| Drift (the word) | انجراف (Change Log R7/R20: "the game's established term"); دريفت also used ("نقاط دريفت", "نقطة الدريفت"); GTM ASO keyword spelled درفت | Reviewed loc; GTM_Strategy › Rules #19 | Inconsistent — pick one |

Possible tagline in the reviewed loc (old build, not GDD-approved): R173 "Drift with authority. Drift with royalty." / "انجرف بسلطة. انجرف بملوكية."

---

## 4. Cars & Garage

- **Car model:** "A car = one model + one baked theme, like a real garage. Two themes of the same model are two separate cars." (Car_Instance_Kit_Model › Overview KP1, LOCKED). Themes never affect performance (Rules #2).
- **Kits:** "Every themed car ships with a theme-exclusive accessory kit; kit size grows with rarity (2 / 3 / 4 / 6 / 7 items)." (KP2). Kit Ladder: Common = Rims + Neon Underglow · Rare + Exhaust FX · Epic + Engine Sound · Legendary + Horn Sound + one theme Decal · Royal + signature theme Drift Trail (optional Plate Decoration frame). Kit items become account-wide and can go on any owned car (Rules #7). One free tap restores factory kit (Rules #8).
- **Accessory categories** (Categories › Rules #6–14, ID Prefixes): Exhaust FX, Neon Underglow, Number Plate Decoration, Number Plate Number, Decals (4 body zones: Front, Side-Left, Side-Right, Back; scale 0.5×–1.5×), Drift Trail ("the most visible cosmetic"), Engine Sound Pack, Horn Sound, Rims (fitted automatically to every car, Rim_System › Overview). Identity: Character, Name Frame, Photo (preset packs only — "Players cannot upload personal photos"), Photo Frame, Player Title, 5 animated Stickers.
- Rarity scale: Common → Uncommon → Rare → Epic → Legendary → Royal (Categories › Overview KP2).
- **Do not advertise** (removed or deferred): Character Emotes, Post-Match Stamps, Companions (Categories › Rules #16, #18, #19); Car Body Kit Parts (bumpers, grill, hood, roof, spoiler) — "Deferred (Scale phase)" (Rules #23); Creator Code and Referral (status REMOVED, Master Index).
- **Weekly car drop — confirmed Thursday:** Store_Catalog › Overview KP2 "One themed car drops every Thursday"; Store_Design › Overview KP2 "a named Drop every Thursday 8 PM GST: one themed car with its full kit"; Content_Plan › Rules #3 "Never skip a week." Monthly rhythm: week 1 debuts a new car body, weeks 2–4 add themes of that body (Content_Plan › Rules #3). Drop numbers are internal and "never shown in the UI" (Store_Design › Rules #6).
- **Number plates** (Number_Plate_Economy, FINAL): six GCC plate styles — **UAE, KSA, Kuwait, Qatar, Bahrain, Oman** (Overview KP1). Plate = country + code letter (A–Z) + number, digits only, no free text; "Each plate exists once and has one owner, forever" (Rules #1). KSA, Kuwait and Oman show Arabic-Indic and Western digits together (Rules #5). Rare plates: **Crown auctions** — 1- and 2-digit numbers, A 1111…A 9999, headline numbers like A 786 / A 0007, names KING and SULTAN; 1-of-1, permanent, auctioned once (KP4, Rules #10–11). Weekly **Plate Drop Day** (Sunday, numbered limited editions; KP3). "Heritage" class includes Hijri years and GCC national-day numbers (Plate Tiers R8). Holders wall shows who owns each Crown plate (Rules #18). No trading or gifting (Rules #6). Auctions are highest-bid-wins, no chance (Rules #16).
- **Car models in the catalog** (Car_Properties › Models & Stats; Store_Catalog › Cars, 29 themed cars):
  - MDL-001 **Desert Stallion** (Sedan) — "Neutral baseline — the starter car." Themes: Stallion Standard (free starter), Sandstorm, Night Matte, Dune Runner, Stallion Gold.
  - MDL-002 **City Ghost** (Sedan) — Ghost Noir, Ghost Red, Urban Camo, Phantom Blue, Ghost Legend.
  - MDL-003 **Falcon GT** (Sedan) — Falcon Sand, Falcon Crimson, Night Falcon, Golden Falcon.
  - MDL-004 **Dune Beast** (SUV) — Beast Tan, Beast Black, Sand Blaze, Beast Royal.
  - MDL-005 **Night Specter** (Sedan) — Specter Dark, Specter Blue, Crimson Specter, Specter Legend.
  - MDL-006 **Royal Cruiser** (SUV) — Cruiser Gold, Cruiser Crimson, Cruiser Night, Sultan Cruiser.
  - MDL-007 **Sultan's Chariot** (Sedan) — Royal Gilt, Chariot Crimson, Chariot Black.
  - Battle Pass cars (Production_Plan OI-024, OI-047): Royal Circuit Hawk, Sultan's Ride, Falcon Eclipse, Midnight Talon (models/kits still being assigned).
- **Launch line-up:** "One car body at launch: Desert Stallion (MDL-001) with 4 themes" (Content_Plan › Rules #9). Other bodies arrive after launch, one a month.
- **Placeholders:** the GDD does **not** call the car *names* placeholders (Store Catalog is LOCKED). What is placeholder is the 3D: "Unity has 5 placeholder FBX cars today; Smit to confirm the 3D status of MDL-001…007" (Content_Plan › Year-1 Drop Calendar R81, Open Items #10). Car stat values are "a first-draft baseline" (Car_Properties › Open Items #1). Treat all names and looks as subject to change.
- **"Sport sedan":** GDD class is just "Sedan"; "sport sedan" is not GDD wording.
- Characters (Character_Concepts, FINAL): Desert Rider (free default) → Sandstorm → Falcon → Royal Guard → The Sultan. "Internal first names guide writing and VO; the storefront shows titles only" (Overview KP3) — do not publish the internal first names. "The Sultan is deliberately unnamed — a title earned through mastery, not inherited." (KP4)
- Try-before-buy: free 10-min Test Drive on purchasable cars; Car Grab in Drift Club; weekly free rental of the drop car via Daily Reward (Car_Trial_Rental › Overview KP1).

---

## 5. Fairness (no pay-to-win) — exact GDD wording

- Game_Modes_Structure › Rules #1 "No pay-to-win": **"No mode, purchase or item affects any score, multiplier or match outcome."**
- Game_Modes_Structure › Rules #2 "Deterministic scoring": "Same inputs = same score. No random multipliers in ranked outcomes."
- Car_Properties › Overview KP3: **"Cars differ in feel, never in scoring ceiling: every car tops out at or above the 200 km/h scoring plateau."**
- Car_Properties › Overview KP4: **"Balanced per-model stats: no car changes a win or loss, and scoring ignores the car."**
- Car_Properties › Rules #1 "Formula is car-blind": "Drift score = BaseSpeedPoints × AngleMultiplier per second. Inputs are only angle, speed and drift state — no car ID or car coefficient anywhere."
- Car_Properties › Rules #3 "Stats shape the path": "Power, Acceleration, Brake and Weight change how easily a player reaches the scoring sweet spots — never the reward values."
- Store_Catalog › Overview KP4: "All items cosmetic — no performance, rank, LXP, RXP or BPXP is ever sold." Rules #6: progression boosters "Blocked — selling progression speed is pay-to-win." Rules #8: "Rank Badges | Earned only through ranked play."
- Categories › Overview KP1: "Everything is cosmetic except the Utility Rename Card — no item affects performance or scoring."
- Subscriptions › Overview KP3: "No rank, performance or scoring benefit at any price."
- Settings › Overview KP3: "Settings never affect scoring."
- Legal › Overview KP1: "No loot boxes or paid randomness anywhere — every purchase and reward is named and deterministic."
- GTM_Strategy › Rules #1 positioning: **"The MENA drift game where skill is the only currency on the ladder — and your garage is really yours."** Rules #2 pillar 1 "The ladder money can't buy": "Zero P2W is provable, not claimed: balanced per-model car stats that never change a win or loss — scoring ignores the car (Scoring Parity), no rank sales, no paid boosts". Rules #18: "'no pay-to-win' as literal on-screen text in competitive creatives."
- Tycoon motto: "BUILT, NOT BOUGHT" / بالجدارة، لا بالشراء (Tycoon_Economy › Overview R6, Arabic Vocabulary R19).

Wording caution: "the car never changes your score" is true of the **scoring formula**, but cars **do** handle differently (power, acceleration, brake, weight). Safer site wording: "Scoring ignores your car — cars differ in feel, never in what they can score." Also the per-model balance is still to be validated in the physics parity pass (Car_Properties › Open Items #1, SX-100).

---

## 6. Seasons

- **Season 1:** the one-month soft-launch season with **one test pass** (Battle_Pass_S1 › Overview KP1, Rules #2; GTM › Launch Calendar R6). **No Season 1 name or theme exists in the GDD** (memory note: the S1 test pass shipped with a "[PASS NAME]" placeholder).
- **Ramadan season:** the first full 2-month ranked season, starting at global launch (Live_Events › Rules #9; Battle_Pass_S1 › Rules #2). Two Battle Passes:
  - BP1 **"Desert Crown: The Sultan's Trial"**
  - BP2 **"Night Falcon: The Hunt After Dark"** (Battle_Pass_S1 › Overview R6)
  - Onboarding › Showcase R5: "MENA identity | Arabic rank names, Desert Crown season, jewel-tone rarity palette, falcon/geometric/calligraphy motifs — felt through art, not text."
- Ramadan themes (GTM › Launch Calendar R8; GTM Tasks GT-10): Ramadan cultural events, a themed event, a Ramadan cosmetics drop, "Ramadan Majlis campaign ('the game is the majlis')", an Eid gift event, "biggest plate auction of the year during Eid". Live_Events › Event Types R4: cultural event = themed cosmetic set + 7-day login calendar; Ramadan or National Day: themed Name Frame, Decal and Sticker. Notifications only send post-iftar in fasting regions during Ramadan (Notifications › Guardrails; internal, but shows cultural respect).
- Every season has one Season Theme Kit (palette, motifs, signature pattern) (Content_Plan › Rules #11). Cultural events: 1–2 per season on real MENA dates (Ramadan/Eid, GCC national days) (Live_Events › Rules #6).
- Arabic BP/season names: none in the GDD.

---

## 7. Platforms, regions, languages, F2P, age, legal

- **Platforms:** Android and iOS. "Android: Google. iOS: Sign in with Apple. Guest play allowed. No Facebook login." (Authentication › Overview KP2). Cross-platform progress by linking both providers (KP3). Landscape UI (UI_Screen_List › UI Rules R19, 1920×1080). Graphics auto by device tier; 30/60/120 FPS (Settings › Overview KP2; Device Tiers). Package name `com.sultanx.royaldrift` (Legal › Rules #14).
- **Regions:** soft launch (Beta) in **Egypt + Morocco**, then **global MENA launch** (GTM › Overview KP2). Core audience: GCC (KSA/UAE/Kuwait/Qatar) car-culture players 16–34; volume: Arabic-speaking MENA 13–30 (Egypt/Morocco/Jordan/Iraq) (GTM › Rules #5–6). No explicit country list for the global launch.
- **Languages:** "Launch: Arabic (MSA, primary, RTL) and English (LTR)." "Fast-follow: French (Maghreb), others as data supports." (Localization › Overview KP1–2). Text and menus fully mirrored in Arabic; numbers, currency and the driving HUD never mirror (Rules #6–8). Profanity filter Arabic + English at launch (Rules #4).
- **Free-to-play:** the GDD never states "free-to-play" as a label. Facts: the starter car and default character are free; RC is earned only, RG is bought (Categories › Currencies); IAP and subscriptions exist; **"No ads at launch."** (GTM › Overview KP5; Legal › Overview KP5). "Free to download with optional in-app purchases" is a reasonable inference, not GDD text.
- **Age:** Legal › Rules #8 "Age gate | No in-game age gate and no minor flag: every Captain gets the same game. Store age ratings (Google Play, App Store) apply." UI Rules R17 same. The terms/age-gate screen APP-13 is "Removed" (UI_Screen_List › Registry R18). **No specific store age rating is chosen in the GDD.** Note the GTM volume audience starts at 13.
- **Legal / pre-registration / consent:**
  - **SX-079** = "Launch legal review (auto-renew, privacy opt-out, GCC rules)", P2, To Do, Bilkesh arranges, "External counsel likely." (Production_Plan › Design Backlog R9). Legal › Open Items #1 and Production_Plan › OI-017: counsel review of Monetization Disclosures before soft launch. Release gate M2: "Counsel items closed and policies published before purchases are enabled" (SX-079, SX-111) — **Open** (Release Gates R22).
  - Privacy Policy / ToS: drafted by counsel; the GDD Legal doc is "FINAL (design) — counsel review pending" and "Not a ToS, Privacy Policy or EULA" (Legal › Overview).
  - Pre-registration: GTM › Rules #20 "Both stores, milestone rewards: 100k = exclusive launch decal, 250k = launch-only themed car (Common tier, kit incl.)". Production_Plan › GTM Tasks GT-05 "Pre-registration pages live + milestone rewards config" (Bilkesh + Nischay). Domain Plan Op9: "Egypt + Morocco listings and pre-registration."
  - Data stance: "Minimum data collection: name and provider user ID (no email)." (Legal › Overview KP2). **The GDD says nothing about website data collection** (email sign-up, cookies, analytics on the site). A website pre-register form that collects email would be new data collection outside the GDD's stance and needs counsel + a published privacy policy first.
  - Notifications › Compliance: GDPR noted ("EU users exist even in MENA launch"); marketing needs informed opt-in.
  - Players under 18: no minor-specific handling anywhere (by design); nothing about minors and website sign-ups.

---

## 8. Fonts and brand

- **Fonts:** UI_Screen_List › UI Rules R19 "Frame & type": "**Rajdhani for Latin, Cairo (500/600/700) for Arabic**; Arabic letter-spacing 0 (uppercase and tracking apply to Latin only). Body text ≥25 px. Arabic-first: every meta screen mirrors fully in RTL; the in-race HUD, art, logos, numbers (Western digits), usernames and car names are not mirrored." **Tajawal is not mentioned anywhere** in the GDD.
- **Colours:** no hex values or brand palette in the GDD. Only: "jewel-tone rarity palette, falcon/geometric/calligraphy motifs" (Onboarding › Showcase R5); "Panels are flat dark glass with no gold rim; gold only on the active state and CTAs (Lobby style)" (UI Rules R25); rarity seal shape + tier colour per INV-Master (UI Rules R11).
- **Logo:** no spec in the GDD. Logos are not mirrored in RTL (UI Rules R19). A brand kit exists outside the GDD: GTM Tasks GT-01 "Brand kit + store listing drafts (AR+EN)" (Bilkesh + Smit); GTM Launch Calendar R5 "Brand kit finalized".
- **Studio / legal entity:** **Zybera Technologies FZC-LLC** — "studio of record" (Audio_System › Overview KP5) and publisher account owner (Legal › Rules #14: "publisher account (Zybera Technologies FZC-LLC) is separate and transferable"). No other studio name appears. ("Bilkesh" is a person — Live Ops manager / publishing lead — not a studio name.)
- Brand lines: positioning sentence and 3 pillars (GTM › Rules #1–4): 1 "The ladder money can't buy", 2 "A garage that's real", 3 "Made of our culture" ("Diwaniya-style gathering, falcon/calligraphy cosmetics, Arabic-first UI/VO, plate culture (786, 0007), Ramadan/Eid live events"). GTM › Rules #1 also: "the first drift racer built FOR Gulf car culture … instead of localized INTO it."
- Crew emblems: "No religious or national symbols." (Crew_System › Rules #16) — a useful guide for site imagery too.

---

## 9. Social — feature bullets

- **Crews** of up to 30 Captains, one Crew at a time; Leader, Officers, Members; Crew Name, 3–4 character Crew Tag, Crew Emblem (Crew_System › Rules #1–4). Perks are social only — Crew Chat, Tag, Leaderboard, Emblems; "No gameplay or currency bonuses" (Overview KP3). Season emblems unlock as the Crew's season score climbs (Rules #13).
- **Friends:** up to 200; find players by exact Username or 10-digit Player ID; Recent Players (last 50 met); Friends Leaderboard; Block & Report on every profile (Friend_System › Overview).
- **Voice chat:** push-to-talk in matches and Drift Club rooms (Chat_System › Overview KP1–2).
- **Animated Stickers:** 5 equipped, sent in matches and Drift Club rooms (Chat › KP4; Categories › Rules #17).
- **Crew Chat:** free-type text with keyboard emoji, the only text chat (Chat › KP3). No global chat, no Quick Chat (UI Rules R13). "Free for everyone. Arabic-first moderation; filter in Arabic + English at launch." (Chat › KP5)
- **Rooms:** play with friends in Public or Private Custom Rooms (4-digit Room ID); Custom Rooms give no progression (Room_System › Overview KP2; UI Rules R7).
- **Drift Club:** meet strangers, show builds, race for the Car Grab car, ride as a passenger, step out on foot (Drift_Club › Rules).
- **Replay & Spectate:** replay any of your last 50 matches; spectate friends' Custom Room matches; Drift Club 30-second replay clip export (Replay_Spectator › Overview).
- **Profile:** Mini-Card and Profile Card, public read-only Statistics, Fortune (lifetime RC earned) is public (Player_Profile › Overview). Losses are never shown as a number (UI Rules R14).
- Community: Discord (Arabic-first, English channels) planned from Alpha; Crews seeded from Discord communities (GTM › Rules #14).

---

## 10. Keep off the website

The GDD does not have a formal "confidential" label, but these categories are internal, flagged "never shown to players", or explicitly targets:

- **Prices of any kind:** USD prices (RG packs, subscriptions, Battle Pass), RC/RG item prices, rental percentages, plate class prices, auction minimum bids. "RG per $ is an internal value check, never shown to players" (Currency_System › RG Packs R12); "per-day prices and RG-per-$ rates are never shown" (Subscriptions › Rules #12).
- **Dates:** alpha, soft-launch, global-launch, season, Battle Pass, drop and Cup dates. They also **disagree between docs** (see conflicts) and are marked "estimates" (GTM › Launch Calendar R3).
- **Revenue & business targets:** Year-1 targets, revenue shares (cars 40–50% of Year-1 target, Content_Plan › Overview KP3; plate auctions 10–20% of Year-1 revenue, Number_Plate › Overview KP6), install targets, UA budgets and CPI (GTM › Rules #17, Targets), soft-launch exit gates and KPI bars, A/B tests, investor/publisher relations, personas ("Whale", "Hardcore").
- **Economy tuning internals:** Prosperity Index, Royal Treasury Rate, RC/day estimates, BPXP/RC budgets, rank simulation percentages.
- **Things players are never told:** bots exist ("never labelled or announced", Room_System › Rules #29; UI Rules R22) — so don't claim "every opponent is a real player"; internal drop numbers (Store_Design › Rules #6); character internal first names (Character_Concepts › Overview KP3); vote counts (Store_Design › Rules #22).
- **Unfinished or removed features:** post-launch modes and Official Cups should be shown as "coming later" at most; removed features (emotes, stamps, companions, referral, creator code, body kits) must not appear.
- **Staff names** and internal owner assignments.

---

## Conflicts and gaps (summary)

1. **No official Arabic mode names in the GDD.** Training التدريب and Elimination الإقصاء are consistent in the old loc; Drift Duel has two forms (الدريفت الثنائية vs the typo-based دريفت ديوال from "DRIFT DUAL"); Drift Club, Royal Chase and Dune Hill Climb have no Arabic at all.
2. **Sultan X rank in Arabic:** GDD = سلطان; reviewed loc = سلطان إكس.
3. **No Arabic game name** for "Sultan X: Royal Drift"; in-game Arabic copy keeps "Sultan X" in Latin.
4. **Captain:** GDD says "Captain" everywhere; Arabic only via قبطان مبتدئ; old loc uses سائق / لاعب.
5. **Garage, Season, Crew, Battle Pass, Pre-register, Coming soon:** not in the GDD glossary. Battle Pass Arabic is explicitly "undecided" (UIX-316).
6. **"Drift" in Arabic:** انجراف vs دريفت vs درفت (ASO keyword).
7. **Brief vs GDD:** "Elimination" (not "Eliminator"); Drift Club is a "social sandbox", not "open-world"; Dune Hill Climb is two modes (Mini and Long); "sport sedan" is just "Sedan"; car **names** are not marked placeholders (the 3D models are); "car never changes your score" needs the nuance that cars differ in feel.
8. **Season 1** has no name or theme in the GDD.
9. **Dates disagree:** Master Index › Rules #19 (soft launch Dec 1, 2026; global Jan 1, 2027; BP1 Jan / BP2 Feb) vs GTM, Production Plan and Battle Pass docs (soft launch Jan 1, 2027; global Feb 1, 2027; BP1 Feb / BP2 Mar). GTM › Launch Calendar R2 still says Season 1 is "Dec 2026". Legal › Open Items says "before soft launch (Dec 1)" vs Production Plan OI-017 "(Jan 1)". The Master Index looks stale. All dates stay off the site anyway.
10. **Ramadan tournaments:** GTM Launch Calendar R8 mentions "night-scheduled tournaments (post-iftar)" during Ramadan, but Community Tournaments says Official Cups start only in the season after the Ramadan season.
11. **Crew leaderboard emblems:** Leaderboards › Rules #33 (Top 100 · Top 10 · #1 emblems) vs Crew_System › Rules #15 ("Top 10 stamp … No separate leaderboard emblems").
12. **Fonts:** Rajdhani + Cairo only; Tajawal is not in the GDD. No colour codes or logo spec.
13. **Age rating:** none chosen; no in-game age gate by design. The volume audience starts at 13.
14. **Website data collection** (email pre-registration, cookies, analytics) is not covered by the GDD; the GDD's in-game stance is "no email". SX-079 counsel review and policy publication are still open.
15. **Pre-registration milestone rewards** (100k / 250k) are numeric goals — decide whether to show them publicly.
16. **Free-to-play** is implied, not stated.
17. Old Unity blurbs describe Drift Club as competitive and Royal Chase with a "diamond" — both contradict the current GDD.
