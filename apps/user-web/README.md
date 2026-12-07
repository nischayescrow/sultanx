# Sultan X: Royal Drift website

The official one-page site for **Sultan X: Royal Drift**, a mobile multiplayer drift game for MENA.

- **Arabic is the default** at `/` and renders right to left. **English** is at `/en/`.
- Built with Astro (static output). It will deploy to Cloudflare Pages.
- The backend (pre-registration, news, investor contact) will be Cloudflare Pages Functions + D1, added in build step 4.
- It is fully separate from the game's servers, database and Redis.

The brief is `docs/research/Handoff_Nishchay_Website_2026-11-26.md`, and the plan is `docs/01-plan.md`.

## Run it

```powershell
npm install
npm run dev
```

The dev server is at http://localhost:4321.

```powershell
npm run build
npm run preview
```

These build to `dist/` and serve the built site.

## Where things live

| What | Where |
|---|---|
| All page copy (EN + AR) | `src/i18n/en.ts`, `src/i18n/ar.ts`. `ar.ts` must match `en.ts` key for key; TypeScript checks this. |
| Sections | `src/components/` (one file per section, put together in `Home.astro`) |
| Colours, type, spacing | `src/styles/global.css` (tokens from the game's Design System) |
| Car renders | `src/assets/cars/` |
| Rank badges, logo, key art | `src/assets/ranks/`, `src/assets/brand/`, `src/assets/hero/` |
| Social links | `src/data/socials.ts` |
| Country list (MENA first) | `src/data/countries.ts` |
| Research (GDD facts, visual system) | `docs/research/` |

## Swapping car renders (no code change)

1. Put the new render in `src/assets/cars/`. WebP or PNG with a transparent background works best (1200×600 or larger). Files show in file-name order, so `01-…`, `02-…`.
2. Optionally add a caption in `src/data/cars.json` under the file name without its extension.
3. Push. Cloudflare rebuilds the site and makes AVIF/WebP versions at every size.

Swap the hero art and rank badges the same way, by replacing the file in place with the same name.

## Content rules (from the brief)

- A player is a **Captain**, never a "driver".
- Ranks are Salik · Saqr · Fursan · Ameer · Malik · Sultan X. In Arabic they are always سالك · صقر · فرسان · أمير · ملك · سلطان.
- Never publish prices, revenue, user targets, funding or launch dates. Write "Coming soon" or "Pre-register now".
- No feature that isn't in the GDD.
- All Arabic copy needs a native speaker's review before go-live (`docs/arabic-review.md`).
