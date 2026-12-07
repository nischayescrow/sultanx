# Sultan X

Monorepo for **Sultan X: Royal Drift**: the game's user API, the admin panel (API + web) and the website.

```
sultanx/
├── apps/
│   ├── user-api/    NestJS + Fastify + Socket.IO: the API the Unity client uses
│   ├── admin-api/   NestJS + Express: admin panel API
│   ├── admin-web/   React + Vite: admin panel UI
│   └── user-web/    Astro: sultanxgame.com
├── libs/            shared code (phase 2)
├── docs/            notes per app: user-api/, admin/, user-web/
├── nx.json          Nx task runner (package-based)
└── package.json     Nx only; each app has its own package.json and lockfile
```

## Getting started

Needs Node 24.x.

```bash
npm run install:all     # root + every app (npm ci)
npm run build           # build all four apps
npm test                # unit tests
```

Each app runs on its own, with its own `.env` (never committed):

```bash
cd apps/user-api  && npm run start:dev   # :5000
cd apps/admin-api && npm run start:dev   # :5001
cd apps/admin-web && npm run dev         # :3001
cd apps/user-web  && npm run dev         # :4321 (Astro default)
```

## Branches

- `develop`: default branch, deploys to the **dev** environment.
- Tag `vX.Y.Z` on `develop` moves `release/staging`, which deploys to **staging**.
- Feature work: `<dev-name>/<feature>` from `develop`, Pull Request back into `develop`.

See `CLAUDE.md` for the full team workflow and rules.

## History

Imported with full history from `driftgame`, `driftgame_admin` and `sultanx-website` (their `main` branches as of 2026-12-07). Files were moved in one commit per repo, so `git log --follow <file>` shows each file's past.
