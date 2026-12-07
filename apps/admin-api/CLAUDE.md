# Admin panel (`apps/admin-api` + `apps/admin-web`) — Sultan X

The internal admin panel for **Sultan X: Royal Drift**. Two apps in this monorepo (was the `driftgame_admin` repo). This file covers both; monorepo-wide rules and the git workflow are in the root `CLAUDE.md`.

- `apps/admin-api/`: NestJS admin API (port 5001)
- `apps/admin-web/`: React single-page app (port 3001)

It reads and writes the **same MongoDB database and Redis** as the user API (`apps/user-api`, called DriftGame below). DriftGame is the **source of truth** for schemas and behaviour; the admin adds admin CRUD, validation and tooling on top.

## Stack

- **Backend:** NestJS 11 on Express, Mongoose 9, ioredis, nestjs-i18n, class-validator, migrate-mongo, Jest. Also `cloudinary` and `@translated/lara`. Path alias `@/` → `apps/admin-api/src/`.
- **Frontend:** React 19, Vite 7, TypeScript, MUI 7 (+ DataGrid, date pickers), Tailwind 4, Redux Toolkit, react-hook-form + zod, axios, react-router 7, react-hot-toast.

## Commands

| Where | Task | Command |
|---|---|---|
| `apps/admin-api/` | Dev server | `npm run start:dev` |
| `apps/admin-api/` | Build / lint / format | `npm run build` · `npm run lint` · `npm run format` |
| `apps/admin-api/` | Unit / E2E tests | `npm test` · `npm run test:e2e` |
| `apps/admin-api/` | Migrations | `npm run migrate:status` · `migrate:create <name>` · `migrate:up` · `migrate:down` |
| `apps/admin-web/` | Dev server (`VITE_PORT`, default 3001) | `npm run dev` |
| `apps/admin-web/` | Build / lint / preview | `npm run build` · `npm run lint` · `npm run preview` |

- **Frontend env:** `VITE_BACKEND_URL` (admin API base URL).
- **Backend env:** `ALLOWED_ORIGINS` (comma-separated CORS list), Mongo, Redis and token settings.
- **Migrations** are tracked in the `changelog` collection. DriftGame tracks its own in `migration_changelog`, so don't mix the two.

## Backend (`apps/admin-api/`)

- `src/main.ts`: CORS from `ALLOWED_ORIGINS`, cookie-parser, global `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`, so any unknown field returns **400**)
- `src/app.module.ts`: applies `AuthMiddleware` to every route except `/`, `health-check`, `admin/auth/signup/*`, `admin/auth/login/*` and `admin/auth/refresh`
- `src/middlewares/auth/`: checks the Bearer JWT and the Redis session, and allows staff roles only. What each staff role may open is decided per route by `PermissionGuard` (`@RequirePermission(area)`).
- `src/modules/<feature>/`: 44 modules mirroring DriftGame's. Names are kebab-case here (`asset-data`, `game-data`) where DriftGame uses `assetData`/`gameData`. Push notifications live in DriftGame (M07): `notif` forwards ADM-22…29 to its `/v1/admin` API.
- **Route pattern:** `admin/<feature>/...` with this CRUD shape:
  - `POST create`
  - `GET findall?limit&page(&all)`
  - `GET find/:id`
  - `GET search?text&limit&page`
  - `PATCH update/:id`
  - `DELETE delete/:id`

  Mutations return `{ message }`. Lists return `{ data, total, page, limit }`.

### Backend conventions

- **Sync with DriftGame.** When a schema or enum changes in DriftGame, mirror it here (schema, DTO, types, and the frontend form if asked).
- **Module shape:** `dto/`, `repositories/`, `schemas/`, `types/`, service, controller, module. Repositories expose at least `findById`, `findAll`, `search`, `create`, `update` and `deleteById`.
- **Localization:** `findById` returns the full localized document (en + ar); `findAll` and `search` return English-only list rows. Mongo fields and API responses use **camelCase**.
- **Own model only:** a module registers and injects only its own model. Reach other modules through their exported **service**, never `@InjectModel(Other.name)`. If the service lacks what you need, add a focused method to it.
- **Redis invalidation (important).** After every create, update or delete of data the user backend reads, delete the **exact Redis keys DriftGame uses** for that entity, not just admin keys. Find them by grepping the DriftGame service for `redisService.get/set/del`. Examples:
  - store: `store:{id}`, `store:list:*`
  - client-config: `masterClientConfig:{version}`
- **Module migration jobs:**
  - Backend only unless frontend changes are asked for.
  - Don't add new `*.spec.ts` files unless asked.
  - Don't write Mongo migration scripts unless asked.

## Frontend (`apps/admin-web/`)

- `src/router/AppRouter.tsx` holds all routes. **Every protected page must also be listed** in `src/lib/constants/ProtectedRoutes.ts`.
- `src/pages/<Page>.tsx`: one page per admin screen
- `src/features/<feature>/`:
  - `services/`: API calls through `lib/api.ts`
  - `schemas/`: zod form schemas
  - `types`
  - `components/`: form fields
- `src/lib/api.ts`: axios instance. It adds the Bearer token from Redux and refreshes on 401, queueing requests made during the refresh.
- `src/components/layouts/DashboardLayout.tsx`: the dashboard shell. Check its menu when adding a page.
- `src/components/ui/TranslationsBox.tsx`: editor for en/ar text fields
- **Push-only staff** are redirected to `/push-notifications` (`features/push-notification/push-access.ts`).
- **New page:** copy an existing pair, e.g. `pages/Store.tsx` + `features/store/`, and keep the same design and structure.

## Seed data

`apps/admin-api/asset-data-seed/` holds JSON seeds for `assetData` and `gameData`. **Never change existing document `_id` or `assetId` values**; the backend and the Unity client depend on them. Put modified seeds in new files and don't overwrite the originals.

## Rules

- **Local MongoDB and Redis only.** This rule covers every app in this monorepo. All development, tests, seeds and migrations use the local MongoDB (`127.0.0.1:27017`) and local Redis (`127.0.0.1:6379`, WSL). Use any other database or Redis (cloud dev, staging, prod) only when the user asks for it in the current request. Before anything connects, confirm that `.env` points at localhost, and stop if it doesn't. Never print the connection strings.
- **Data is live.** Admin edits, seeds and migrations change what players see once they run against the production database. Don't run migrations, seeds or bulk writes unless explicitly asked.
- **Secrets.** Never read, print or commit `.env` or `ecosystem.config.js` (gitignored; they hold production credentials).
- **Test locally.** Never test against live hosts unless explicitly asked, and stop any server you start for testing.

## Game design (Sultan X GDD)

Game rules come from the GDD on the team's shared drive: `G:\Shared drives\Bilkesh\Sultan X\GDD`. Start at `Sultan X GDD Master Index.xlsx`. Open work is in `Production & GTM/Sultan_X_Production_Plan.xlsx` › **GDD Open Items**.

The Lobby Config (Admin) doc and UI Screen List (`ADM-###` screens) describe what the admin panel must offer. Item IDs use the permanent `PREFIX-###` scheme and are never reused or renumbered. If code and the GDD disagree, flag it instead of guessing.
