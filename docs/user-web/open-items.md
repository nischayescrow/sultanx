# Open items

Last updated: 2026-11-26 (step 2). Placeholders stay in the site until each item is answered.

## For Ashish

| # | Item | Current placeholder | Where to change |
|---|---|---|---|
| 1 | Hero tagline | "Rule the drift." / احكم الدريفت. | `src/i18n/*.ts` → `hero.tagline` |
| 2 | Domain | `sultanx-website.pages.dev` | `SITE_URL` build variable, `public/robots.txt` |
| 3 | Social networks and links | Instagram, TikTok, YouTube, X, Discord, all `#` | `src/data/socials.ts` |
| 4 | Studio legal name in the footer | Zybera Technologies FZC-LLC (from the GDD) | `footer.studio` |
| 5 | Investor contact inbox | none yet | step 4 (backend) |
| 6 | Hero render | City Ghost composited on the night canyon road (colour grade, headlights, dust, reflection). For a true AAA shot, Smit renders City Ghost on the night road in Unity (1920×1080 or larger) | Replace `src/assets/hero/night-road.webp` with the full render and remove the car from `Hero.astro` |
| 7 | "Free to play" in the FAQ | Says free to play (brief §4 row 11). The GDD implies it but never states it. | `faq.items[1]` |
| 8 | Creator code field | Left out: the GDD lists creator codes as **removed** | `PreRegisterForm.astro` |
| 9 | Pre-registration milestone rewards (100k / 250k) | Not shown; they are user targets | — |
| 10 | Ramadan pass names ("Desert Crown", "Night Falcon") | Not shown; the teaser says "Ramadan season" only | `season.cards` |
| 11 | Privacy Policy and Terms text, consent wording, age (SX-079) | Placeholder pages ("being prepared with counsel") | `src/components/LegalPage.astro` |
| 12 | Consent checkbox is required to pre-register | Required, since the form only collects email for news | `PreRegisterForm.astro` |
| 13 | Keep the "First look" preview section? (added on request, after the hero) | Shown: Falcon GT on the lobby plaza (`media: "stage"`); can loop a video instead (`media: "video"`) | `src/data/preview.ts`; remove `<Preview>` from `src/components/Home.astro` to drop it |
| 15 | Falcon GT 3D model for the First look video | Waiting on Nishchay (FBX or GLB from the Unity project) | Drop it in `_incoming/` |
| 14 | Trailer for the "Watch trailer" button | "Trailer coming soon" | `src/data/preview.ts` → `trailer` (MP4 path or `youtube:ID`) |

## For Smit (art)

- **Logo:** a vector or high-res version, plus an Arabic lockup. The current logo is a 938×221 PNG.
- **Rank emblems:** high-res or vector. The current ones are 320px PNGs.
- **Key art:** hero art with a portrait crop for phones.
- **Car renders:** cleared high-res renders (transparent PNG). Some current bodies resemble real car models (car-01, car-02, car-03). City Ghost (hero) and Falcon GT (First look) are now the two most visible cars on the site, so clear these first.
- **Icons and share images:** favicon, app icon, and 1200×630 share images in AR and EN.
- **Gameplay clip (Maulik):** a 10–20 s muted loop for the "First look" section (1920×1080, under ~4 MB). Replace `public/video/preview-loop.mp4`; it is the game's splash intro for now.

## For the native Arabic reviewer

See `docs/arabic-review.md`.

## Added 2026-12-07

- **Privacy Policy and Terms of Use** (`src/data/legal.ts`) are recommended starting text. Legal counsel must review them before launch (SX-079), and a native speaker must check the Arabic. Company name comes from `footer.studio` (FZC-LLC; the Press Kit says FZE LLC), contact email from the Press Kit.
- **Get Pitch Deck form** saves to the same Google Sheet as Get in touch. It works with the deployed Apps Script as is (row type "Investment", name and message "Pitch deck request"). After redeploying `docs/google-sheets/contact-form.gs`, rows are labelled "Pitch deck request". Someone has to send the deck by hand.
- **Watch trailer button** is hidden: set `showTrailerButton: true` in `src/data/preview.ts` to bring it back.
