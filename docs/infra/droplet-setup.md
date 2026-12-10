# Droplet setup: dev + staging on one 1 GB droplet, with CI/CD

Runbook for a **blank** DigitalOcean Ubuntu 24.04 droplet (1 GB RAM + 2 GB swap) that runs the **dev** and **staging** environments of this monorepo, with HTTPS from Let's Encrypt and deploys from GitHub Actions.

Published version (same content, with every script inline): https://claude.ai/artifact/FoDjC7hApjYVV3ZAezuhF6

Files used by this runbook:

| File in the repo | Goes to on the droplet |
| --- | --- |
| `.github/workflows/ci-cd.yml` | (runs on GitHub) |
| `infra/droplet/deploy.sh` | `/var/www/sultanx/deploy.sh` |
| `infra/droplet/migrate.sh` | `/var/www/sultanx/migrate.sh` |
| `infra/droplet/ecosystem.example.js` | `/var/www/sultanx/ecosystem.config.js` (filled in, chmod 600, never committed) |
| `infra/droplet/nginx/sultanx-common.conf` | `/etc/nginx/conf.d/sultanx-common.conf` |
| `infra/droplet/nginx/sultanx-proxy.conf` | `/etc/nginx/snippets/sultanx-proxy.conf` |
| `infra/droplet/nginx/sultanx-dev` | `/etc/nginx/sites-available/sultanx-dev` |
| `infra/droplet/nginx/sultanx-staging` | `/etc/nginx/sites-available/sultanx-staging` |

## 1. Overview

| Piece | How it runs | Dev | Staging |
| --- | --- | --- | --- |
| user-api (game API + Socket.IO) | PM2, 1 process | port 5001 | port 5003 |
| admin-api | PM2, 1 process | port 5002 | port 5004 |
| admin-web (React SPA) | static, Nginx | yes | yes |
| user-web (Astro) | static, Nginx | yes | yes |
| MongoDB + Redis | cloud, not on the droplet | dev DB + dev Redis | staging DB + staging Redis |

| Environment | Website | Admin panel | Game API | Admin API |
| --- | --- | --- | --- | --- |
| dev | dev.sultanxgame.com | admin-dev.sultanxgame.com | api-dev.sultanxgame.com | admin-api-dev.sultanxgame.com |
| staging | sultanxgame.com + www | admin-staging.sultanxgame.com | api-staging.sultanxgame.com | admin-api-staging.sultanxgame.com |

There is no production server yet, so `sultanxgame.com` serves the **staging** website build. Dev and admin hostnames send `X-Robots-Tag: noindex`.

The two Redis instances must be separate: user-api uses the fixed key prefix `driftgame:` for queues, sessions, presence and the Socket.IO adapter.

```
/var/www/sultanx/
  ecosystem.config.js   deploy.sh   migrate.sh
  incoming/             (CI uploads the bundle here)
  secrets/              (optional key files, chmod 600)
  dev/      user-api/ admin-api/ admin-web/ user-web/   each: releases/<git-sha>/ + current -> releases/<git-sha>
  staging/  (same)
```

**Deploy flow:** the branch picks the environment. Opening or updating a PR runs nothing (saves Actions minutes; run tests, lint and build locally). Push to `dev` (including a merged PR) → build once, pack one bundle (both APIs with production `node_modules`, plus `src/**/*.json` and `scripts/*.mjs` so migrations and their dry-run / cache-clear helpers run from the release folder; admin-web and user-web built for dev only), deploy to dev only. Push to `staging` → the same for staging only. **Actions → CI/CD → Run workflow** on `dev` or `staging` does the same as a push. Nothing runs on `main` until production gets its own workflow. `deploy.sh` switches `current`, restarts the two APIs, checks `/health` and `/health-check`, and switches back if they fail. Migrations are never run by CI.

## 2. Before you start

- Your SSH public key, GoDaddy access for `sultanxgame.com`, admin access to the GitHub repo.
- Dev MongoDB + dev Redis, staging MongoDB + staging Redis.
- All env values for user-api and admin-api for both environments.
- An email address for Let's Encrypt notices.

## 3. Server setup

Replace `<IP>` with the droplet's Reserved IP.

**Step 1 – Droplet.** Ubuntu 24.04 x64, Basic Regular 1 GB / 1 vCPU / 25 GB, region closest to MongoDB/Redis, SSH key login, Monitoring on. Assign a **Reserved IP**. `ssh root@<IP>`.

**Step 2 – Base setup, swap, firewall** (as root):

```bash
apt update && apt -y upgrade
timedatectl set-timezone UTC
apt -y install ufw fail2ban curl rsync

fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf && sysctl --system

ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
systemctl enable --now fail2ban

cat > /etc/ssh/sshd_config.d/99-hardening.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
sshd -t && systemctl restart ssh   # then confirm `ssh root@<IP>` works from a second window
```

**Step 3 – Node 24, PM2, Nginx, Certbot:**

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh && bash /tmp/nodesource_setup.sh
apt -y install nodejs && node -v
npm install -g pm2
apt -y install nginx certbot python3-certbot-nginx
rm -f /etc/nginx/sites-enabled/default
```

**Step 4 – deploy user, folders, CI key, PM2 at boot:**

```bash
adduser --disabled-password --gecos "" deploy
mkdir -p /var/www/sultanx/incoming /var/www/sultanx/secrets
for env in dev staging; do for app in user-api admin-api admin-web user-web; do
  mkdir -p /var/www/sultanx/$env/$app/releases; done; done
chown -R deploy:deploy /var/www/sultanx
chmod 755 /var/www/sultanx && chmod 700 /var/www/sultanx/incoming /var/www/sultanx/secrets

mkdir -p -m 700 /home/deploy/.ssh
cat /root/.ssh/authorized_keys >> /home/deploy/.ssh/authorized_keys
ssh-keygen -t ed25519 -N "" -C "github-actions-sultanx" -f /root/ci_key
cat /root/ci_key.pub >> /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
cat /root/ci_key   # paste into GitHub secret DROPLET_SSH_KEY, then: rm /root/ci_key /root/ci_key.pub

env PATH=$PATH:/usr/bin pm2 startup systemd -u deploy --hp /home/deploy
cat > /etc/logrotate.d/pm2-deploy <<'EOF'
/home/deploy/.pm2/logs/*.log {
  daily
  rotate 7
  compress
  missingok
  notifempty
  copytruncate
}
EOF
```

> Always run `pm2` as `deploy` (`sudo -iu deploy` or `ssh deploy@<IP>`). Running it as root starts a second, empty PM2.

## 4. Apps, secrets and scripts

**Step 5 – Allowlists.** Add the Reserved IP to the dev and staging MongoDB network access lists and to each Redis allowlist. Check that neither environment points at the production database.

**Step 6 – `ecosystem.config.js`.** As `deploy`, create `/var/www/sultanx/ecosystem.config.js` from `infra/droplet/ecosystem.example.js`, fill in every value, `chmod 600`. Rules:

- `ACCESS_TOKEN_SECRET` is the same for the two APIs of one environment, and different between dev and staging.
- `NODE_ENV`: `development` for dev, `staging` for staging.
- admin-api `GAME_API_URL` must be the **https** game API URL (with `HTTPS_ONLY=true`, plain HTTP gets 426).
- A variable that is a file path (e.g. a Google Play service account) points to a file in `/var/www/sultanx/secrets/` (chmod 600).

**Step 7 – Scripts.** Copy `infra/droplet/deploy.sh` and `migrate.sh` to `/var/www/sultanx/`, owner `deploy`, `chmod 750`. They must keep LF line endings (`.gitattributes` enforces this in git).

## 5. Domain and HTTPS

**Step 8 – GoDaddy DNS** (TTL 600), all pointing at `<IP>`: A `@`, CNAME `www` → `@`, A `dev`, `admin-dev`, `api-dev`, `admin-api-dev`, `admin-staging`, `api-staging`, `admin-api-staging`. Remove older records for the same names. Changing `@` moves the public website to this droplet.

**Step 9 – Nginx** (as root): copy the four files from `infra/droplet/nginx/` to the paths in the table at the top, then:

```bash
ln -s /etc/nginx/sites-available/sultanx-dev /etc/nginx/sites-enabled/
ln -s /etc/nginx/sites-available/sultanx-staging /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

APIs answer 502 and sites 404 until the first deploy.

**Step 10 – Certbot**, once every name resolves to the droplet:

```bash
certbot --nginx --cert-name sultanx \
  -d sultanxgame.com -d www.sultanxgame.com \
  -d dev.sultanxgame.com -d admin-dev.sultanxgame.com \
  -d api-dev.sultanxgame.com -d admin-api-dev.sultanxgame.com \
  -d admin-staging.sultanxgame.com -d api-staging.sultanxgame.com \
  -d admin-api-staging.sultanxgame.com \
  --redirect --agree-tos --no-eff-email -m <your-email>
certbot renew --dry-run
```

Adding a name later: DNS record + server block, then the same command with the extra `-d` and `--expand`. Let's Encrypt allows 5 failures per hour, so fix DNS before retrying.

## 6. GitHub (step 11)

Repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
| --- | --- |
| `DROPLET_SSH_KEY` | private key from step 4 |
| `DROPLET_HOST` | Reserved IP |
| `DROPLET_KNOWN_HOSTS` | the line from `ssh-keyscan -t ed25519 <IP>` that starts with the IP |

No app secrets go into GitHub. Anyone who can push to `staging` deploys staging. On GitHub Team/Pro: protect the `staging` branch (PR required) or give the `staging` environment a required reviewer.

Not in CI yet: admin-api unit tests (49 pre-existing failures) and lint for admin-api, admin-web and user-web. Add each after a clean run.

Optional, needs a public repo or GitHub Pro/Team: a ruleset on `dev` and `staging` requiring a PR and the **Build and test** check.

## 7. First deploy and checks (step 12)

1. Push `dev` (with `.github/workflows/ci-cd.yml`). Build takes ~6–10 min, then Deploy to dev starts the dev APIs.
2. On failure, read the red step; for app errors, `sudo -iu deploy pm2 logs user-api-dev --lines 100`.
3. Run dev migrations (section 8). New, empty databases also need the game config data (copy it or run seed scripts).
4. Merge `dev` into `staging` and push it, then run staging migrations.

```bash
sudo -iu deploy pm2 ls                                                                   # 4 apps online
curl -s -o /dev/null -w "%{http_code}\n" https://api-dev.sultanxgame.com/health            # 200
curl -s https://api-dev.sultanxgame.com/health/ready
curl -s -o /dev/null -w "%{http_code}\n" https://admin-api-dev.sultanxgame.com/health-check # 200
curl -sI http://api-dev.sultanxgame.com/health | head -1                                  # 301
curl -sI https://dev.sultanxgame.com | grep -i x-robots                                   # noindex
free -h
certbot certificates
```

Also: same checks for staging; admin panels log in without CORS errors; an admin action that calls the game API works; a Unity build on `api-dev` logs in and Socket.IO stays connected; after `sudo reboot` all 4 apps come back; after the second deploy, try one rollback.

## 8. Day-to-day

As `deploy`:

```bash
# Migrations (status first)
/var/www/sultanx/migrate.sh dev user-api status
/var/www/sultanx/migrate.sh dev user-api up
/var/www/sultanx/migrate.sh dev admin-api up
# Staging migration BEFORE its deploy, from the dev release of the same commit
/var/www/sultanx/migrate.sh staging user-api up /var/www/sultanx/dev/user-api/current

# Rollback (all 4 apps of one environment; migrations are not undone)
ls -1t /var/www/sultanx/dev/user-api/releases
/var/www/sultanx/deploy.sh dev <previous-sha> --rollback

# Env change
nano /var/www/sultanx/ecosystem.config.js
pm2 startOrReload /var/www/sultanx/ecosystem.config.js --only user-api-dev --update-env

# Logs
pm2 logs user-api-dev
pm2 logs admin-api-staging --err --lines 200

# Free ~400-500 MB when nobody tests staging (crons stop too; a staging deploy starts them again)
pm2 stop user-api-staging admin-api-staging
```

## 9. Monitoring and upgrading to 2 GB

Expected use: ~150 MB system, user-api ~200–350 MB each, admin-api ~120–200 MB each → ~0.8–1.25 GB, so some of it is in swap. Not for load tests (run those locally).

DigitalOcean alert policies: memory > 90% for 10 min, disk > 80%, CPU > 90% for 10 min.

Upgrade when swap stays above ~500 MB, the restart count in `pm2 ls` keeps rising, or `journalctl -k | grep -i oom` shows kills. Power off → Resize → **CPU and RAM only** → 2 GB → power on (~1 min). Then raise the limits in `ecosystem.config.js` (user-api 512 / `600M`, admin-api 256 / `320M`) and `pm2 startOrReload /var/www/sultanx/ecosystem.config.js --update-env`.

Limits: one droplet for both environments; each deploy restarts the APIs (a few seconds, Socket.IO reconnects; user-api can't run 2 copies because its crons and queue workers would run twice); port 22 is open to the internet, protected by key-only login and fail2ban.

## 10. Open points

- Retire the old `sultanX-alpha` droplet, Render services and any Cloudflare Pages copy of the website once this droplet passes section 7.
- Keep a copy of `ecosystem.config.js` in a password manager; it's the only droplet file that can't be rebuilt from git.
- Production is not on this droplet and needs its own plan.
