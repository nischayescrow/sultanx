# DriftGame user API (Sultan X: Royal Drift)

NestJS 11 + Fastify, MongoDB (Mongoose), Redis, Socket.IO, BullMQ. Conventions and module map: `../CLAUDE.md`.

## Prerequisites

- Node 24 and npm
- MongoDB as a **replica set** (needed when `MONGO_TRANSACTIONS=true`) and Redis
- Easiest local setup: `docker compose -f docker-compose.dev.yml up -d` (Mongo `rs0` on 27017, Redis on 6379 with password `devpass`)

## Setup

```bash
npm ci
cp .env.example .env   # fill in values; never commit .env
npm run migrate:up
npm run start:dev      # http://localhost:5000
```

With the compose file use `MONGODB_URI=mongodb://localhost:27017/driftgame?replicaSet=rs0&directConnection=true` and `REDIS_PASSWORD=devpass`.

## Tests

```bash
npm run lint           # eslint --fix
npm test               # unit specs (src/**/*.spec.ts), no DB needed
npm run test:e2e       # needs Mongo + Redis from .env
```

`test:e2e:live` (`prod-live-api.e2e-spec.ts`) targets a live host; CI skips it.

## Health

- `GET /health`: liveness, no dependencies checked
- `GET /health/ready`: 200 when Mongo and Redis are reachable, else 503

## Docker

```bash
docker build -t driftgame-api .
docker run --env-file .env -p 5000:5000 driftgame-api
```

The image runs `node dist/main` as the `node` user. Run migrations with `npx migrate-mongo up` against the same env before starting a new version.

## HTTPS

TLS terminates at the reverse proxy or load balancer; Fastify runs with `trustProxy`. Set `HTTPS_ONLY=true` to answer 426 to any request whose `X-Forwarded-Proto` is not `https` (`/health*` stays open for probes).

## Feature flags (env)

| Var | Default | Meaning |
|---|---|---|
| `MONGO_TRANSACTIONS` | `false` | Wallet balance + ledger row commit in one Mongo transaction. Needs a replica set. |
| `GUEST_LEGACY_LOGIN` | `true` | Allows guest login with `auth_id` only (pre-P0 clients). Set `false` once the minimum app version sends `guest_secret`. |
| `HTTPS_ONLY` | `false` | See HTTPS above. |

## CI

`.github/workflows/backend-ci.yml`: lint, build, unit tests, migrations, e2e (Mongo replica set + Redis), Docker build.

## Dev/ops routes

Seed, reset and test routes (`*/seed`, `inventory/seedEquipe`, `leaderboard/reset`, `reward/progress/reset`, `level-progress/test`) are `@AdminOnly()`: they need an account with `role: 1` (ADMIN) and every call is written to the `AdminAudit` log.
