# DriftGame — Sultan X user backend

The API and Socket.IO server that the Unity game client talks to for **Sultan X: Royal Drift**. All code is in `backend/`.
The admin panel lives in a separate repo (**DriftGameAdmin**) and uses the **same MongoDB database and Redis**.

## Stack

- NestJS 11 on **Fastify**, TypeScript, path alias `@/` → `backend/src/`
- MongoDB via Mongoose 9; migrations with `migrate-mongo`
- Redis (ioredis): response cache, sessions, presence, rate-limit storage, Socket.IO adapter
- Socket.IO for realtime (presence, friends, room invites, crews, plate auctions)
- BullMQ queues and `@nestjs/schedule` cron jobs
- nestjs-i18n (English + Arabic), Zod for env validation, class-validator for DTOs, Jest for tests

## Commands (run inside `backend/`)

| Task                                                                  | Command                                                                                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Dev server (port from `.env`, 5000 locally)                           | `npm run start:dev`                                                                                                   |
| Build / lint / format                                                 | `npm run build` · `npm run lint` · `npm run format`                                                                   |
| Unit tests (`src/**/*.spec.ts`)                                       | `npm test`                                                                                                            |
| DTO tests only                                                        | `npm run test:dto`                                                                                                    |
| E2E tests (`test/*.e2e-spec.ts`, needs local Mongo + Redis in `.env`) | `npm run test:e2e`                                                                                                    |
| Targeted E2E                                                          | `test:e2e:user-api`, `test:e2e:match-modules`, `test:e2e:match-settle`, `test:e2e:rank-system`, `test:e2e:rank-popup` |
| Rank simulation                                                       | `npm run test:rank-sim`                                                                                               |
| Migrations                                                            | `npm run migrate:status` · `migrate:create <name>` · `migrate:up` · `migrate:down`                                    |

Scripts in `backend/scripts/` (load tests, smoke tests, seeds, benchmarks) run with `node --env-file=.env scripts/<file>.mjs`.

## Layout

- `src/main.ts`: Fastify bootstrap, Redis Socket.IO adapter, CORS, global `ValidationPipe` (`whitelist` + `forbidNonWhitelisted`, so any unknown request field returns **400**)
- `src/app.module.ts`: registers every module; global guards `ThrottlerBehindProxyGuard` and `AuthGuard`
- `src/common/`: decorators (`@Public`, `@AdminOnly`), guards, `ParseMongoIdPipe`, request context (AsyncLocalStorage holding `userId` and `lang`)
- `src/config/env/env.validation.ts`: Zod schema for every env var. **Add new env vars here** or the app won't start.
- `src/i18n/{en,ar}/common.json`: user-facing messages in both languages
- `src/modules/<feature>/`: one folder per feature (see below)
- `src/modules/socket/`: gateway and service for all realtime events
- `src/modules/queue/workers/`: BullMQ workers (game-data transactions, presence reaper)
- `src/modules/tasks/jobs/`: cron jobs (daily reward, leaderboard, rank decay, user)
- `migrations/`: Mongo migrations (tracked in the `migration_changelog` collection)
- `docs/`: change notes for the Unity team

### Modules by area

- **Account:** auth, user, user-auth-provider, delete-acc-req, game-setting, game-open, localization
- **Matches & scoring:** gamemode, score-config, challenge, match-history, match-player-data, leaderboard
- **Progression:** playerlevel, level-progress, rank-config, player-rank, player-rank-state, rank-progress, season, achievement (+ progress, trxn), mission (+ progress, transactions), daily-reward
- **Economy & items:** wallet, store, assetData, gameData, game-data-transaction, player-inventory, car, car-config, plate-auction, plate-lease
- **Social:** friend-req, recent-player, room-invite, crew, crew-config, crew-member, crew-join-request, crew-season-score
- **Infrastructure:** redis, socket, queue, tasks, client-config, feedback, feedback-question

## Conventions

- **Module shape:** `dto/`, `repositories/`, `schemas/`, `types/`, `<name>.service.ts`, `<name>.controller.ts`, `<name>.module.ts`. Controllers stay thin; services hold logic; only repositories touch Mongoose models.
- **Cross-module access:** go through the other module's exported service, never its model. Circular imports use `forwardRef(() => XModule)`.
- **Auth:** every route needs a Bearer access token unless it's marked `@Public()`. `AuthGuard` checks the JWT and an active Redis session, then sets `req.user` (the user id) and the request language. Admin-only routes use `AdminGuard` / `@AdminOnly`.
- **Responses:** services return `{ data }` or `{ data, total }`. Lists are localized to the user's language (en/ar) via `GameSettingService`. Keep the existing field names of the module you're editing; the Unity client already parses them.
- **Redis cache keys** (e.g. `store:{id}`, `store:list:{assetType}:{lang}`) are also deleted by DriftGameAdmin after admin edits. **If you add or rename a cache key, update the admin repo's invalidation too.**
- **Currency (RC/RG):** change balances through `WalletService.applyCredit` / `applyDebit`, which write the wallet transaction ledger and support `idempotencyKey`. Don't adjust balances directly.
- **Schema changes that affect existing data** need a migration in `migrations/` with an idempotent `up` and a matching `down` (see `20261022104921-lobbyPopupStateIndexes.js`).
- **API changes that affect Unity** (added, removed or renamed request/response keys, socket payloads) get a note in `docs/` in the style of `docs/m05-lobby-popups-client-changes.md`, ending with a Unity checklist.

## Git workflow (team)

These rules are for Unity developers; Nischay works on `main` directly.

Several developers share this repo. **Nischay** (backend) owns `main`: only he merges into it, tests it and deploys it. **Unity developers** each work on their own feature branches and never touch `main` directly. The rules below apply to any work on a branch other than `main`.

**Branches:**

- One branch per feature, created from the latest `main`, named `<dev-name>/<feature>` (for example `maulik/inbox-screen`).
- Only push to branches you created. Never push to another developer's branch.
- Existing branches (such as `gdd-build`) follow the same rules until they are merged; new features go on a new branch.
- After Nischay merges a branch into `main`, start the next feature on a **new** branch from `main` instead of reusing the old one.

**Starting a new feature:**

1. Check `git status`. If there are uncommitted changes, commit them first.
2. Run `git checkout main`, then `git pull origin main`, then `git checkout -b <dev-name>/<feature>`.

**Continuing work on an existing branch:**

1. Check `git status`. If there are uncommitted changes, commit them first.
2. Run `git checkout <branch>`, then `git pull origin <branch>`, then `git pull origin main`.
3. If `git pull origin main` reports conflicts, resolve them keeping **both** sides' changes (main's fixes and the branch's features), then `git add .` and `git commit`. If unsure how to resolve a conflict, stop and ask the user.
4. Run `npm run build` inside `backend/` to confirm it still compiles.

**Before pushing:**

1. Commit your changes.
2. Run `git pull origin main` and resolve any conflicts as above.
3. Run `npm run build` and `npm test` inside `backend/`.
4. Run `git push -u origin <branch>`.
5. Tell the user the branch is ready so Nischay can review and merge it (a GitHub Pull Request into `main` is preferred).

**Never:**

- Push or commit to `main`. Only Nischay merges into `main`.
- Use `git push --force` or `git reset --hard` on a shared branch.
- Change these files only with care, since several developers edit them: `backend/src/config/env/env.validation.ts`, `backend/src/main.ts`, `backend/test/utils/e2e-harness.ts`. Take extra care with conflicts in them, and tell the user when you change them.

## Rules

- **Local MongoDB and Redis only.** This rule covers this repo and DriftGameAdmin (backend and frontend). All development, tests, seeds and migrations use the local MongoDB (`127.0.0.1:27017`) and local Redis (`127.0.0.1:6379`, WSL). Use any other database or Redis (cloud dev, staging, prod) only when the user asks for it in the current request. Before anything connects, confirm that `.env` points at localhost, and stop if it doesn't. Never print the connection strings.
- **Test locally by default.** All API, e2e, smoke and timing tests target `http://localhost:5000`. Never hit live, staging or prod hosts unless explicitly asked in the current request.
- **Clean up after tests.** Stop any Node or Nest server you started and leave nothing on port 5000 (Windows: `netstat -ano | findstr ":5000"`, then `taskkill /PID <pid> /F`). Don't kill the user's own dev server.
- **API response format for Unity.** When asked for an API response structure, give (1) a schema JSON using type tokens (`string`, `number`, `boolean`, `null`, nested objects/arrays) and (2) an example JSON with identical field names. Don't invent wrapper fields, and keep prose to a minimum.
- **Secrets.** Never read, print or commit `.env`, `ecosystem.config.js` or `firebase-service-account.json`; they are gitignored and hold production credentials. Env var names are in `src/config/env/env.validation.ts`.

## Game design (Sultan X GDD)

Game rules (scoring, rewards, economy, store, ranks, seasons) come from the GDD on the team's shared drive:
`D:\Shared drives\Bilkesh\Sultan X\GDD`. Start at `Sultan X GDD Master Index.xlsx`. Open work is in `Production & GTM/Sultan_X_Production_Plan.xlsx` › **GDD Open Items** (OI-###).
Item IDs use the permanent `PREFIX-###` scheme from Asset Catalog › Categories and are never reused or renumbered. If code and the GDD disagree, flag it instead of guessing.
