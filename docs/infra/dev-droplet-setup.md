# Dev environment on the droplet: sultanx monorepo + sultanxgame.com (HTTPS)

Runbook for moving the **dev** environment onto the monorepo layout on the existing DigitalOcean droplet (`sultanX-alpha`). It brings all four apps onto the one droplet, each with its own HTTPS subdomain. The admin panel moves off Render.

This is the interim droplet setup. The approved long-term target is still App Platform (`docs/infra/sultanx-infra-plan-dev-staging.md`); everything here carries over, because the apps, env files and domains stay the same.

## Target

| URL | App | Runs as | Server folder |
| --- | --- | --- | --- |
| `https://api-dev.sultanxgame.com` | user-api (REST + Socket.IO, Unity) | PM2 `user-api-dev` on `127.0.0.1:5001` | `/var/www/sultanx-dev/user-api` |
| `https://admin-api-dev.sultanxgame.com` | admin-api | PM2 `admin-api-dev` on `127.0.0.1:5002` | `/var/www/sultanx-dev/admin-api` |
| `https://admin-dev.sultanxgame.com` | admin-web (React SPA) | Nginx static, no process | `/var/www/sultanx-dev/admin-web/current` |
| `https://sultanxgame.com` (+ `www` → 301) | user-web (Astro) | Nginx static, no process | `/var/www/sultanx-dev/user-web/current` |

```
/var/www/sultanx-dev/
├── ecosystem.config.js          PM2: user-api-dev + admin-api-dev (no secrets)
├── user-api/   dist/ dist.prev/ package.json package-lock.json node_modules/ .env
├── admin-api/  dist/ dist.prev/ package.json package-lock.json node_modules/ .env
├── admin-web/  releases/<stamp>/  current -> releases/<stamp>
└── user-web/   releases/<stamp>/  current -> releases/<stamp>
```

- **Unity changes nothing:** `api-dev.sultanxgame.com` keeps the same URL and port.
- **Builds happen on the PC, not on the droplet.** A 512 MB to 1 GB droplet can't build Nest + Vite + Astro reliably. Uploads go through WinSCP, as today.
- **Secrets live in each API's `.env` on the server** (mode 600). They're never in git or in `ecosystem.config.js`.

Placeholders: `<DROPLET_IP>`, `<deploy-user>` (the Linux user that runs PM2; use `root` if that's how the droplet runs today), `<old-pm2-name>` (the current dev process; check with `pm2 ls`).

---

## Step 0. Before you start (PC)

1. Have these to hand:
   - The current dev user-api env: the `env` block of the droplet's existing `ecosystem.config.js`.
   - The Render admin API's environment variables (Render › service › Environment).
   - The admin-web env from `apps/admin-web/.env`.
2. Confirm on Render that the admin API uses the **dev** Mongo and Redis, the same ones as `api-dev`. The droplet admin will use those same values.
3. Pick a quiet time. The user-api swap (Step 8) takes about 10 seconds of downtime. The admin and website switches have none.

## Step 1. Droplet size (recommended: resize to 1 GB)

Two NestJS processes and Nginx don't fit in 512 MB. user-api uses about 250–300 MB and admin-api about 150–200 MB.

| Size | Price/mo | Verdict |
| --- | --- | --- |
| 512 MB + 2 GB swap | $4 | Works, but slow when swapping; risky |
| **1 GB + 2 GB swap** | **$6** | **Recommended for dev** |
| 2 GB | $12 | Comfortable; also allows building on the droplet later |

DigitalOcean › Droplets › `sultanX-alpha` › Resize › **CPU and RAM only** (so you can downsize again later). The droplet powers off for about 1 minute, so do this before Step 8 or at the same time.

## Step 2. DNS (GoDaddy): do it first

GoDaddy › My Products › `sultanxgame.com` › DNS. Add these two records; the others already exist:

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | `admin-dev` | `<DROPLET_IP>` | 600 |
| A | `admin-api-dev` | `<DROPLET_IP>` | 600 |
| A | `@` | `<DROPLET_IP>` | (exists) |
| A / CNAME | `www` | `<DROPLET_IP>` / `@` | (exists) |
| A | `api-dev` | `<DROPLET_IP>` | (exists) |

Check from the PC (each must print the droplet IP before Step 10):

```powershell
nslookup admin-dev.sultanxgame.com 8.8.8.8
```
```powershell
nslookup admin-api-dev.sultanxgame.com 8.8.8.8
```

## Step 3. Droplet prep (SSH)

```bash
# Swap (skip if `free -h` already shows Swap ~2G)
free -h
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# Node 24 (the apps are built and tested on 24.x)
node -v     # if not v24.x:
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v

# PM2 (skip if `pm2 -v` works). After a Node major upgrade, also run: pm2 update
sudo npm install -g pm2

# Folders
sudo mkdir -p /var/www/sultanx-dev/{user-api,admin-api,admin-web/releases,user-web/releases}
sudo chown -R <deploy-user>:<deploy-user> /var/www/sultanx-dev

# Firewall: only SSH/HTTP/HTTPS public; the API ports stay private
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full'
sudo ufw deny 5001 && sudo ufw deny 5002
sudo ufw status
```

## Step 4. Build everything on the PC

From `E:\Nischay Work\SultanX`, on the `dev` branch with the latest pulled:

```powershell
git checkout dev
```
```powershell
git pull origin dev
```
```powershell
npm run install:all
```

**APIs** (no env needed at build time):

```powershell
npx nx run-many -t build -p user-api admin-api
```

**admin-web.** Vite bakes `VITE_*` values into the public JS at build time, so set them first in `apps/admin-web/.env`:

```
VITE_BACKEND_URL=https://admin-api-dev.sultanxgame.com
VITE_DEFAULT_ADMIN_EMAIL=
VITE_DEFAULT_ADMIN_PASSWORD=
```

Leave the two `DEFAULT_ADMIN` values **empty**. Anything in them becomes readable by anyone who opens the admin site (plan item C5). Then:

```powershell
npx nx run admin-web:build
```

Put your local values back in `apps/admin-web/.env` afterwards.

**user-web.** The canonical URL and sitemap come from `SITE_URL`:

```powershell
$env:SITE_URL = "https://sultanxgame.com"; npx nx run user-web:build; Remove-Item Env:SITE_URL
```

Outputs to upload:

| App | Upload from (PC) |
| --- | --- |
| user-api | `apps/user-api/dist/`, `package.json`, `package-lock.json`, `migrations/`, `migrate-mongo-config.js` |
| admin-api | `apps/admin-api/dist/`, `package.json`, `package-lock.json`, `migrations/`, `migrate-mongo-config.js` |
| admin-web | contents of `apps/admin-web/dist/` |
| user-web | contents of `apps/user-web/dist/` |

At runtime both APIs need only `dist/`: `nest build` copies the i18n JSON into `dist/i18n`. The one file read from disk is `GOOGLE_PLAY_SERVICE_ACCOUNT` when it's set to a path. Keep it as inline JSON in `.env`, which it already accepts.

## Step 5. Upload (WinSCP)

1. **user-api** → `/var/www/sultanx-dev/user-api/`: `dist/`, `package.json`, `package-lock.json`, `migrations/`, `migrate-mongo-config.js`.
2. **admin-api** → `/var/www/sultanx-dev/admin-api/`: the same set from `apps/admin-api`.
3. **admin-web** → create `/var/www/sultanx-dev/admin-web/releases/<yyyymmdd-hhmm>/` and upload the **contents** of `dist/`, so `index.html` sits directly inside it.
4. **user-web** → create `/var/www/sultanx-dev/user-web/releases/<yyyymmdd-hhmm>/` and upload the **contents** of `dist/`.

Then on the droplet:

```bash
cd /var/www/sultanx-dev
ln -sfn /var/www/sultanx-dev/admin-web/releases/<stamp> admin-web/current
ln -sfn /var/www/sultanx-dev/user-web/releases/<stamp> user-web/current
ls admin-web/current/index.html user-web/current/index.html

# Install API dependencies (full install keeps migrate-mongo available for migrations)
cd user-api  && npm ci --no-audit --no-fund && cd ..
cd admin-api && npm ci --no-audit --no-fund && cd ..
```

If `npm ci` is killed for lack of memory, confirm the swap is on (`free -h`) and run it again.

## Step 6. Server `.env` files (one per API)

Create them on the droplet with `nano`, never in the repo, then lock them down:

```bash
nano /var/www/sultanx-dev/user-api/.env
nano /var/www/sultanx-dev/admin-api/.env
chmod 600 /var/www/sultanx-dev/*/.env
```

**`user-api/.env`:** copy every variable from the current droplet ecosystem `env` block (`KEY: 'value'` becomes `KEY=value`). Then make sure of these:

| Key | Value |
| --- | --- |
| `PORT` | `5001` (PM2 also sets it) |
| `NODE_ENV` | as today (dev) |
| `TRUST_PROXY` | `1` (Nginx on the same box) |
| `HTTPS_ONLY` | `true` if Unity already uses `https://api-dev…`, otherwise as today |
| Mongo / Redis / JWT / Firebase / Photon / IAP | unchanged dev values |

**`admin-api/.env`:** copy every variable from Render's Environment tab. Then set:

| Key | Value | Why |
| --- | --- | --- |
| `PORT` | `5002` | user-api already has 5001 |
| `ALLOWED_ORIGINS` | `https://admin-dev.sultanxgame.com` | CORS for the new admin site. During the switch-over add the Render frontend too, comma-separated. |
| `GAME_API_URL` | `https://api-dev.sultanxgame.com` | Must be **https**: with `HTTPS_ONLY=true`, user-api answers 426 to plain `http://127.0.0.1:5001` |
| `MONGODB_URI`, Redis | the same dev values as user-api | Both APIs share one database and Redis |
| `ACCESS_TOKEN_SECRET` | **identical** to user-api's | admin-api forwards staff tokens to user-api `/v1/admin` |

## Step 7. PM2 config

`/var/www/sultanx-dev/ecosystem.config.js` (no secrets, so it's safe to keep a copy in the repo later as `ecosystem.config.example.js`):

```js
// Sultan X — dev on the droplet. Secrets are in each app's .env (read from cwd).
// Start: pm2 start ecosystem.config.js && pm2 save
const ROOT = '/var/www/sultanx-dev';

module.exports = {
  apps: [
    {
      name: 'user-api-dev',
      cwd: `${ROOT}/user-api`,
      script: 'dist/main.js',
      exec_mode: 'fork',
      instances: 1, // crons + BullMQ run in-process: never more than 1
      max_memory_restart: '400M',
      time: true,
      env: { NODE_ENV: 'development', PORT: 5001 },
    },
    {
      name: 'admin-api-dev',
      cwd: `${ROOT}/admin-api`,
      script: 'dist/main.js',
      exec_mode: 'fork',
      instances: 1,
      max_memory_restart: '300M',
      time: true,
      env: { NODE_ENV: 'development', PORT: 5002 },
    },
  ],
};
```

If the old dev process uses a different `NODE_ENV`, use the same value here.

## Step 8. Switch the processes

admin-api is new on this box, so start it first. Nothing points at it yet.

```bash
cd /var/www/sultanx-dev
pm2 start ecosystem.config.js --only admin-api-dev
pm2 logs admin-api-dev --lines 40          # expect "Connected to MongoDB!!" and the listen line
curl -s http://127.0.0.1:5002/health-check
```

Then swap user-api. This causes about 10 seconds of downtime on `api-dev`:

```bash
pm2 ls                                     # note <old-pm2-name> (the current dev API)
pm2 stop <old-pm2-name>
pm2 start ecosystem.config.js --only user-api-dev
pm2 logs user-api-dev --lines 60           # no Zod env errors, listen on 5001
curl -s http://127.0.0.1:5001/health/ready
```

If it fails, roll back with `pm2 stop user-api-dev && pm2 start <old-pm2-name>`, fix the `.env`, and try again.

Once it's healthy:

```bash
pm2 delete <old-pm2-name>                  # stop it ever coming back (would run crons twice)
pm2 save
pm2 startup                                # once: run the command it prints, so PM2 starts on boot
```

## Step 9. Nginx

Check what's enabled today, then reuse the existing files where they exist:

```bash
ls -l /etc/nginx/sites-enabled/
grep -rn "connection_upgrade" /etc/nginx/    # the map must exist only once
```

### 9a. user-api: keep `sultanx-api-dev`

Nothing changes: it already proxies `api-dev.sultanxgame.com` to `127.0.0.1:5001` with the websocket headers, and Certbot has added its 443 block.

### 9b. admin-api: new `/etc/nginx/sites-available/sultanx-admin-api-dev`

```nginx
server {
    listen 80;
    server_name admin-api-dev.sultanxgame.com;

    client_max_body_size 20m;   # admin uploads (seed JSON, images)

    location / {
        proxy_pass http://127.0.0.1:5002;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

### 9c. admin-web: new `/etc/nginx/sites-available/sultanx-admin-dev`

```nginx
server {
    listen 80;
    server_name admin-dev.sultanxgame.com;

    root /var/www/sultanx-dev/admin-web/current;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;   # React Router: unknown paths → index.html
    }

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    location = /index.html {
        add_header Cache-Control "no-cache";  # always pick up a new build
    }

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
}
```

### 9d. user-web: edit the existing `sultanx-website`

Change only the `root` line, keeping the basic auth, caching and the 443 lines Certbot added:

```nginx
root /var/www/sultanx-dev/user-web/current;
```

### 9e. Enable and reload

```bash
sudo ln -s /etc/nginx/sites-available/sultanx-admin-api-dev /etc/nginx/sites-enabled/
sudo ln -s /etc/nginx/sites-available/sultanx-admin-dev /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

## Step 10. HTTPS for the new names

Once Step 2 resolves, add the two new names to the existing certificate:

```bash
sudo certbot certificates                  # note the current cert name (likely sultanxgame.com)
sudo certbot --nginx --expand \
  -d sultanxgame.com -d www.sultanxgame.com -d api-dev.sultanxgame.com \
  -d admin-dev.sultanxgame.com -d admin-api-dev.sultanxgame.com
sudo certbot renew --dry-run
```

Choose **redirect** (HTTP → HTTPS) when asked. Certbot adds the 443 blocks to the two new files.

## Step 11. Verify (from the PC)

```powershell
curl.exe -s https://api-dev.sultanxgame.com/health/ready
```
```powershell
curl.exe -s "https://api-dev.sultanxgame.com/socket.io/?EIO=4&transport=polling"
```
```powershell
curl.exe -s https://admin-api-dev.sultanxgame.com/health-check
```
```powershell
curl.exe -sI https://admin-dev.sultanxgame.com/dashboard
```
```powershell
curl.exe -sI https://www.sultanxgame.com
```

Expected:
- `ready` is ok.
- Socket polling starts with `0{"sid":`.
- `health-check` answers.
- `/dashboard` returns **200** (the SPA fallback).
- `www` returns a **301** to the apex.

In a browser:
1. **Admin:** log in at `https://admin-dev.sultanxgame.com` and open Store and Users. Send a test push notification; it goes admin-api → user-api `/v1/admin`, which proves `GAME_API_URL` and the shared token secret.
2. **Website:** `https://sultanxgame.com` and `/en/` work behind the preview password.
3. **Unity:** a dev build plays a full session against `https://api-dev.sultanxgame.com`.
4. **Memory:** on the droplet, `pm2 ls` and `free -h` show both APIs online and memory OK.

## Step 12. Retire Render

Once the admin has worked from the droplet for a day:

1. Tell staff the new admin URL: `https://admin-dev.sultanxgame.com`.
2. Remove the Render frontend from `ALLOWED_ORIGINS` in `admin-api/.env`, then `pm2 restart admin-api-dev --update-env`.
3. Suspend both Render services, and delete them after a week.

admin-api runs no cron jobs, so Render and the droplet running together during the overlap is safe.

## Step 13. Clean up the old layout

After everything is verified:

```bash
pm2 ls                                         # only user-api-dev and admin-api-dev
ls /root/sultanx_dev /var/www/sultanx-website  # old dev API and old website folders
```

Keep them for a week as a fallback, then delete them. Remove the old `ecosystem.config.js` too: its secrets now live in `user-api/.env`.

---

## Routine deploy (after setup)

On the PC: `git pull origin dev`, then build the app that changed (Step 4).

**API (user-api or admin-api):**

```bash
cd /var/www/sultanx-dev/user-api
rm -rf dist.prev && mv dist dist.prev          # keep the previous build for rollback
# WinSCP: upload new dist/ (+ package.json, package-lock.json, migrations/ if changed)
npm ci --no-audit --no-fund                    # only if package-lock.json changed
pm2 reload user-api-dev && pm2 logs user-api-dev --lines 30
```

To roll back: `rm -rf dist && mv dist.prev dist && pm2 reload user-api-dev`.

**Migrations** (only when a release needs them, and only when you decide):

```bash
cd /var/www/sultanx-dev/user-api && npm run migrate:status && npm run migrate:up
```

**Static app (admin-web or user-web):** upload to a new `releases/<stamp>/`, then run `ln -sfn …/releases/<stamp> …/current`. No reload is needed. To roll back, point `current` at the previous stamp. Keep the last 3 releases.

## Checklist

- [ ] Droplet resized to 1 GB (or 2 GB); 2 GB swap on; Node 24; PM2 installed
- [ ] DNS A `admin-dev` and `admin-api-dev` → droplet IP
- [ ] `/var/www/sultanx-dev/*` folders; ufw denies 5001/5002
- [ ] Builds from `dev`: admin-web with `VITE_BACKEND_URL=https://admin-api-dev…` and empty default-admin values; user-web with `SITE_URL`
- [ ] Uploaded; `current` symlinks; `npm ci` in both APIs
- [ ] `user-api/.env` (copied from the old ecosystem, `TRUST_PROXY=1`) and `admin-api/.env` (from Render, `PORT=5002`, `GAME_API_URL=https://api-dev…`, same `ACCESS_TOKEN_SECRET`); `chmod 600`
- [ ] PM2: `admin-api-dev` up; old dev process replaced by `user-api-dev`; old one deleted; `pm2 save` + `pm2 startup`
- [ ] Nginx: new admin-api + admin-web sites; website `root` moved; `nginx -t` OK
- [ ] Certbot `--expand` covers all 5 names; renew dry-run OK
- [ ] Step 11 checks pass, including a test push from the admin and a Unity session
- [ ] Render suspended; old folders and old ecosystem file removed after a week
