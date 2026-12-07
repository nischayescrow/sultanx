# Sultan X: Royal Drift website: Step 1 plan

Date: 2026-11-26 · Brief: `docs/research/Handoff_Nishchay_Website_2026-11-26.md` (Ashish)
Research behind this plan: `docs/research/gdd-facts.md` (GDD facts, with sources) and `docs/research/visual-system.md` (palette, fonts and motifs from the game's UI canvases).

Status: **waiting for review.** No site code has been written yet.

---

## 1. What the reference sites taught us

| Site | What we take | What we leave |
|---|---|---|
| **Valorant** | One loud call to action in the hero. Huge uppercase display type. "The Latest" news strip right under the hero. Bold full-width colour blocks per section. | The red/off-white palette and character-led art. |
| **Scarfall** | Regional pride as the hook ("Made in Bharat" becomes "Made of our culture"). Store badges inside the hero. News as big image cards with a date. | The busy 3D logo treatment. |
| **Rockstar** | Translucent sticky header. Full-bleed key art per section. Card carousels with pill buttons. A calm, premium pace. | The multi-game portal structure. |

**Result:** a dark, cinematic one-pager. Night-desert key art fills the screen, gold is the only accent colour, and each section opens with one strong headline and image. It borrows Valorant's energy, Rockstar's polish and Scarfall's regional pride.

---

## 2. Look and feel (from the game, not invented)

- **Palette:** taken from the canonical Sultan X Design System.
  - **Grounds:** void `#07090B`, night `#101216`, warm `#16130E`.
  - **Panels:** flat dark glass.
  - **Gold:** `#F0BE5A`, hi `#FCD85C`, deep `#D0961C`. Text on gold is `#1A1204`.
  - **Text:** `#FFFFFF`, `#C8D0D8`, `#A8B0B8`.
  - **Rank colours:** Salik `#B8C0C8`, Saqr `#C98B52`, Fursan `#4F8FE8`, Ameer `#9D6BE8`, Malik `#E0605A`, Sultan X `#F2C24E`.
- **Type:**
  - **English:** Rajdhani 600/700, uppercase titles with wide letter-spacing.
  - **Arabic:** Cairo. The GDD UI rules and the newest screens use Cairo; Tajawal appears only in an older README. Arabic gets no letter-spacing.
  - **Loading:** self-hosted, subset WOFF2 files, so there is no Google Fonts round-trip.
- **Shapes:** small rounded corners (3–9px, pills at 28px), not angled cuts.
  - One gold gradient primary button per view.
  - A gold top hairline and L-shaped corner brackets on premium panels.
  - Glows capped at 30–40%.
- **Motifs:** mashrabiya lattice, 8-point star and ◆ diamond rules. These are rebuilt SVGs, light and CSS-tintable.
- **Motion:** short (100–360ms).
  - Signature move: a light version of the **Royal Mashrabiya Doors** wipe, used once on hero load and on the language switch.
  - Respects `prefers-reduced-motion`.
- **Hero art:** the splash key art (black car drifting on a night desert mountain road) is the hero placeholder until Smit sends finals.

---

## 3. Page sections (the 12 from the brief, with GDD corrections)

| # | Section | Content | Notes from the GDD |
|---|---|---|---|
| 1 | Header | Logo · anchor links · AR/EN toggle · "Pre-register" button | Sticky and translucent. Collapses to a sheet menu on phones. |
| 2 | Hero | Key art full-bleed · logo · tagline · Pre-register CTA · Play/App Store "Coming soon" badges · optional muted video loop | Tagline uses a placeholder until Ashish picks one. |
| 3 | The game | Mobile multiplayer drift for MENA. 3 pillars: **Drift skill · Real-time PvP · Gulf culture & style** | Fairness line uses the GDD wording: *"Cars differ in feel, never in scoring ceiling"* and *"Built, not bought"* (بالجدارة، لا بالشراء). It avoids the brief's "your car never changes your score", which the GDD doesn't say. |
| 4 | Modes | Live at launch: Training · Drift Duel (1v1 ranked) · Elimination (5 Captains, ranked) · Drift Club. "Coming later": Royal Chase · Dune Hill Climb | The GDD calls Drift Club a **"social sandbox"**, not "open-world". Dune Hill Climb is two modes (Mini and Long); the site shows it as one card. |
| 5 | Cars & Garage | Car carousel · full kits (rims, decals, drift trails, underglow) · **new car every Thursday** · GCC number plates in 6 styles, with rare Crown plates won at auction | Renders load from a folder, so swapping means replacing files (see section 6). |
| 6 | Rank ladder | Salik → Saqr → Fursan → Ameer → Malik → Sultan X, with game badge art and meanings (The Seeker … The Sultan) · seasonal ranked · leaderboards | Badges are 320px PNGs from the canvases. Smit should send high-res or vector versions. |
| 7 | Season teaser | Season 1 plus a Ramadan season (art and mood only, no dates) | Season 1 has no name or theme in the GDD yet. Ramadan pass names exist ("Desert Crown", "Night Falcon"); Ashish decides whether to show them. |
| 8 | News | Latest 3–6 published posts in the current language | Loaded from the API after page load, so news never slows the hero. |
| 9 | Community | Social links (Ashish confirms the list) + "join early access" | |
| 10 | Investors & partners | Studio and vision text (no numbers) · partnership types · contact form | |
| 11 | FAQ | Platforms · free to play? · pay-to-win (no) · languages · countries · when (pre-register) · how to get news | The GDD never says "free to play", only "no ads at launch". Ashish must confirm before the FAQ says "free". |
| 12 | Footer | Studio name · Privacy · Terms · email · © year | The GDD names the studio **Zybera Technologies FZC-LLC**. Ashish confirms. |

Also: `/privacy` and `/terms` pages in AR and EN. Ashish or counsel supplies the text; until then they hold placeholders.

---

## 4. Tech choice (recommendation)

**Frontend: Astro (static output) + plain CSS tokens + a few small TypeScript islands**

- Astro ships zero JavaScript by default. That is the easiest way to hold **Lighthouse mobile ≥ 90** and a first view under 2.5s on 4G.
- Built-in i18n routing: **`/` = Arabic (`dir="rtl"`)** and **`/en/` = English**, with `hreflang` alternates and an auto-generated sitemap.
- `astro:assets` turns every render into **AVIF + WebP at responsive sizes**, lazy-loaded below the hero.
- Mirrored RTL comes almost free from CSS logical properties (`margin-inline-start`, etc.), not separate stylesheets.
- The only JavaScript: language toggle (remembers the choice in `localStorage`), mobile menu, car carousel, forms, news loader and analytics.

**Hosting and backend: Cloudflare Pages + Pages Functions + D1 + Turnstile**

- **Separate from the game.** Nothing touches the game's droplet, MongoDB or Redis, so web traffic can't affect the game (brief §5). The NestJS backend runs dev and prod on one droplet, so putting the site there breaks that rule.
- **Fast in MENA.** Cloudflare has edge servers in Dubai, Riyadh, Jeddah, Doha, Kuwait, Muscat, Bahrain and Cairo.
- **Preview URL for every push.** That matches "send Ashish a preview link after each stage" exactly.
- **Turnstile** is Cloudflare's own free captcha. **D1** (SQLite) stores pre-registrations, contacts and news. **R2** stores news images.
- **Admin pages** (`/admin`) sit behind **Cloudflare Access** (free; email one-time code for Ashish and Bilkesh only). No passwords to build or leak.
- All of it is free at our scale.

Alternatives considered:

- **Firebase** (Hosting + Firestore + Functions):
  - **For:** we already have a Firebase project, and news can be edited straight in the console.
  - **Against:** Functions need the paid Blaze plan, CSV export and stats need custom code anyway, and edges are weaker in the Gulf.
  - **Verdict:** a fine second choice.
- **Existing NestJS backend:** rejected, because it shares the game's production droplet.

---

## 5. File structure

```
sultanx-website/
├─ astro.config.mjs        i18n (ar default, en), sitemap, cloudflare adapter
├─ wrangler.toml           D1 / R2 / Turnstile bindings (no secrets in git)
├─ src/
│  ├─ content/copy/ar.json · en.json     ALL page copy; Arabic entries tagged "needs native review"
│  ├─ data/                modes, ranks, faq, socials (no copy inside components)
│  ├─ assets/
│  │  ├─ cars/             ← drop / replace renders here (01-*.webp, 02-*.webp … order by filename)
│  │  ├─ hero/  ranks/  seasons/  logo/
│  ├─ components/          Header, Hero, Game, Modes, Garage, Ranks, Season, News,
│  │                       Community, Investors, Faq, Footer, PreRegisterForm,
│  │                       ContactForm, LangToggle, Turnstile, Analytics
│  ├─ layouts/Base.astro   <head>: SEO, OG/Twitter, hreflang, JSON-LD VideoGame, fonts
│  ├─ pages/
│  │  ├─ index.astro       Arabic (default)
│  │  ├─ en/index.astro    English
│  │  ├─ privacy · terms   (+ en/)
│  │  └─ admin/            news editor, pre-reg stats, CSV export (Access-protected)
│  └─ styles/              tokens.css (from the game), base.css, sections
├─ functions/api/          Cloudflare Pages Functions (the backend)
├─ db/migrations/          D1 SQL migrations (0001_init.sql …)
├─ public/                 robots.txt, favicons, app icons, og-ar.jpg / og-en.jpg, motifs
└─ docs/                   plan, open items, "how to swap renders / post news"
```

**Swapping car renders:** replace or add files in `src/assets/cars/` and push. Cloudflare rebuilds automatically, and no code changes are needed. Caption and name per car live in `src/data/cars.json` and are optional, so a file without an entry still shows.

---

## 6. API endpoints

All responses are JSON. Every form endpoint checks the Turnstile token on the server, validates input, and is rate-limited per IP.

| Method | Path | Body / query | Result |
|---|---|---|---|
| POST | `/api/pre-register` | `email` (req), `country`, `platform` (`android`·`ios`), `lang` (auto), `consent` (bool), `utm_source`, `utm_medium`, `utm_campaign`, `turnstile` | `{ ok: true }`. The same reply comes back whether or not the email already exists (de-duplicated on the server, which also avoids revealing who registered). Success message shown in the chosen language. |
| POST | `/api/contact` | `name`, `company`, `email`, `type` (`investment`·`publishing`·`brand`·`creator`·`other`), `message`, `turnstile` | `{ ok: true }`. Stored in D1 and emailed to Ashish's inbox. |
| GET | `/api/news?lang=ar&limit=6` | | `{ data: [{ id, title, body, image, link, published_at }] }`, published items only, newest first. Edge-cached for 5 minutes. |
| GET | `/api/admin/stats` | | Counts per country, platform and UTM source. |
| GET | `/api/admin/pre-registrations.csv` | | CSV export. |
| GET | `/api/admin/contacts.csv` | | CSV export. |
| GET/POST/PUT/DELETE | `/api/admin/news[/:id]` | `title_en, title_ar, body_en, body_ar, image, link, published_at, is_published` | CRUD for the news editor. |
| POST | `/api/admin/upload` | image file | Uploads to R2 and returns the image URL. |

`/admin/*` and `/api/admin/*` are protected by Cloudflare Access (only the emails Ashish names).

**D1 tables:**

- `pre_registrations`: id, email (unique, lower-case), country, platform, lang, consent, utm_source, utm_medium, utm_campaign, created_at. Nothing else is stored, per brief §5.1.
- `contacts`: id, name, company, email, type, message, created_at.
- `news`: id, title_en, title_ar, body_en, body_ar, image, link, published_at, is_published, updated_at.

**Analytics:** GA4, loaded after first interaction or idle so it doesn't cost Lighthouse points. Events: `pre_register_submit`, `store_badge_click`, `lang_switch`, `investor_form_submit`, `video_play`, `social_click`. UTM tags from the landing URL are kept in `sessionStorage` and sent with the pre-registration.

---

## 7. Build order (stop for review after each)

1. **Plan** (this document).
2. **Page skeleton**: all 12 sections, full EN + AR copy (Arabic marked "needs native review"), RTL mirroring, working language toggle. Placeholder art.
3. **Visual design**: tokens, motifs, hero, car carousel, rank badges, motion, phone-first polish.
4. **Backend**: D1 + Functions for pre-registration, news and the contact form, plus the admin page (news editor, stats, CSV).
5. **SEO, analytics, performance**: meta tags, OG images, JSON-LD, sitemap/robots, GA4 events, Lighthouse pass.
6. **Deploy** to a Cloudflare Pages preview URL. Nothing goes live without Ashish's OK.

Git: work in `E:\Nischay Work\SultanXWebsite` and push to `main` of `github.com/nischayescrow/sultanx-website` (private) as each step is approved. Raw art handed over from the canvases sits in `_incoming/` (gitignored) until it is placed in `src/assets/`.

---

## 8. Open items

### For Nishchay (needed to continue)

1. **Backend and hosting:** Cloudflare (recommended), or Firebase?
2. **Cloudflare account:** is there one? You'd create it and connect the GitHub repo yourself; I can't create accounts.
3. **Placeholder art:** OK to use the canvas art (splash key art, 4 car renders, logo PNG, rank badge PNGs) on the **preview only**?
4. **Missing docs:** the brief names `claude/GDD_Handoff.md` and `claude/Handoff_Kanak_Onboarding_2026-10-31.md` from the Claude project. I don't have them, so I worked from the GDD itself. Send them if they add anything.

### For Ashish (can be answered while we build; placeholders until then)

- Tagline ("Rule the drift." / "Drift like a Sultan." / "Skill is the only crown."), domain, social links, investor inbox, hero render.
- Footer studio name: is **Zybera Technologies FZC-LLC** right?
- **Free to play:** the GDD implies it but never says it. OK to say "Free to play" on the site?
- **Creator code field:** the brief asks for it, but the GDD lists *creator code* among **removed features**. I suggest dropping the field.
- **Pre-registration milestone rewards (100k / 250k):** these are user targets, so I'm keeping them off the site unless Ashish says otherwise.
- **Privacy and age (SX-079):** the GDD's in-game stance is "no email", and the counsel review is open. The email form needs the Privacy Policy and consent wording before go-live. Target audience starts at 13.
- **Arabic terms missing in the GDD:**
  - **Mode names:** there is no Arabic for Drift Club, Royal Chase or Dune Hill Climb, and Drift Duel has two forms.
  - **Game name:** "Sultan X: Royal Drift" has no Arabic. In-game Arabic keeps "Sultan X" in Latin letters.
  - **Captain:** قبطان is inferred from قبطان مبتدئ. Older strings use سائق (driver).
  - **Sultan X rank:** سلطان vs سلطان إكس.
  - **Other words:** "Drift" is spelled three ways, and there is no Arabic for "Pre-register" or "Coming soon".

  I'll draft them all, marked for native review.
- **Rights:** some current car bodies resemble real models (e.g. car-01). Before go-live, Smit confirms the renders are cleared and sends high-res transparent PNGs.
- **Art still needed from Smit:**
  - Vector or high-res logo, plus an Arabic logo lockup.
  - High-res rank emblems.
  - Hero key art with mobile crops.
  - Gameplay clip (Maulik).
  - Favicon and app icon.
  - 1200×630 share images in AR and EN.
