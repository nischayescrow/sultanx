# Sultan X: Royal Drift — visual system for the marketing website

Extracted 2026-11-26 from the team's claude.ai artifacts and local reference files. Values are copied from source, not eyeballed, unless marked *(observed)*. Game sizes are for the 1920×1080 game canvas; web equivalents are suggested separately.

**One-line look:** gold on night. Near-black, slightly warm grounds; flat dark glass panels; one gold gradient call to action; gold hairlines, diamond ornaments and Islamic-geometric (mashrabiya / 8-point star) accents; Rajdhani uppercase with wide tracking; light effects held to 30–40%.

---

## 0. Sources and which one wins

| Source | What it holds | Date / status |
|---|---|---|
| **Sultan X Design System** (`3vb5ievjPcDq9gfyQVFR3W`) `project/tokens.json`, `README.md`, `Motion.md`, `components/bundle.css` | Canonical tokens: colour, type, spacing, radius, shadow, duration, easing | lastChange 2026-11-18 (Motion). **Canonical for colour, spacing, radius, motion.** |
| UI 2 canvases: Core & Lobby (`3mKSrDGn3kc3a133KsKmPD`), Progression & Profile (`FLYDhGQ1nbshMX9fEnahdF`), Garage/Store/Economy (`2CEaVd5sRn89wAr9PubsBJ`) — `sx.css`, `kit.css`, `lobby.css`, `aaa.css`, masters | Runtime kit mirroring the DS tokens, plus newer premium layers (flat glass lobby, AAA store layer 2026-11, premium dialogs 2026-11-24), rank data, logo/key art | **Newest built screens.** Win on fonts (Cairo) and on the "flat glass" panel look. |
| Royal Mashrabiya Doors (`V1xcrFjriUuhgh6vdaN2t8`, Motion film) | Door transition timing + lattice/seal geometry | Motion study for premium screens |
| Sultan X · All UI Animations (`DkHEx5mmR5NZL5jxni8Czb`, Motion film) | 22-scene reel of every UI transition, built from DS motion tokens | 2026-11-19 |
| Store listing (EN) (`3oeyZri4wnbUPxjRmKXT7p`) | Icon options, feature graphic, 6 screenshot frames + captions | Draft for review, 2026-10-21 |
| Vendor Art Brief (`DmWK61Hu5Ve17y2uf4MAts`, Claude Doc) | Art packages, car model/theme roster, pipeline; no palette | 2026-10-21 |
| Asset Board (`1Cz7VKGtGdDrsiR3k4Pqna`) | 673-item art status list (Smit's list) | Internal review tool; **its own UI palette is not the game's** |
| UI 2 Index (`G8upQrGmZKNp28UcMwp5tg`) | Navigation only | No tokens |
| "Design System (own)" (`KguKregvPsz2syjPdp5NhJ`) | **Empty** (no content files) | — |
| Local `fig-tokens.css` (Figma variables) | Early token set | 2026-09-24, **superseded** |
| Local PNGs: `theme-reference-lobby.png`, `lobby-ref-v1.png`, `garage-plate.png`, `art-promo.png`; `G:\…\Claude outputs\v4-sheet.png`, `APP-03_APP-05_premium.png` | Mood references | Sep–Nov 2026 |

### Where sources disagree

| Topic | Values | Use |
|---|---|---|
| Arabic font | DS master tokens + README + Store listing copy (Oct 21): **Tajawal**. All UI 2 canvases (`sx.css`, `kit.css`, `lobby.css`, Rank/Season/App masters, "Arabic RTL decision §7", Nov): **Cairo** 500/600/700, letter-spacing 0 in RTL. | **Cairo** (newest, what the screens use). DS README is stale; flag to design. |
| Gold / neutrals | Figma (Sep): amber-400 `#E9AE5B`, amber-500 `#D7933A`, gold-500 `#C7A35A`, base `#050607`, surface `#11151A`. DS (Nov): accent `#F0BE5A` / `#FCD85C` / `#DEAA46` / `#D0961C`, grounds `#07090B` / `#101216`. | **DS.** Figma set is the oldest. |
| Radii | Figma: 4/8/12/16/24. DS: 3/4/6/8/9, pill 28. | **DS** (tight, small radii). |
| Rarity colours | DS: Legendary `#F58C28` orange, Royal `#FCD85C` gold. Asset Board tool: Legendary `#E6B230`, Royal `#E5564F` red. | **DS.** Asset Board is an internal tool skin. |
| Panels | DS `sx-panel`: surface gradient + 1px gold `line` border. Approved lobby + AAA store layer: **flat dark glass**, no gold rim; gold rim only on hero tiles (Garage/Store/Battle Pass) and PLAY. | **Flat glass** for most cards; gold rim only on the few lead items. |
| Lobby reference | `lobby-ref-v1.png` (garage interior, cyan name boxes) vs `theme-reference-lobby.png` (desert plaza at dusk). `lobby.css` says the flat glass style "matches the approved lobby reference". | `theme-reference-lobby.png` mood. |

---

## 1. Colour tokens (canonical: Royal theme)

### Grounds
| Token | Hex | Role |
|---|---|---|
| `bg-void` | `#07090B` | Deepest ground, page bottom, letterbox, behind video |
| `bg-night` | `#101216` | Default page ground (gradient top → `bg-void`) |
| `bg-warm` | `#16130E` | Warm ground for hero/reward moments |
| `bg-warm-deep` | `#0E0C09` | Bottom of the warm gradient |
| lobby root | `#14110C` | Lobby screen base behind art |

Ground recipe: `radial-gradient(1200px 700px at 70% -10%, accent-wash, transparent 60%), linear-gradient(180deg, bg-night, bg-void)`. Warm/hero: `radial-gradient(1100px 640px at 50% 38%, accent-wash, transparent 65%), linear-gradient(180deg, bg-warm, bg-warm-deep)`.

### Surfaces
| Token | Value | Role |
|---|---|---|
| `surface-hi` | `#2E2E32` | Top of panel gradient |
| `surface-lo` | `#161619` | Bottom of panel gradient, inputs |
| `surface-glass` | `rgba(255,255,255,.05)` | Flat panel / inactive tab fill |
| flat glass (lobby, AAA) | `linear-gradient(180deg, rgba(32,32,34,.94), rgba(24,24,26,.94))` + `0 4px 10px rgba(0,0,0,.35)` + `inset 0 1px 0 rgba(255,255,255,.06)` | Default card/chip/panel on the approved look |
| premium dialog | `#141416` base, `radial-gradient(620px 280px at 50% 0, accent-wash, transparent 72%), linear-gradient(180deg, rgba(40,38,36,.97), rgba(20,20,22,.98))` | Blocking dialogs (APP-03/05) |
| `line-soft` | `rgba(255,255,255,.14)` | Hairlines, dividers |

### Gold (accent set)
| Token | Hex | Role |
|---|---|---|
| `accent` | `#F0BE5A` | Labels, borders, icons, numerals, selected state |
| `accent-hi` | `#FCD85C` | Lit end of CTA gradient, highlights, glow centre |
| `accent-mid` | `#DEAA46` | Rules, dividers, ambient light, motif |
| `accent-deep` | `#D0961C` | Dark end of CTA gradient — **never text** |
| `on-accent` | `#1A1204` | Text/icons on gold fills |
| `line` | `rgba(240,190,90,.32)` | Default gold border |
| `line-strong` | `rgba(240,190,90,.80)` | Highlighted panel / focus border |
| `accent-wash` | `rgba(240,190,90,.14)` | Ambient radial light, selected-row tint |
| `accent-glow` | `rgba(252,216,92,.35)` | Glows (cap: light stays 30–40%) |

Gold metal recipes (from `lobby.css`, `base.css`):
- Gold rim frame: `linear-gradient(180deg, #F7D98A 0%, #C99434 38%, #7A5414 62%, #D8A848 100%)`
- PLAY rim: `linear-gradient(180deg, #FFF0B8 0%, #E0A93A 45%, #8A5C12 100%)`; PLAY face: `linear-gradient(180deg, #FDE07A 0%, #F0BE5A 40%, #C98C1C 100%)`, label `#1A1204`
- Gold text (end card wordmark): `linear-gradient(180deg, #FFF7D6 0%, #FCD85C 48%, #C98A1A 100%)` clipped to text
- Splash tagline cream: `#FFE2A2` with `0 0 22px rgba(240,190,90,.3)`
- Mashrabiya door: lattice fill `#2A1E0B`, edge bronze `#8A5F14`, door glow `#5A3D12 → #120D06`

### Falcon season theme (proposed; overrides the accent set only)
`accent #5CC4DC`, `accent-hi #9FE6F4`, `accent-mid #3FA7C2`, `accent-deep #2A8FA8`, `on-accent #04141A`; `line/line-strong/wash/glow` = `rgba(92,196,220,…)` / glow `rgba(159,230,244,.35)`. Night Falcon pass palette in the reel: `#0E3440`, `#9FE6F4`.

### Text
| Token | Hex | Role |
|---|---|---|
| `text` | `#FFFFFF` | Titles, numerals, body on dark |
| `text-muted` | `#C8D0D8` | Secondary copy, inactive tabs |
| `text-dim` | `#A8B0B8` | Hints, units, disabled |
| `steel-hi` | `#D6DCE4` | Steel gradient light end (fill only) |
| `steel-lo` | `#78828E` | Steel gradient dark end (fill only) |

### Status
| Token | Hex | Role |
|---|---|---|
| `ok` | `#5ED096` | Gain, success, completed |
| `bad` | `#FF7868` | Error, loss, rank drop |
| `bad-soft` | `#FA968C` | Soft loss captions |
| `info` | `#78DCEC` | Friendly / held states |
| badge dot | `#D8473B` | Red notification dot |

Always pair status colour with a word or icon (and +/− on deltas).

### Rarity (colour + shape, never colour alone)
| Rarity | Token hex | Seal shape | Card set (`--r1 / --r2 / --r3 / --rb`) |
|---|---|---|---|
| Common | `#A8B0B8` | circle | `#6B747E / #2B3036 / #121417 / #D1D7DE` |
| Uncommon (reward-only) | `#6EC864` | circle | `#3F8F37 / #1A3A17 / #0B160A / #93E785` |
| Rare | `#4696EB` | diamond | `#2F6FC4 / #13305E / #08142A / #79BDFF` |
| Epic | `#B06CEC` | hexagon | `#7C44C4 / #331A5C / #150A27 / #D6A3FF` |
| Legendary | `#F58C28` | octagon | `#C4661D / #55260A / #220E03 / #FFBA66` |
| Royal (top) | `#FCD85C` | crown | `#C9951C / #574011 / #221804 / #FFE27A` |

Rarity card: `radial-gradient(125% 78% at 50% 112%, r1 0%, r2 50%, r3 90%)`, inset 1.5px border in `rb` at 50%, 7px `rb` bar on the bottom edge, 30% top-left sheen. "Apex / Fortnite style … no rays, no stripes."

### Rank colours (from Rank-Master `RANKC` and the rank card sets `rk0–rk5`)
| Rank | Meaning | Emblem colour | Card set (`r1 / r2 / r3 / rb`) |
|---|---|---|---|
| Salik | The Seeker | `#B8C0C8` silver/steel | `#7D8792 / #2F343A / #131518 / #E3E8EE` |
| Saqr | The Falcon | `#C98B52` bronze | `#A8683A / #4A2B14 / #1C1008 / #F0B47C` |
| Fursan | The Knights | `#4F8FE8` blue | `#3567C0 / #15295A / #081228 / #8FBCFF` |
| Ameer | The Prince | `#9D6BE8` violet | `#7246C0 / #2E1A58 / #130A26 / #D2ACFF` |
| Malik | The King | `#E0605A` crimson | `#B03A40 / #4D1519 / #1F080A / #FF9A8F` |
| Sultan X | The Sultan | `#F2C24E` gold | `#C99418 / #574011 / #221804 / #FFD966` |

---

## 2. Typography

| | EN (Latin) | AR |
|---|---|---|
| Family | **Rajdhani** (Google Fonts) 500 / 600 / 700 | **Cairo** 500 / 600 / 700 (UI 2 canvases, newest). DS master still says Tajawal 400/500/700 — flag. |
| Stack | `'Rajdhani','Cairo',sans-serif` (display and body share it) | same; in RTL all letter-spacing → 0 so Arabic letters stay joined |

Rules: titles, labels, tabs and buttons **UPPERCASE** with wide tracking; body sentence case; second person, present tense, short; real numbers with thousands separators and signs (`+1,250 XP`, `−35 RP`); no emoji. In RTL: mirror layout and directional icons only; logo, art, video, rank emblems never flip; numbers stay Western digits, LTR.

Game type scale (1920×1080 canvas, min 25px anywhere):

| Style | Size / line | Weight | Tracking | Use |
|---|---|---|---|---|
| hero | 112 / 1.0 | 700 | .04em | Tier-up, rank, level number |
| numeral | 64 / 1.0 | 700 | .04em | Rewards, balances |
| h1 | 52 / 1.1 | 700 | .08em, UPPER | Screen title |
| h2 | 36 / 1.15 | 700 | .06em | Panel/popup title |
| button | 30 / 1.1 | 700 | .06em, UPPER | CTA, chips |
| tab | 28 / 1.1 | 700 | .10em, UPPER | Tabs |
| label | 25 / 1.15 | 700 | .14em, UPPER, gold | Section label |
| body | 25 / 1.15–1.25 | 500 | 0 | Body, sub-lines |
| kicker (premium) | 25 | 700 | .24em, UPPER, gold, with ◆ rules | Over a premium title |
| premium title | 64 / 1.05 | 700 | .10em, UPPER | Dialog title |
| PLAY | 76 | 700 | .06em | Main play button |
| splash tagline | 36 | 700 | .62em, UPPER, `#FFE2A2` | "ROYAL DRIFT" |
| store screenshot caption | 88 / 1.0 | 700 | .04em, UPPER | Marketing captions |
| end-card wordmark | 150 | 700 | .08em, gold gradient text | Reel sign-off |

Suggested web scale (≈0.55–0.65 of game px; web body minimum 16px): hero `clamp(48px, 7vw, 104px)`, h1 `clamp(32px, 3.6vw, 52px)`, h2 `clamp(24px, 2.4vw, 34px)`, button 18px/700/.06em, label 14–15px/700/.14em, body 17–18px/500/1.5.

---

## 3. Shapes and motifs

**Corners: soft-rounded and small, not chamfered.** Radii: xs 3px (badges/tags), sm 4px (tiles, inputs), md 6px (buttons, tabs, panels), lg 8px (popups), xl 9px (large cards), pill 28px (currency chips, meters, progress bars). The only angular forms are deliberate ornaments: rank-emblem hexagons (art), rarity seals (clip-path diamond/hex/octagon/crown), the slanted gold band of the Match Found wipe, and diamond ◆ dots.

**Borders:** 1px gold at 32% (`line`), 80% (`line-strong`) for the one selected item; 1px white 14% on flat glass. Approved look = flat dark glass with **no** gold rim except on lead items (Garage/Store/Battle Pass tiles: 1px metal rim; PLAY: 3px metal rim with bevel).

**Premium frame (APP-03/05, 2026-11-24):** dark glass panel with quiet edge; a gold top hairline (64% width, `transparent → accent-hi → transparent`); **four L-shaped gold corner brackets** (44px, 2px, following the 8px corner radius); a medallion (140px gradient-gold-rim core, static inner ring, dotted tick ring `stroke-dasharray: 2.5 9.5`, breathing halo 30–40%); kicker with diamond rules; a rule under the title with a centre ◆.

**Glows and light:** every glow/pulse is capped at 30–40% (`accent-glow .35`, `shadow-glow 0 0 40px rgba(252,216,92,.28)`). Light sweeps are a soft diagonal band (`rgba(255,236,180,.42)`, rotated 18°) or a top-edge glint. Hero stages: warm key light from above `radial-gradient(ellipse 40% 62% at 50% -4%, rgba(255,232,190,.30), transparent 72%)`, faint gold floor bounce, inner vignette, polished-floor reflection ~22%.

**Gradients:** vertical panel (`surface-hi → surface-lo`), vertical CTA (`accent-hi → accent-deep`) with a top light catch, horizontal progress bar (`accent-deep → accent-hi`, glowing head `0 0 14px accent-glow`), centred gold hairline rule (`transparent → accent-mid → transparent`).

**Patterns / cultural motifs:**
- **Mashrabiya lattice**: 16-point star polygon (outer r 40, inner r 21) on a 120px cell, linked by straight and diagonal struts, gold `#F0BE5A` stroke 6 over `#2A1E0B`, `#FCD85C` centre dot. Saved as SVG (see §5).
- **8-point star (two overlapping squares, one rotated 45°)**: splash tagline ornament (outline) and the door seal (filled, in a double ring).
- **Diamond tiles at 48px pitch**: DS cover and `sx-motif` (22px squares rotated 45°, `accent-mid` at 55%, one key diamond in `accent-hi`).
- **◆ diamond rules** flanking kickers ("◆ UNDER MAINTENANCE ◆").
- Scenery *(observed)*: dusk desert plaza with marble floor and a gold-inlaid circle, lanterns, palms, rocky mountains (lobby); night desert canyon road with dust and smoke (key art); garage hall; golden dunes (daily reward). Cultural cues: falcon, calligraphy cosmetics, camel/ghutra avatar art, UAE-style number plates (786, 0007).

**Icons:** single-colour line glyphs, 24×24 viewBox, stroke 1.7, round caps and joins, in `accent` or `text`; 36px default (64/96 large). Directional icons flip in RTL. Currency (Royal Coin RC = silver coin, Royal Gold RG = gold coin) and item art are rendered images, not icons. Store item icons sit in rarity-lit medallions (dark enamel coin, 2px rarity ring, top light catch, 30% rarity halo).

**Buttons:**
- Primary CTA (one per screen): `linear-gradient(180deg, accent-hi, accent-deep)`, label `on-accent` `#1A1204`, 700 UPPER .06em, min-height 72 (game), radius 6, `0 6px 18px rgba(0,0,0,.5)`. AAA/premium adds `linear-gradient(180deg, rgba(255,255,255,.20), transparent 46%)` overlay + `inset 0 1px 0 rgba(255,255,255,.5), inset 0 -3px 0 rgba(0,0,0,.18)` + soft 22% gold glow; a shine sweep (every 5s on dialogs).
- Secondary (ghost): `surface-glass` or flat glass, 1px `line-strong` (DS) or no border (AAA), white label. Never two CTAs side by side.
- Disabled: 45% opacity, no motion. Press: scale .96 in 100ms.
- Tabs: active = gold gradient with `on-accent` text; inactive = glass + `line` border + `text-muted`. Travelling gold indicator.

**Panels/cards:** flat dark glass, radius 6–8; selected = `line-strong` + `shadow-panel 0 12px 40px rgba(0,0,0,.5)`. Image tiles: art full-bleed with a dark side/bottom gradient (`rgba(18,16,13,.92) → 0`), white UPPER title + gold UPPER sub-line. Toasts: `surface-lo`, 1px `line-strong`, radius 6, no buttons.

---

## 4. Rank badges

**Format: raster PNG, not SVG.** Each is a 320×320 transparent PNG uploaded to the Progression & Profile canvas asset store and referenced as `/_blob/<id>` (Rank-Master `RIMG` array). No inline SVG version exists, so no `.svg` files could be copied; the PNGs were saved instead. Asset Board lists all six as "Done / Keep".

Shared form *(observed)*: hexagonal metal shield, circular medallion in the centre, a chevron "stand" bracket below, small glowing studs at the corners; colour lives in the trim glow and the medallion symbol.

| Rank | RXP to reach | Sub-tiers | Emblem *(observed)* | Colour | Asset id (Progression canvas) | Saved |
|---|---|---|---|---|---|---|
| Salik | 0 (start) | 1 | Brushed steel; compass rose over a road | `#B8C0C8` | `7c97227b945de421fab3fc78898b7169` | `rank-badges\salik.png` |
| Saqr | 200 | I–III | Steel + bronze trim; gold falcon with spread wings | `#C98B52` | `0e4eee3e6ba851a8961abc30d6b82393` | `rank-badges\saqr.png` |
| Fursan | 1,700 | I–III | Dark steel, electric-blue glow; horse head, crossed lances, wings | `#4F8FE8` | `955b098033910b9b8b9a1f5853628505` | `rank-badges\fursan.png` |
| Ameer | 3,950 | I–III | Steel, violet glow; crowned shield | `#9D6BE8` | `233315228e5fd7801cc5318e31da09c1` | `rank-badges\ameer.png` |
| Malik | 6,950 | I–III | Crimson enamel + gold; crown over a throne | `#E0605A` | `22d6f11ea12ec7f2aff3cb200094bf78` | `rank-badges\malik.png` |
| Sultan X | 12,950 | 1 | Full gold; crown over a large X of crossed blades | `#F2C24E` | `be3ca142ae020733f1b144be2b0c0e32` | `rank-badges\sultan-x.png` |

Rank rewards (first time reached): Saqr Wing Name Frame (NFR-013), Fursan Crest Plate Deco (PDC-010, art missing), Ameer's Royal Seal Stamp (STP-007, art missing), Malik Crown Photo Frame (PFR-017), "Sultan X" Player Title (TTL-013). Emblems are never mirrored in RTL.

---

## 5. Logo, motifs, key art and car renders

**No SVG logo exists in any artifact.** The DS README says: "No logo is included here; set 'Sultan X' in h1 until the real mark is supplied." The canvases use a raster PNG:

| Asset | Format | Where | Saved locally |
|---|---|---|---|
| Logo "SULTAN X — ROYAL DRIFT" (chrome/silver italic wide caps, gold stroke inside the X, "ROYAL DRIFT" spaced between gold rules) | PNG 938×221, transparent | Core & Lobby `/_blob/64c8d982e8d6c63466bc6a27c3896180` (same file as Store listing `/_blob/a499859967faaef5e1f881296f9bc9bd`) | `logo\sultan-x-royal-drift-logo.png` |
| X mark (cut from the logo PNG for icons) | PNG 239×160 | Store listing `/_blob/464fc39a0452808ace7aaaf4b2725b55` | `logo\sultan-x-x-mark.png` |
| Key art: dark supercar drifting on a night desert canyon road | JPG 1920×1080 | Store listing `/_blob/f538f02ed2979f5a88d8ef0f85ec47a1` (= Core & Lobby `1d46ddcef9a2128942aaf70c02ac869d`) | `hero-art\key-art-store.jpg` |
| Splash key art still (warm start) | WebP 1920×1080 | Core & Lobby `/_blob/30c1708bc0103708051770218797e5f3` | `hero-art\splash-key-art-still.webp` |
| Splash poster frame | WebP | Core & Lobby `/_blob/018068dbbc84da821728bb25119ec1a0` | not downloaded |
| Splash intro video (cold start) | MP4 1.2 MB | Core & Lobby `/_blob/494a71b010d408476f8cf58962b63eda` | not downloaded |
| Store screenshot backgrounds | images | Store listing `/_blob/9a4474d34991531cc39a3e1d2b457885`, `/_blob/8fd02099f1751518b19a1c20ca0d3ba4`, `/_blob/8408f0f88fb1e03e18127fa7bee238c3` | not downloaded |
| Season-end background | image | Progression `/_blob/c504499c398693dd52a8e3fe7f958afd` | not downloaded |
| Car renders, 16 = 4 bodies × 4 skins (01 Desert Stallion, 02 City Ghost, 03 Falcon GT, 04 Dune Beast; Night Specter / Royal Cruiser / Sultan's Chariot reuse them TEMP) | WebP 1200×600, transparent | Published files `project/assets/cars/car-0{1-4}-{1-4}.webp` in every UI 2 canvas | `hero-art\cars\car-01-1…car-04-1.webp` (skin 1 of each) |
| Currency coins RC / RG | PNG | `project/assets/royal-coin.png`, `royal-gold.png` | `hero-art\currency\` |

`/_blob/` ids resolve only inside their own artifact (e.g. `https://claude.ai/artifact/3mKSrDGn3kc3a133KsKmPD` + `/_blob/<id>`); they are not public URLs.

Motif SVGs (rebuilt verbatim from source code, saved in `motifs\`): `mashrabiya-tile.svg`, `mashrabiya-pattern.svg` (Doors film `DOORS.lattice`), `door-seal.svg` (Doors film), `eight-point-star.svg` (splash tagline ornament), `cover-diamond-tiles.svg` (DS cover), `rarity-seals.svg` (DS seal clip-paths).

**Rights check before web use:** `art-promo.png` (Drift Duel tile) and `lobby-ref-v1.png` show recognisable real-brand cars (Toyota, Nissan GT-R, Ford Shelby, BMW, Dodge); `garage-plate.png` and several in-game bodies closely resemble real models. Do not use these on the site; confirm the key-art car and the in-game renders are cleared for marketing.

---

## 6. Motion

Tokens (DS, 2026-11-18):

| Token | Value | Use |
|---|---|---|
| `dur-tap` | 100ms | Press: scale .96 and back |
| `dur-quick` | 180ms | All exits, tab swaps (~70% of enter) |
| `dur-base` | 260ms | Toasts, small panels, list items |
| `dur-pop` | 280ms | Popups, reward pops (with `ease-pop`) |
| `dur-screen` | 360ms | Screen change, large travel |
| `dur-hero` | 700ms | Hero steps only (Match Found, rank-up) |
| `dur-stagger` | 35ms | Between list items, first 8 only |
| `ease-enter` | `cubic-bezier(.2,0,0,1)` | Entering / settling |
| `ease-exit` | `cubic-bezier(.4,0,1,1)` | Leaving |
| `ease-pop` | `cubic-bezier(.34,1.4,.64,1)` | One small overshoot |
| `ease-wipe` | `cubic-bezier(.65,0,.35,1)` | Full-screen wipes |

Principles: enter decelerates, exit accelerates and is shorter; only what changes moves; transform and opacity only; screen changes finish within 400ms; no looping motion on idle screens (Store is the approved exception); glows never exceed 30–40%; reduced motion = fades only.

Reusable patterns for the site:
- **Royal Mashrabiya Doors** (premium screens: Store, Garage, Battle Pass, Plate Auction): two gold lattice doors slide in from left and right and close with a heavy settle **0.28s ease-in**; hold **0.12s** while an 8-point seal pops in (scale .4 → 1, rotate −45° → 0) and a light band sweeps across; open **0.30s expo-out**. Total **0.70s**, input locked, screen swap at 0.34s, the new screen settles from 1.035 → 1. Good as a page-transition or hero reveal, used once.
- **Splash brand sting:** logo fades in from scale 1.12 and blur 14px over 2.6s `cubic-bezier(.16,1,.3,1)` (delay .4s); gold rules draw out from the centre (1.4s at 1.8s); tagline tracking tightens 1.3em → .62em (2.2s at 2s); one masked shine across the logo (2.7s at 7.7s); wispy exhaust smoke.
- **Match Found wipe:** slanted gold band sweeps across in 700ms `ease-wipe` (layer slides and skews, content counter-moves).
- **Lists/grids:** rise 16px + fade, 35ms apart. **Popup:** scrim to 70%, panel .92 → 1 with `ease-pop`. **Toast:** drops 24px, holds 3s. **Premium dialog:** panel rises 24px, hairline and corner brackets draw (420–640ms), medallion pops, text staggers 40ms.
- **Light sweep:** one soft band over a card, 700ms `ease-wipe`, 35%. **Count-ups:** odometer-style rolling digits; currency chip pops to 1.08 once.

---

## 7. Store-listing and marketing copy

The Store listing artifact has **no short description, long description, keyword set or Arabic copy**; the GDD has no store-listing copy yet (canvas note). What exists:

Screenshot captions (01–03 are GTM pillar lines "word for word"):
1. **"The ladder money can't buy"** + chip **"No pay-to-win"** — Drift Duel, ranked 1v1, live HUD (angle, speed, drift score)
2. **"A garage that's real"** — a themed car with its full kit on the 3D turntable
3. **"Made of our culture"** — Lobby: falcon and calligraphy cosmetics, plates like 786 and 0007
4. [TBD caption] — Drift Club · Car Grab: a crowd racing to a spawning Sultan's Chariot
5. [TBD caption] — Plate auction: a 1-of-1 seasonal plate, e.g. 0007
6. [TBD caption] — Elimination: 5 cars, a drift chain, live placement

Other on-brand lines found in the UI:
- Tagline: **"Royal Drift"** (splash). Arabic tagline waits on brand copy (UIX-309).
- "The Store is not pay-to-win. Everything here is cosmetic. Nothing you can buy makes you faster, ranks you up or earns you RXP or LXP." (v4 sheet, Store)
- "Never miss what's yours" (notification opt-in)
- Rank ladder: Salik "The Seeker" → Saqr "The Falcon" → Fursan "The Knights" → Ameer "The Prince" → Malik "The King" → Sultan X "The Sultan"
- Modes: Drift Duel, Elimination, Drift Club (Car Grab); post-launch Royal Chase, Dune Hill Climb. Season 2 pass: "Night Falcon: The Hunt After Dark" (Feb 2027).
- Store specs: icon 1024×1024 master, Play feature graphic 1024×500, screenshots 1920×1080 landscape; Arabic-UI screenshots after the RTL pass (Tracker Sr 22).

---

## 8. Ready-to-use CSS tokens (web)

```css
@import url('https://fonts.googleapis.com/css2?family=Rajdhani:wght@500;600;700&family=Cairo:wght@500;600;700&display=swap');

:root {
  color-scheme: dark;

  /* Grounds */
  --sx-bg-void: #07090b;
  --sx-bg-night: #101216;
  --sx-bg-warm: #16130e;
  --sx-bg-warm-deep: #0e0c09;
  --sx-bg-lobby: #14110c;

  /* Surfaces */
  --sx-surface-hi: #2e2e32;
  --sx-surface-lo: #161619;
  --sx-surface-glass: rgba(255,255,255,.05);
  --sx-glass-top: rgba(32,32,34,.94);
  --sx-glass-bottom: rgba(24,24,26,.94);
  --sx-line-soft: rgba(255,255,255,.14);

  /* Gold (Royal) */
  --sx-accent: #f0be5a;
  --sx-accent-hi: #fcd85c;
  --sx-accent-mid: #deaa46;
  --sx-accent-deep: #d0961c;   /* never text */
  --sx-on-accent: #1a1204;
  --sx-line: rgba(240,190,90,.32);
  --sx-line-strong: rgba(240,190,90,.8);
  --sx-accent-wash: rgba(240,190,90,.14);
  --sx-accent-glow: rgba(252,216,92,.35);
  --sx-cream: #ffe2a2;

  /* Text */
  --sx-text: #ffffff;
  --sx-text-muted: #c8d0d8;
  --sx-text-dim: #a8b0b8;
  --sx-steel-hi: #d6dce4;
  --sx-steel-lo: #78828e;

  /* Status */
  --sx-ok: #5ed096;
  --sx-bad: #ff7868;
  --sx-bad-soft: #fa968c;
  --sx-info: #78dcec;
  --sx-dot: #d8473b;

  /* Rarity */
  --sx-rarity-common: #a8b0b8;
  --sx-rarity-uncommon: #6ec864;
  --sx-rarity-rare: #4696eb;
  --sx-rarity-epic: #b06cec;
  --sx-rarity-legendary: #f58c28;
  --sx-rarity-royal: #fcd85c;

  /* Ranks */
  --sx-rank-salik: #b8c0c8;
  --sx-rank-saqr: #c98b52;
  --sx-rank-fursan: #4f8fe8;
  --sx-rank-ameer: #9d6be8;
  --sx-rank-malik: #e0605a;
  --sx-rank-sultanx: #f2c24e;

  /* Gradients */
  --sx-grad-ground: radial-gradient(1200px 700px at 70% -10%, var(--sx-accent-wash), transparent 60%), linear-gradient(180deg, var(--sx-bg-night), var(--sx-bg-void));
  --sx-grad-warm: radial-gradient(1100px 640px at 50% 38%, var(--sx-accent-wash), transparent 65%), linear-gradient(180deg, var(--sx-bg-warm), var(--sx-bg-warm-deep));
  --sx-grad-panel: linear-gradient(180deg, var(--sx-surface-hi), var(--sx-surface-lo));
  --sx-grad-glass: linear-gradient(180deg, var(--sx-glass-top), var(--sx-glass-bottom));
  --sx-grad-cta: linear-gradient(180deg, rgba(255,255,255,.20), rgba(255,255,255,0) 46%), linear-gradient(180deg, var(--sx-accent-hi), var(--sx-accent-deep));
  --sx-grad-gold-rim: linear-gradient(180deg, #f7d98a 0%, #c99434 38%, #7a5414 62%, #d8a848 100%);
  --sx-grad-play-rim: linear-gradient(180deg, #fff0b8 0%, #e0a93a 45%, #8a5c12 100%);
  --sx-grad-play-face: linear-gradient(180deg, #fde07a 0%, #f0be5a 40%, #c98c1c 100%);
  --sx-grad-gold-text: linear-gradient(180deg, #fff7d6 0%, #fcd85c 48%, #c98a1a 100%);
  --sx-grad-rule: linear-gradient(90deg, transparent, var(--sx-accent-mid) 50%, transparent);
  --sx-grad-bar: linear-gradient(90deg, var(--sx-accent-deep), var(--sx-accent-hi));
  --sx-key-light: radial-gradient(ellipse 40% 62% at 50% -4%, rgba(255,232,190,.30), transparent 72%);

  /* Type */
  --sx-font: 'Rajdhani', 'Cairo', system-ui, sans-serif;
  --sx-font-ar: 'Cairo', 'Rajdhani', system-ui, sans-serif;
  --sx-fs-hero: clamp(48px, 7vw, 104px);
  --sx-fs-h1: clamp(32px, 3.6vw, 52px);
  --sx-fs-h2: clamp(24px, 2.4vw, 34px);
  --sx-fs-button: 18px;
  --sx-fs-label: 15px;
  --sx-fs-body: 18px;
  --sx-track-hero: .04em;
  --sx-track-h1: .08em;
  --sx-track-h2: .06em;
  --sx-track-button: .06em;
  --sx-track-tab: .10em;
  --sx-track-label: .14em;
  --sx-track-kicker: .24em;

  /* Spacing (DS steps) */
  --sx-space-1: 8px;
  --sx-space-2: 12px;
  --sx-space-3: 16px;
  --sx-space-4: 24px;
  --sx-space-5: 32px;
  --sx-space-6: 48px;

  /* Radius */
  --sx-radius-xs: 3px;
  --sx-radius-sm: 4px;
  --sx-radius-md: 6px;
  --sx-radius-lg: 8px;
  --sx-radius-xl: 9px;
  --sx-radius-pill: 28px;

  /* Shadow and light (cap glows at 30-40%) */
  --sx-shadow-panel: 0 12px 40px rgba(0,0,0,.5);
  --sx-shadow-cta: 0 6px 18px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.5), inset 0 -3px 0 rgba(0,0,0,.18);
  --sx-shadow-glass: 0 4px 10px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.06);
  --sx-shadow-glow: 0 0 40px rgba(252,216,92,.28);

  /* Motion */
  --sx-dur-tap: 100ms;
  --sx-dur-quick: 180ms;
  --sx-dur-base: 260ms;
  --sx-dur-pop: 280ms;
  --sx-dur-screen: 360ms;
  --sx-dur-hero: 700ms;
  --sx-dur-stagger: 35ms;
  --sx-ease-enter: cubic-bezier(.2,0,0,1);
  --sx-ease-exit: cubic-bezier(.4,0,1,1);
  --sx-ease-pop: cubic-bezier(.34,1.4,.64,1);
  --sx-ease-wipe: cubic-bezier(.65,0,.35,1);
  --sx-ease-door-open: cubic-bezier(.16,1,.3,1); /* expo-out approximation */
}

/* Falcon season theme: swaps the accent set only */
[data-theme="falcon"] {
  --sx-accent: #5cc4dc; --sx-accent-hi: #9fe6f4; --sx-accent-mid: #3fa7c2; --sx-accent-deep: #2a8fa8; --sx-on-accent: #04141a;
  --sx-line: rgba(92,196,220,.32); --sx-line-strong: rgba(92,196,220,.8);
  --sx-accent-wash: rgba(92,196,220,.14); --sx-accent-glow: rgba(159,230,244,.35);
  --sx-shadow-glow: 0 0 40px rgba(159,230,244,.28);
}

[dir="rtl"] { font-family: var(--sx-font-ar); }
[dir="rtl"], [dir="rtl"] * { letter-spacing: 0 !important; }

@media (prefers-reduced-motion: reduce) {
  :root { --sx-dur-screen: 200ms; --sx-dur-hero: 200ms; }
}
```

The game is dark-only; there is no light theme to mirror. `--sx-ease-door-open` is an approximation: the Doors film uses its own expo-out function, not a cubic-bezier.

---

## 9. Missing — for Smit (art)

1. **Vector logo** (SVG/AI) and a high-resolution master; only a 938×221 PNG exists. The store-listing note says final icons need it.
2. **Arabic logo lockup and the Arabic tagline** (UIX-309 is open).
3. **App icon**: missing on the Asset Board ("gold CSS square with an X now"); the three store options are drafts made from the cropped PNG X mark.
4. **Rank emblems at high resolution or as vectors** (current 320×320 PNG).
5. **Hero/key art for the web**: high-res and portrait/mobile crops of the night-canyon key art; a clean car-free background plate; the Night Falcon season art.
6. **Real gameplay screenshots and video**: every store screenshot is a `[SCREENSHOT]` placeholder; 04–06 captions are TBD.
7. **Cleared car renders** at high resolution (current 1200×600 WebP; three bodies reuse others as TEMP), with confirmation they do not copy real brands.
8. **An approved brand pattern file**: the mashrabiya lattice and 8-point seal exist only as code inside a motion study.
9. **Other brand items**: watermark (named in copy, not drawn), Sultan X Cup emblem, favicon and social/OG images, press-kit art.
10. **Design-system decision**: Cairo or Tajawal for Arabic (the screens use Cairo; the DS still says Tajawal).
