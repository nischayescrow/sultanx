# Handoff: Nishchay — Sultan X website (2026-11-26)

Owner: Ashish (approves content, design and every release). Builder: Nishchay in Claude Code (Opus 5.5).
Newer dated `Decision_*` / `Handoff_*` docs win over this one.

---

## 1. How to start in Claude Code

1. Open a new empty repo `sultanx-website` (not inside the game repo or `driftgame`).
2. Model: **Opus 5.5** (`/model`).
3. Paste section 8 (the prompt) as your first message.
4. Claude Code must **plan first** (sections, file structure, backend endpoints) and show it to you before it writes code.
5. Build in this order: page skeleton (EN + AR) → visuals → pre-registration → news → investor form → SEO/analytics → deploy.
6. Send Ashish a preview link after each stage. **Nothing goes live without Ashish's OK.**

---

## 2. Goal

One page that does three jobs:
1. **Players:** create excitement and collect pre-registrations / wishlists.
2. **Investors and partners:** show a serious studio and a big MENA vision, with a contact form.
3. **Community:** show news and updates, and link to the socials.

---

## 3. Hard rules

- **Single page**, anchor navigation. Mobile-first (most MENA visitors are on phones).
- **Arabic + English.** Arabic is the main language. Language toggle in the header; Arabic = `dir="rtl"`, full mirrored layout. Remember the choice (localStorage). Separate URLs for SEO: `/` (AR) and `/en`, or `?lang=en`, with `hreflang`.
- **Fonts = the game's fonts:** Rajdhani (English), Cairo / Tajawal (Arabic).
- **Game terms:** a player is a **"Captain"** (never "driver"). Currencies: **Royal Coins** / **Royal Gold**. Ranks: Salik · Saqr · Fursan · Ameer · Malik · Sultan X. Use the fixed Arabic terms from the GDD Localization doc.
- **Never publish:** prices, revenue, user targets, business plan, burn, funding, launch dates. Write "Coming soon" / "Pre-register now". (Launch dates are internal estimates.)
- **No feature that isn't in the GDD.** If unsure, ask Ashish.
- **Arabic copy** is drafted by Claude, then checked by a native speaker before going live.
- **Fast:** Lighthouse mobile ≥ 90, first view under 2.5 s on 4G. Images as WebP/AVIF, responsive sizes, lazy-load below the hero.

---

## 4. Page sections (top to bottom)

| # | Section | Content |
|---|---|---|
| 1 | **Header** | Logo · anchor links · AR/EN toggle · "Pre-register" button |
| 2 | **Hero** | Hero car render full-bleed · game name "Sultan X: Royal Drift" · tagline · Pre-register CTA · Google Play / App Store badges ("Coming soon") · optional short gameplay loop video (muted, autoplay, poster image) |
| 3 | **The game** | Mobile multiplayer drift for MENA. **Skill only: your car never changes your score, no pay-to-win.** 3 short pillars: Drift skill · Real-time PvP · Gulf culture and style |
| 4 | **Modes** | Live at launch: Training · Drift Duel (1v1 ranked) · Elimination (5 Captains, ranked) · Drift Club (open-world room). Shown as "Coming later": Royal Chase · Dune Hill Climb |
| 5 | **Cars & Garage** | Car render gallery/carousel. Themed cars, full kits (rims, decals, drift trails, underglow), new car drop every Thursday, unique number plates (GCC country styles; rare plates won in auctions) |
| 6 | **Rank ladder** | 6 ranks Salik → Sultan X with the game's rank badges, seasonal ranked play, leaderboards |
| 7 | **Season 1 teaser** | Season 1 + a Ramadan season teaser (art only, no dates) |
| 8 | **News & updates** | Latest 3–6 posts (title, date, image, short text, optional link). Data-driven (see 5.2) |
| 9 | **Community** | Social links (Instagram, TikTok, YouTube, X, Discord — Ashish confirms which) + "join early access" line |
| 10 | **Investors & partners** | Short studio + vision text (no numbers) · partnership types (investment, publishing, brands, creators) · contact form |
| 11 | **FAQ** | 6–8 items: platforms, price (free to play), pay-to-win (no), languages, countries, when (pre-register), how to get news |
| 12 | **Footer** | Studio name · Privacy Policy · Terms · contact email · © year |

Tagline drafts for Ashish to pick or rewrite:
- "Rule the drift."
- "Drift like a Sultan."
- "Skill is the only crown."

---

## 5. Backend (Nishchay)

Use what fits our stack best (existing NestJS backend or Firebase). Keep the website separate from game production services so web traffic can't affect the game.

### 5.1 Pre-registration
- Fields: email (required) · country (MENA list first) · platform (Android / iOS) · language (auto) · optional creator code · consent checkbox (news emails) · hidden UTM source / medium / campaign.
- Rules: server-side validation, de-duplicate by email, rate limit + captcha (Cloudflare Turnstile or reCAPTCHA v3), success message in the chosen language.
- Also link to **Google Play pre-registration** (and App Store pre-order) once the store listings exist. Those are the main channel; the web form is for email news.
- Export: CSV export for Ashish/Bilkesh (admin only). Counts per country and platform, and per UTM source.
- Privacy: store only these fields. Privacy Policy must cover it. Age gate and consent wording are still open with counsel (SX-079): flag before go-live.

### 5.2 News
- Simple source Ashish/Bilkesh can update without a code deploy: Firestore collection or a JSON endpoint editable from the admin.
- Fields: `id, title_en, title_ar, body_en, body_ar, image, link, published_at, is_published`.
- Website shows the latest published items in the current language.

### 5.3 Investor / partner contact
- Fields: name · company · email · type (investment / publishing / brand / creator / other) · message.
- Send to an inbox Ashish names + store a copy. Same spam protection as 5.1.

### 5.4 Analytics
- GA4 or Firebase Analytics. Events: `pre_register_submit`, `store_badge_click`, `lang_switch`, `investor_form_submit`, `video_play`, `social_click`.
- UTM parameters kept through to the pre-registration record.

---

## 6. Assets

- **Car renders:** use the current car renders (ask Smit for the highest-resolution exports, transparent PNG + backgrounds). Note: all current cars are placeholders; the Season 1 launch car (sport sedan) is in production. Build the gallery so renders can be swapped by replacing files, no code change.
- **Logo, rank badges, UI art:** from Smit.
- **Gameplay video:** a 10–20 s clip from Maulik's build (optional for v1).
- **Theme:** match the game's Royal look (deep night / desert tones, gold accents). Get the colour palette from Smit's UI canvases.
- **Social share image** (1200×630) in AR and EN.

---

## 7. SEO & launch checklist

- Title, meta description, Open Graph + Twitter card per language, `hreflang`, sitemap, robots.txt, favicon + app icons.
- Schema.org `VideoGame` markup.
- Domain + HTTPS (Ashish/Bilkesh confirm the domain).
- Test: Android Chrome, iPhone Safari, desktop Chrome; Arabic RTL on every section.
- Ashish sign-off → native Arabic check → go live.

**Open items for Ashish:** tagline · domain · social links · studio/legal name in the footer · investor contact inbox · which renders go in the hero.

---

## 8. Prompt to paste into Claude Code

```
You are building the official website for "Sultan X: Royal Drift", a mobile multiplayer drift game for MENA by our studio.

Read the brief: claude/Handoff_Nishchay_Website_2026-11-26.md (from the Sultan X project). Follow its hard rules exactly.
For game facts, use the GDD and project docs (claude/GDD_Handoff.md, claude/Handoff_Kanak_Onboarding_2026-10-31.md). Do not invent features.

Deliver:
1. A single-page, mobile-first site in Arabic (default, RTL) and English, with the 12 sections in the brief.
2. Backend for pre-registration, news and the investor contact form, as in section 5.
3. Analytics events, SEO tags and the launch checklist.

Constraints:
- Never publish prices, revenue, targets, funding or launch dates.
- Use the game's terms (Captain, Royal Coins, Royal Gold, rank names) and fonts (Rajdhani, Cairo/Tajawal).
- Lighthouse mobile >= 90.
- Car images must be swappable by replacing files.

Work in this order and stop for my review after each step:
1) Plan: section list, file structure, tech choice, API endpoints.
2) Page skeleton with EN + AR copy (mark all Arabic as "needs native review").
3) Visual design with the real renders.
4) Pre-registration, news, investor form.
5) SEO, analytics, performance.
6) Deploy to a preview URL.
```
