# Sultan X monorepo

Everything server-side and web for **Sultan X: Royal Drift** in one repo. It replaces three old repos, and their git history is kept here.

| App | Folder | Was | Stack | Local port |
| --- | --- | --- | --- | --- |
| User API (Unity client talks to it) | `apps/user-api/` | `driftgame` › `backend/` | NestJS 11 + Fastify, Socket.IO, BullMQ, crons | 5000 |
| Admin API | `apps/admin-api/` | `driftgame_admin` › `backend/` | NestJS 11 + Express | 5001 |
| Admin web | `apps/admin-web/` | `driftgame_admin` › `frontend/` | React 19 + Vite + MUI | 3001 |
| Website (`sultanxgame.com`) | `apps/user-web/` | `sultanx-website` | Astro 7 static (AR + EN) | 4330 |

Each app has its own `CLAUDE.md` with its stack, conventions and commands. **Read the app's `CLAUDE.md` before changing that app.**

- `docs/<app>/`: change notes, plans and handoffs from the old repos (`docs/user-api`, `docs/admin`, `docs/user-web`). New notes go in the matching subfolder; infrastructure docs go in `docs/infra/`.
- `libs/`: empty for now. Phase 2 moves shared Mongo schemas, Redis key builders and types here (see `docs/infra/sultanx-infra-plan-dev-staging.md`).
- Both APIs use the **same MongoDB database and Redis** within an environment. The user API is the source of truth for schemas; the admin API mirrors them.

## Workspace (Nx, package-based)

- Each app keeps its **own `package.json` and `package-lock.json`**, and its own `node_modules`. Nothing is hoisted, so app dependencies never collide.
- Nx only runs tasks and caches them. Every npm script of an app is an Nx target (`npx nx show project user-api`).
- Node **24.x** everywhere.

| Task | Command (repo root) |
| --- | --- |
| Install everything (root + 4 apps) | `npm run install:all` |
| Build all apps | `npm run build` (= `npx nx run-many -t build`) |
| Unit tests, all apps that have them | `npm test` |
| Lint (no auto-fix), apps that have `lint:ci` | `npm run lint` |
| Only what changed vs `main` | `npm run affected` |
| One app's script | `npx nx run user-api:start:dev`, or `cd apps/user-api` and `npm run start:dev` |

E2E tests stay local (they need Mongo + Redis): run them inside the app, for example `cd apps/user-api && npm run test:e2e`.

## Cross-app rules

- **Redis cache keys** written by the user API are also deleted by the admin API after admin edits. If you add or rename a key in `apps/user-api`, update the admin API's invalidation in the same change.
- **Schema or enum changes** in `apps/user-api` are mirrored in `apps/admin-api` (schema, DTO, types, and the admin-web form if asked). `npm --prefix apps/admin-api run config:check-sync` checks the copied files.
- **Migrations:** the user API tracks its migrations in `migration_changelog`, the admin API in `changelog`. Don't mix them. Never run `migrate:*` without the user asking.
- **Unity-facing API changes** get a note in `docs/user-api/` ending with a Unity checklist.

## Git workflow (team)

**Nischay** owns `main`: only he merges into it. Every push to `main` builds and deploys the **dev** environment through GitHub Actions; Nischay deploys **staging** by hand from the Actions tab (Run workflow). Everyone else works on feature branches and opens a Pull Request into `main`. CI runs on every Pull Request; see `docs/infra/droplet-setup.md`.

**Branches:**

- One branch per feature, created from the latest `main`, named `<dev-name>/<feature>` (for example `maulik/inbox-screen`).
- Only push to branches you created. Never push to another developer's branch.
- After your branch is merged, start the next feature on a **new** branch from `main`.

**Starting a new feature:**

1. Check `git status`. If there are uncommitted changes, commit them first.
2. Run `git checkout main`, then `git pull origin main`, then `git checkout -b <dev-name>/<feature>`.

**Continuing work on an existing branch:**

1. Check `git status`. If there are uncommitted changes, commit them first.
2. Run `git checkout <branch>`, then `git pull origin <branch>`, then `git pull origin main`.
3. If `git pull origin main` reports conflicts, resolve them keeping **both** sides' changes, then `git add .` and `git commit`. If unsure how to resolve a conflict, stop and ask the user.
4. Run `npx nx affected -t build` to confirm it still compiles.

**Before pushing:**

1. Commit your changes.
2. Run `git pull origin main` and resolve any conflicts as above.
3. Run `npx nx affected -t build test`.
4. Run `git push -u origin <branch>`.
5. Open a Pull Request into `main` and tell the user it's ready for Nischay's review.

**Never:**

- Push or commit to `main` directly.
- Use `git push --force` or `git reset --hard` on a shared branch.
- Change these files only with care, since several developers edit them: `apps/user-api/src/config/env/env.validation.ts`, `apps/user-api/src/main.ts`, `apps/user-api/test/utils/e2e-harness.ts`, root `package.json`, `nx.json`. Tell the user when you change them.

## Rules

- **Local MongoDB and Redis only.** All development, tests, seeds and migrations use the local MongoDB (`127.0.0.1:27017`) and local Redis (`127.0.0.1:6379`, WSL). Use any other database or Redis (cloud dev, staging, prod) only when the user asks for it in the current request. Before anything connects, confirm the app's `.env` points at localhost, and stop if it doesn't. Never print connection strings.
- **Test locally by default.** API, e2e, smoke and timing tests target `http://localhost:5000` (user API) or `http://localhost:5001` (admin API). Never hit dev, staging or prod hosts unless explicitly asked in the current request.
- **Clean up after tests.** Stop any server you started; don't kill the user's own dev server.
- **Secrets.** Never read, print or commit `.env`, `.env.*` (except `.env.example`), `ecosystem.config.js` or `firebase-service-account.json`. Each environment's secrets live in DigitalOcean App Platform and GitHub Environments, never in the repo.
- **No Docker.** App Platform builds each app from its `package.json` with the Node buildpack.

## Game design (Sultan X GDD)

Game rules come from the GDD on the team's shared drive: `G:\Shared drives\Bilkesh\Sultan X\GDD`. Start at `Sultan X GDD Master Index.xlsx`. Open work is in `Production & GTM/Sultan_X_Production_Plan.xlsx` › **GDD Open Items** (OI-###). Item IDs use the permanent `PREFIX-###` scheme and are never reused or renumbered. If code and the GDD disagree, flag it instead of guessing.
