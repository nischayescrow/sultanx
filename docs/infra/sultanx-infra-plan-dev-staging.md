# Sultan X infra plan: monorepo + dev and staging on DigitalOcean

> **Status (2026-12-08): superseded for now.** Dev and staging run on one DigitalOcean droplet with GitHub Actions deploying from `main`: see `docs/infra/droplet-setup.md`. The branch model below (`dev` + release tags) and App Platform are not in use.
> Shareable version for review: [Sultan X Server Setup Plan – Dev and Staging](https://claude.ai/artifact/XTSWkGTGtihTtZnAh1aC8H). D1 (App Platform) is decided; D2–D6 are open.

This is the Sultan X version of the **Game Backend Infra Playbook** (DHSA 2.0), for two environments: **dev** and **staging**. Prod comes later and reuses the same steps.

The plan moves the three repos into one monorepo `sultanx` and runs each environment on **DigitalOcean App Platform**. Each environment gets its own **MongoDB Atlas** project, **Redis Cloud** database, secrets and third-party keys. Dev deploys automatically from `dev`. Staging deploys only from a release tag.

Prices and limits were checked on 2026-12-07 against the DigitalOcean, MongoDB and Redis pricing pages (sources at the end).

---

## 1. What we have now

| Part | Repo | Runs on | URL | How it deploys | Gap against the playbook |
| --- | --- | --- | --- | --- | --- |
| User API (NestJS 11 + Fastify, Socket.IO, BullMQ, 21 cron/worker files) | `driftgame` (`backend/`) | DO droplet `sultanX-alpha`: 512 MB RAM, no swap, PM2 + Nginx | `https://api-dev.sultanxgame.com` | Build on Nischay's PC, upload with WinSCP, `pm2 restart` | Manual deploys, no CI, secrets in `ecosystem.config.js` on the server |
| Admin API (NestJS 11 + Express, 44 modules) | `driftgame_admin` (`backend/`) | Render | `https://driftgame-admin.onrender.com` | Render auto-deploy | Second cloud vendor; same DB/Redis as user API |
| Admin web (React 19 + Vite 7 + MUI) | `driftgame_admin` (`frontend/`) | Render | `https://driftgame-admin-frontend.onrender.com` | Render auto-deploy | `VITE_DEFAULT_ADMIN_EMAIL` / `VITE_DEFAULT_ADMIN_PASSWORD` get baked into the public JS bundle |
| Website (Astro 7 static, AR + EN) | `sultanx-website` | Same droplet, Nginx + basic auth | `https://sultanxgame.com` | Build on PC, upload `dist\` | Not in CI; `astro.config.mjs` still says Cloudflare Pages |
| Database | none | MongoDB Atlas, one cluster; dev DB `driftgame` (a `driftgame_prod` DB also exists) | none | none | No staging DB |
| Redis | none | Redis Cloud free (30 MB, ~30 connections) | none | none | Already hits the connection cap under load; no staging Redis |
| Branches | `driftgame`: `main`, `gdd-build`, `Update-Back-as-per-GDD`; admin: `main`, `GDD-Admin`, `Update-Admin-as-per-GDD`, `docs/admin-qa-handoff-2026-12-02`; website: `main` | none | none | none | No `dev` branch, no release tags, no CI (removed 2026-10-19) |

Already in line with the playbook:

- Game numbers come from GDD-driven config, not code.
- Every request DTO is validated (`whitelist` + `forbidNonWhitelisted`).
- Env vars are checked at boot (Zod in the user API).
- Health routes exist: user API `/health` and `/health/ready`, admin API `/health-check`.
- Migrations are tracked: user API in `migration_changelog`, admin API in `changelog`.
- The Unity team already works on feature branches, and Nischay merges.

---

## 2. Target setup

### 2.1 Stack (playbook column → Sultan X choice)

| Layer | Playbook (DHSA) | Sultan X |
| --- | --- | --- |
| Cloud | AWS ECS + ALB | **DigitalOcean App Platform**, region **BLR** (Bangalore) for dev + staging |
| Database | MongoDB Atlas, one per environment | **MongoDB Atlas**, one **project + cluster per environment** (M0 free) |
| Cache / queues | Redis Cloud | **Redis Cloud**, one database per environment |
| Backend repo | NestJS monorepo with Nx | **`sultanx` monorepo with Nx** |
| Backend apps | `user-api`, `admin-api`, `admin-web`, `user-web` | Same four names (`user-web` = the public website) |
| Shared libs | config, DTOs/types, auth, DB/entities, logging | Phase 2 (section 3.3); first is shared Mongo schemas + Redis key names |
| File storage | S3 | **DO Spaces**, one bucket per environment (push-notification images) |
| Realtime multiplayer | Photon Fusion 2 | Photon Fusion (already in use); one Photon app ID per environment |
| Analytics | Firebase + BigQuery, one project per environment | One **Firebase project per environment** (FCM, GA4, Google Sign-In) |
| Game client | Unity, environment picked by build config | Same: Unity build config holds the dev and staging URLs |
| Secrets | CI variables | **App Platform encrypted env vars** + **GitHub Environment secrets**, entered by the account owner |

### 2.2 Environments

| | Dev | Staging |
| --- | --- | --- |
| Who uses it | Nischay, Unity devs, daily | QA tests; Ashish signs off content |
| Data | Test data, can be wiped | Test data set up like prod (seeds + config migrations) |
| Deploys from | `dev` branch, automatically | A release tag `vX.Y.Z` (via the `release/staging` pointer branch) |
| Purpose | Build features; may break | Final check of a release candidate |
| User API | `https://api-dev.sultanxgame.com` | `https://api-staging.sultanxgame.com` |
| Admin API | `https://admin-api-dev.sultanxgame.com` | `https://admin-api-staging.sultanxgame.com` |
| Admin web | `https://admin-dev.sultanxgame.com` | `https://admin-staging.sultanxgame.com` |
| Website | `https://dev.sultanxgame.com` | `https://staging.sultanxgame.com` |
| Atlas | Project `sultanx-dev` (existing cluster, DB `driftgame`) | New project `sultanx-staging`, new M0 cluster |
| Redis Cloud | Own database | Own database |
| `NODE_ENV` | `development` | `staging` |
| Third-party | Dev Firebase, Photon dev app ID, Play/Apple sandbox, `IAP_ALLOW_TEST_PURCHASES=true` | Separate staging Firebase, Photon staging app ID, sandbox purchases |

`https://sultanxgame.com` (the apex) is the future **prod** website. It stays on the droplet behind its password and is out of scope here (decision D4).

### 2.3 Layout on DigitalOcean

```mermaid
flowchart LR
  GH["GitHub: sultanx monorepo"] -- "push to dev" --> DEV
  GH -- "tag vX.Y.Z → release/staging" --> STG
  subgraph DEV["DigitalOcean App Platform · dev (BLR)"]
    D1["user-api (service)"]
    D2["admin-api (service)"]
    D3["admin-web (static)"]
    D4["user-web (static)"]
  end
  subgraph STG["DigitalOcean App Platform · staging (BLR)"]
    S1["user-api (service)"]
    S2["admin-api (service)"]
    S3["admin-web (static)"]
    S4["user-web (static)"]
  end
  D1 & D2 --> AD[("Atlas sultanx-dev")] & RD[("Redis Cloud dev")]
  S1 & S2 --> AS[("Atlas sultanx-staging")] & RS[("Redis Cloud staging")]
  D2 -- "GAME_API_URL" --> D1
  S2 -- "GAME_API_URL" --> S1
```

**Each component is its own App Platform app** (8 apps in all). This is the design the DigitalOcean docs fully cover: one domain per app, independent deploys and rollbacks, and only the changed app rebuilds. Static-only apps are free for the first 3 per account, then $3/month each.

**The user API stays at 1 instance.** Cron jobs and BullMQ workers run inside the process, so a second instance would run every cron twice. Scaling out needs a separate worker component first (a later task).

---

## 3. Monorepo

### 3.1 Layout

```
sultanx/
├── apps/
│   ├── user-api/      ← driftgame/backend          (NestJS + Fastify)
│   ├── admin-api/     ← driftgame_admin/backend    (NestJS + Express)
│   ├── admin-web/     ← driftgame_admin/frontend   (React + Vite)
│   └── user-web/      ← sultanx-website            (Astro)
├── libs/              ← phase 2 (shared schemas, Redis keys, types)
├── docs/              ← driftgame/docs + driftgame_admin/docs + website docs (by app subfolder)
├── .do/               ← App Platform app specs: dev/*.yaml, staging/*.yaml (no secrets)
├── .github/workflows/ ← ci.yml, release-staging.yml, migrate.yml
├── nx.json, package.json (Nx only), CLAUDE.md (root) + one CLAUDE.md per app
```

### 3.2 Phase 1: move, don't refactor

- Use **Nx in "package-based" mode**. Each app keeps its own `package.json` and `package-lock.json`. Nx only runs tasks (`nx run-many`, `nx affected`) and caches builds.
- No dependency changes and no code moves inside the apps. Fastify vs Express, React 19 and Astro 7 can't collide because nothing is hoisted.
- **Keep the git history** of all three repos:
  1. Clone each repo fresh.
  2. Rewrite paths with `git filter-repo --to-subdirectory-filter <target>`.
  3. Merge into the new repo with `git merge --allow-unrelated-histories`.

  `git log --follow` then still shows each file's past.
- Old repos become **read-only (archived)** on GitHub after cutover, never deleted.
- Docker is not used anywhere. App Platform builds Node apps with its Node buildpack from `package.json`.

### 3.3 Phase 2: shared libs (after dev + staging run)

This is the main payoff of the monorepo. Today the admin API copies DriftGame's schemas and Redis key names by hand ("Sync with DriftGame" and "Redis invalidation" in the admin `CLAUDE.md`), and they drift.

| Lib | Holds | Replaces |
| --- | --- | --- |
| `libs/db-schemas` | Mongoose schemas + enums used by both APIs | The hand-copied schemas in the admin API |
| `libs/redis-keys` | Every cache key builder (`store:{id}`, `store:list:{assetType}:{lang}`, …) | Grepping the user API for keys before each admin change |
| `libs/shared-types` | DTO/response types used by admin-web and the APIs | Duplicated TS types |
| `libs/config` | Shared env schema pieces (Mongo, Redis, JWT) | Two separate env setups |

Phase 2 needs npm workspaces at the root plus one-time alignment of shared dependency versions (`mongoose`, `ioredis`, `class-validator`). It's done module by module, each as its own PR.

---

## 4. Branches, CI and release flow

```mermaid
flowchart LR
  A["Feature branch<br/>name/feature"] --> B["Pull request<br/>green CI + Nischay review"]
  B --> C["dev<br/>auto-deploy → dev"]
  C --> D["Release tag vX.Y.Z<br/>cut from dev"]
  D --> E["release/staging moves to the tag<br/>auto-deploy → staging"]
  E --> F["QA + Ashish sign-off"]
  F -. "fails: fix via a new PR" .-> B
  F -. "later" .-> G["prod: same tag"]
```

| Item | Setup |
| --- | --- |
| Default branch | `dev` (dev environment). `main` is kept but frozen until prod exists. |
| Feature branches | `<dev-name>/<feature>` from `dev`, PR back into `dev` (same naming as today's `CLAUDE.md`) |
| Branch protection on `dev` and `release/staging` | No direct pushes; PR + green CI + 1 review (Nischay). `release/staging` is written only by the release workflow. |
| `ci.yml` (every PR) | `npx nx affected -t lint build test` on a GitHub-hosted Node runner. Unit tests only; e2e tests stay local (they need Mongo + Redis, and no Docker). |
| Dev deploy | Each dev app has `deploy_on_push` on `dev` with its own `source_dir`. If App Platform rebuilds every app on any push (the docs don't say), that only costs build time on dev. |
| `release-staging.yml` (on tag `v*`) | Moves `release/staging` to the tag commit. Staging apps have `deploy_on_push` on `release/staging`, so the staging deploy is exactly the tagged code. |
| `migrate.yml` (manual) | Inputs: environment (dev/staging) and app (user-api/admin-api). Runs `migrate:status` then `migrate:up` with that environment's `MONGODB_URI` from GitHub Environment secrets. Never automatic: migrations run only when Nischay starts them, staging first. |
| Hotfix | PR into `dev` → new tag → staging. Never edit a server by hand. |

`CLAUDE.md` changes: Unity developers branch from `dev` instead of `main`, and "Nischay works on `main` directly" becomes "Nischay merges into `dev` and cuts release tags".

---

## 5. Code and config changes needed

| # | App | Change | Why |
| --- | --- | --- | --- |
| C1 | all | Add `"engines": {"node": "24.x"}` to each `package.json` (local is Node 24.18) | The App Platform buildpack picks the Node version from it |
| C2 | user-api | Set `TRUST_PROXY` to App Platform's real proxy hop count. Confirm by logging `req.ips` once on dev. | Correct client IPs for rate limits; needed before `HTTPS_ONLY=true` |
| C3 | user-api, admin-api | Read `PORT` from App Platform (`http_port` in the spec = `PORT`) | App Platform routes to the declared port |
| C4 | user-api | Implement the Spaces (S3-compatible) `NotifImageStore` with `NOTIF_IMAGE_BUCKET`, `NOTIF_IMAGE_PUBLIC_BASE_URL`, `NOTIF_IMAGE_BUCKET_CREDENTIALS` | Uploads answer 503 `IMAGE_STORE_NOT_CONFIGURED` today. The App Platform disk is wiped on every deploy, so images can't be stored locally. |
| C5 | admin-web | Remove `VITE_DEFAULT_ADMIN_EMAIL` / `VITE_DEFAULT_ADMIN_PASSWORD` from deployed builds (dev-only convenience at most) | Vite puts them in public JS; anyone opening the site can read them |
| C6 | admin-api | `GAME_API_URL` and `ALLOWED_ORIGINS` per environment | It forwards notifications to the user API's `/v1/admin` |
| C7 | user-web | `SITE_URL` per environment, plus `noindex` (meta + `robots.txt` disallow) on dev/staging builds. Update the Cloudflare comment in `astro.config.mjs`. | Keeps preview art out of search engines; App Platform has no built-in password |
| C8 | user-api, admin-api | Optional `REDIS_TLS` flag (ioredis `tls: {}`) | Needed only if we move to Redis Cloud Essentials with TLS on |
| C9 | user-api | Update `prod-live-api` e2e target to `api-dev`/`api-staging` | It points at the droplet today |
| C10 | all | `.env.example` per app listing every variable name (no values) | New environments get set up from the list, not by copying another environment's secrets |
| C11 | Unity | Build config with `dev` and `staging` server URLs + Photon app IDs + `google-services` per Firebase project; release checklist checks the URL | Playbook rule: the client picks its server by build config |

These need no change:

- `GOOGLE_PLAY_SERVICE_ACCOUNT` already accepts inline JSON.
- Firebase uses `FIREBASE_*` env vars, not a key file.
- The hardcoded `driftgame:` Redis prefix is fine because each environment has its own Redis.

---

## 6. Setup sequence

No dates, just order. Staging stays at the smallest sizes.

| Step | What | Who | Done when |
| --- | --- | --- | --- |
| 0 | **Decisions D1–D6** (section 9) | Nischay, Ashish | All answered |
| 1 | **Spike:** create one dev App Platform app for the user API straight from the current `driftgame` repo (`source_dir: backend`, dev Atlas + Redis). Test REST, Socket.IO (websocket transport), crons, the BullMQ queue and `/health/ready`. | Nischay | Unity dev build plays a full session against the `*.ondigitalocean.app` URL. If sockets fail, stop and revisit the hosting choice before the monorepo work. |
| 2 | **Code freeze + consolidate:** merge or close `gdd-build`, `Update-Back-as-per-GDD`, `GDD-Admin`, `Update-Admin-as-per-GDD`, `docs/admin-qa-handoff-2026-12-02`. Tag `pre-monorepo` in all three repos. Tell the Unity team. | Nischay | No open branches; tags pushed |
| 3 | **Build the monorepo** (section 3.2), Nx package-based, root + per-app `CLAUDE.md`, `dev` branch, `ci.yml`, branch protection | Nischay | `nx run-many -t build test` green locally and in CI |
| 4 | **Code changes C1–C3, C5–C7, C10** as PRs into `dev` | Nischay (+ module devs) | CI green, merged |
| 5 | **Dev environment:** 4 App Platform apps from `.do/dev/*.yaml`, env vars entered as encrypted secrets, health checks (`/health/ready`, `/health-check`), domains in GoDaddy as CNAMEs to each app's `ondigitalocean.app` alias. Lower the `api-dev` TTL to 600 s a day before, then switch it from the droplet to App Platform. | Nischay | Section 8 smoke test passes on dev; Unity dev build uses the new URLs |
| 6 | **Staging accounts:** Atlas project `sultanx-staging` (M0), Redis Cloud staging DB, Firebase project `sultanx-staging`, Photon staging app ID, Spaces bucket, **new** JWT/match-ticket secrets (never copied from dev) | Account owner | All keys stored in DO + GitHub Environment `staging` |
| 7 | **Staging environment:** 4 apps from `.do/staging/*.yaml` on `release/staging`, `release-staging.yml`, `migrate.yml`. Seed: run user-api + admin-api migrations (config rows), then asset/game-data seeds. | Nischay | Staging boots with seeded config |
| 8 | **First staging release:** tag `v0.1.0` from `dev` → staging deploy → smoke test → Ashish signs off content | Nischay, Ashish | Signed off |
| 9 | **C4 (Spaces image store)** and **phase 2 shared libs**, one PR at a time | Nischay, module devs | Push images upload on dev + staging |
| 10 | **Retire old hosting:** Render admin apps deleted, the droplet's PM2 dev API stopped (droplet keeps only the apex website; decision D4), old repos archived | Nischay | Nothing serves from Render; PM2 list empty |
| 11 | **Release dry run:** a full tag → staging promotion plus a rollback to the previous deployment in App Platform | Nischay | Rollback tested |

---

## 7. Secrets and third-party keys per environment

Every secret is created fresh for each environment and entered only in **App Platform (encrypted)** or **GitHub Environment secrets**. Never in the repo, `.do/` specs, chat or docs.

| Group | Variables (names only) | Dev | Staging |
| --- | --- | --- | --- |
| Mongo | `MONGODB_URI` | Atlas `sultanx-dev` user | New Atlas `sultanx-staging` user |
| Redis | `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD` | Redis Cloud dev DB | Redis Cloud staging DB |
| Auth tokens | `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `MATCH_TICKET_SECRET` (+ expiries) | Own random values | Own random values. Within one environment, user-api and admin-api keep the **same `ACCESS_TOKEN_SECRET`**: the admin API forwards the staff Bearer token to the user API's `/v1/admin` routes. |
| Firebase / FCM / Google Sign-In | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FCM_SEND_ENABLED` | Firebase `sultanx-dev` | Firebase `sultanx-staging` |
| GA4 | `ANALYTICS_SINK`, `GA4_*` | Dev streams | Staging streams |
| IAP | `IAP_VALIDATOR`, `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_SERVICE_ACCOUNT`, `IAP_ALLOW_TEST_PURCHASES=true`, `IAP_RTDN_*` | Sandbox | Sandbox; own Pub/Sub push subscription on the one Play RTDN topic |
| Mail | `MAIL_TRANSPORT`, `SMTP_*`, `MAIL_*` | `log` (SMTP is refused on `development`) | `smtp` to team addresses only, or `log` |
| Images | `NOTIF_IMAGE_BUCKET`, `NOTIF_IMAGE_PUBLIC_BASE_URL`, `NOTIF_IMAGE_BUCKET_CREDENTIALS` | Spaces bucket `sultanx-dev-media` | Spaces bucket `sultanx-staging-media` |
| Proxy / HTTPS | `TRUST_PROXY`, `HTTPS_ONLY=true` | C2 value | C2 value |
| Admin API | `ALLOWED_ORIGINS`, `GAME_API_URL`, `LARA_ACCESS_KEY_ID`, `LARA_ACCESS_KEY_SECRET` | Dev admin-web URL, dev user-api URL | Staging URLs |
| Admin web (build time) | `VITE_BACKEND_URL` | Dev admin-api URL | Staging admin-api URL |
| Website (build time) | `SITE_URL` | `https://dev.sultanxgame.com` | `https://staging.sultanxgame.com` |
| CI | `DIGITALOCEAN_ACCESS_TOKEN` (only if a workflow calls the DO API), per-env `MONGODB_URI` for `migrate.yml` | GitHub Environment `dev` | GitHub Environment `staging` |

Also:

- **Atlas network access:** App Platform has no fixed outbound IP unless we pay $25/month per app for dedicated egress IPs. Dev and staging hold only test data (playbook rule), so their Atlas projects allow `0.0.0.0/0` with long random passwords and a DB user per app. Fixed IPs or private networking are a prod decision.
- **Rotate after cutover:** every secret in today's `ecosystem.config.js`, the Render dashboards, the local `SultanxSecrets` folder, and the website preview password (it was posted in chat).

---

## 8. Smoke test (per environment, after each deploy)

1. `GET /health` and `/health/ready` on the user API; `GET /health-check` on the admin API.
2. Socket.IO: `GET /socket.io/?EIO=4&transport=polling` answers `0{"sid"…`, then a Unity build connects over websocket and gets presence events.
3. Sign up / log in from a Unity build; wallet, store list and a match settle work.
4. Admin web: log in, edit a store item, then check that the user API returns the new value (proves the shared Redis key invalidation).
5. Admin → push notification test send (proves `GAME_API_URL` and FCM for that environment's Firebase project).
6. Website: `/` and `/en/` load, and `robots.txt` disallows all on dev/staging.
7. A cron-driven feature fires once (e.g. the presence reaper or a daily job), not twice.

---

## 9. Decisions needed before step 1

| # | Decision | Recommendation |
| --- | --- | --- |
| D1 | Host: App Platform or droplets | **Decided 2026-12-07: App Platform.** It matches the playbook's DigitalOcean column and gives managed HTTPS, git deploys, health checks, rollbacks, encrypted env vars, and no server patching or 512 MB builds. Droplet option: one 2 GB droplet ($12/mo) for both environments, with deploys over SSH from GitHub Actions. It's cheaper but all the ops work stays ours. |
| D2 | Monorepo name and owner | New private repo **`nischayescrow/sultanx`**; old repos archived. A GitHub organization is better long-term (team access, billing). |
| D3 | GitHub plan | **GitHub Pro (owner) or Team (org).** Branch protection and environment secrets on *private* repos need a paid plan; check the plan page before step 3. |
| D4 | Apex `sultanxgame.com` | **Keep it on the droplet with basic auth** until launch is approved and prod exists. Dev/staging websites go to App Platform with `noindex`. |
| D5 | Redis tier | **Redis Cloud Essentials ($5/mo, 250 MB) for both environments.** Free is 30 MB with a connection cap we already hit, and the playbook notes that free databases are deleted after 14 days with no traffic. That would hit staging, which sits idle between releases. |
| D6 | Roles | DevOps/backend lead: **Nischay**. Tech lead (accounts, billing, tags, promotes): **to name**. Module developers: Unity devs who write backend code. Game owner (content sign-off): **Ashish**. |

---

## 10. What we need and what it costs (monthly)

| Item | Dev | Staging | Notes |
| --- | --- | --- | --- |
| user-api service | $10 (`apps-s-1vcpu-1gb-fixed`, 1 GiB) | $10 | 512 MiB ($5) is too tight for this NestJS app plus Socket.IO and BullMQ |
| admin-api service | $5 (`apps-s-1vcpu-0.5gb`) | $5 | Move up to 1 GiB if it restarts on memory |
| admin-web + user-web (static) | $0 | $0 / $3 | 3 static-only apps free per account, then $3 each: 4 static apps = $3 |
| MongoDB Atlas M0 | $0 | $0 | 512 MB storage, 500 connections, 100 ops/s; pauses after 30 days with no connections |
| Redis Cloud | $5 (Essentials) | $5 (Essentials) | $0 each if D5 stays on free |
| DO Spaces | $5 total (buckets for both) | | Only once C4 ships |
| Droplet (apex website) | $4–6 total | | Existing; retire when prod hosts the website |
| GitHub | ~$4 per paid seat | | D3 |
| **Total** | **≈ $52–54 / month** plus GitHub seats | | Minimum ≈ $37–39 with free Redis and no Spaces yet |

Not needed: Docker, Kubernetes, dedicated egress IPs ($25/app) or a DO load balancer. App Platform includes routing and HTTPS.

Accounts to create or confirm: DigitalOcean team (existing), MongoDB Atlas project `sultanx-staging`, Redis Cloud staging DB, Firebase project `sultanx-staging`, Photon staging app ID, GitHub repo `sultanx` + paid plan, GoDaddy DNS access.

---

## 11. Playbook rules: where Sultan X stands

| Rule | Today | After this plan |
| --- | --- | --- |
| Own DB, Redis, keys per environment | Dev only | Dev + staging fully separate |
| Secrets only in CI / platform vars | `ecosystem.config.js` on server, Render dashboard | App Platform encrypted vars + GitHub Environments |
| No real player data on dev/staging | Met (no live players yet) | Seeds only; prod bugs reproduced from an anonymised copy |
| Separate third-party apps per environment | One Firebase / Photon set | Per environment (step 6) |
| Client picks server by build config | Partly | C11 |
| One admin site per environment; config changes go to staging first | One admin on Render | Admin dev + admin staging |
| Server never trusts client results | Met | Met |
| API versioned for older builds | Partly (`/v1/admin` only) | Open item: version the player API before soft launch |
| No personal data in logs | Not checked | Check during step 4 |
| PRs need green CI | No CI | `ci.yml` + branch protection |

---

## Checklist

- [ ] D1–D6 decided
- [ ] Spike: user API on App Platform, sockets + crons proven with a Unity build
- [ ] Open branches merged; `pre-monorepo` tags in all three repos
- [ ] `sultanx` monorepo with history, Nx, `dev` default, CI green, branch protection
- [ ] C1–C3, C5–C7, C10 merged
- [ ] Dev: 4 apps, domains, encrypted env vars, smoke test passed, Unity on new URLs
- [ ] Staging: own Atlas, Redis, Firebase, Photon, Spaces, fresh secrets
- [ ] `release-staging.yml` + `migrate.yml`; `v0.1.0` on staging; Ashish sign-off
- [ ] Render apps deleted, droplet PM2 API stopped, old repos archived, secrets rotated
- [ ] Release dry run with rollback
- [ ] Later: C4 Spaces image store, phase 2 shared libs, prod environment

## Sources

- DigitalOcean App Platform [pricing](https://docs.digitalocean.com/products/app-platform/details/pricing/) · [limits](https://docs.digitalocean.com/products/app-platform/details/limits/) · [monorepo](https://docs.digitalocean.com/products/app-platform/how-to/deploy-from-monorepo/) · [domains](https://docs.digitalocean.com/products/app-platform/how-to/manage-domains/) · [env vars](https://docs.digitalocean.com/products/app-platform/how-to/use-environment-variables/) · [jobs](https://docs.digitalocean.com/products/app-platform/how-to/manage-jobs/) · [health checks](https://docs.digitalocean.com/products/app-platform/how-to/manage-health-checks/) · [egress IPs](https://docs.digitalocean.com/products/app-platform/how-to/add-ip-address/) · [regions](https://docs.digitalocean.com/platform/regional-availability/) · [droplet pricing](https://www.digitalocean.com/pricing/droplets)
- MongoDB [pricing](https://www.mongodb.com/pricing) · [free cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
- Redis Cloud [pricing](https://redis.io/pricing/)
- Game Backend Infra Playbook (DHSA 2.0): https://claude.ai/artifact/UnDPzTJ22gk2gZ79N3EoQB
