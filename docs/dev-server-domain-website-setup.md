# Dev server + domain + website setup (sultanxgame.com)

Runbook for the existing DigitalOcean droplet. It covers the **dev backend** and the **website** only. Prod (`api.sultanxgame.com`) comes later and reuses Steps 5 to 7.

## Target

| URL                                  | Serves                                            | How                                  |
| ------------------------------------ | ------------------------------------------------- | ------------------------------------ |
| `https://sultanxgame.com`            | Website, Arabic (default, `/`) and English (`/en/`) | Nginx serves the Astro static build  |
| `https://www.sultanxgame.com`        | Redirect to `https://sultanxgame.com`             | Nginx 301                            |
| `https://api-dev.sultanxgame.com`    | Dev backend (REST + Socket.IO)                    | Nginx proxies to PM2 on `127.0.0.1:5001` |
| `http://<droplet-ip>/dev/` (old)     | Kept for now so current Unity builds keep working | Remove after Unity switches          |

One Let's Encrypt certificate covers all three names. Certbot renews it automatically.

Placeholders used below. Replace them with your own values:

- `<DROPLET_IP>`: the droplet's public IPv4 (DigitalOcean > Droplets)
- `<deploy-user>`: the Linux user that runs PM2 (not `root`)
- `5001`: the dev backend port. Check it with `pm2 ls` and the `PORT` in the dev `ecosystem.config.js`.

---

## Step 1. DNS records (do this first: it can take minutes to hours to spread)

Wherever the DNS for `sultanxgame.com` is managed, add:

| Type | Name (host) | Value          | TTL  |
| ---- | ----------- | -------------- | ---- |
| A    | `@`         | `<DROPLET_IP>` | 3600 |
| A    | `www`       | `<DROPLET_IP>` | 3600 |
| A    | `api-dev`   | `<DROPLET_IP>` | 3600 |

- Remove any existing `A`, `AAAA` or `CNAME` records for `@` and `www` (registrars often add a "parking" record). An old `AAAA` record breaks Certbot.
- **GoDaddy DNS (current setup, works as is):** My Products > `sultanxgame.com` > DNS > DNS Records. Edit the existing `A @` record (value `Parked` or a GoDaddy IP) to `<DROPLET_IP>`. The default `CNAME www → @` (or `sultanxgame.com`) can stay, since it already follows `@`; otherwise replace it with the `A www` record. Add `A api-dev`. Turn off **Forwarding** for the domain if it's on. The nameservers must still be GoDaddy's (`nsXX.domaincontrol.com`).
- If you want DigitalOcean to manage DNS: DigitalOcean > Networking > Domains > add `sultanxgame.com`, create the records above there, then at the registrar set the nameservers to `ns1.digitalocean.com`, `ns2.digitalocean.com`, `ns3.digitalocean.com`.
- If the DNS is on Cloudflare: set the three records to **DNS only** (grey cloud) for now. The orange proxy breaks the Certbot HTTP check and adds a second TLS layer.

Check from your PC (all three must print the droplet IP before Step 6):

```powershell
nslookup sultanxgame.com 8.8.8.8
```

```powershell
nslookup www.sultanxgame.com 8.8.8.8
```

```powershell
nslookup api-dev.sultanxgame.com 8.8.8.8
```

## Step 2. Droplet basics (SSH in as `<deploy-user>`)

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx certbot python3-certbot-nginx
free -h            # 512 MB droplet: confirm swap exists (1-2 GB). If "Swap: 0B", add it:
# sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
# echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Firewall: only SSH, HTTP and HTTPS are open to the internet. The backend port stays private behind Nginx.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw deny 5001
sudo ufw enable
sudo ufw status
```

If you also use a DigitalOcean Cloud Firewall, open 22, 80 and 443 there too.

## Step 3. Website folders on the droplet

Releases plus a `current` symlink, so a bad upload can be rolled back by moving the symlink.

```bash
sudo mkdir -p /var/www/sultanx-website/releases
sudo chown -R <deploy-user>:<deploy-user> /var/www/sultanx-website
```

## Step 4. Build and upload the website (on your PC)

In `E:\Nischay Work\SultanXWebsite`, build with the real domain so the sitemap and canonical links point at it:

```powershell
$env:SITE_URL = "https://sultanxgame.com"; npm run build
```

Upload with WinSCP:

1. Create `/var/www/sultanx-website/releases/<yyyymmdd-hhmm>/` (for example `20261201-1530`).
2. Upload the **contents** of `dist\` into it, so that `index.html` sits directly inside that folder (about 46 MB, mostly the trailer video).
3. On the droplet, point `current` at it:

```bash
ln -sfn /var/www/sultanx-website/releases/<yyyymmdd-hhmm> /var/www/sultanx-website/current
ls -l /var/www/sultanx-website/current/index.html
```

Rollback: run the same `ln -sfn` against the previous release folder. Nginx doesn't need a reload.

## Step 5. Nginx config

### 5a. Website: `/etc/nginx/sites-available/sultanx-website`

```nginx
# www -> apex
server {
    listen 80;
    server_name www.sultanxgame.com;
    return 301 https://sultanxgame.com$request_uri;
}

server {
    listen 80;
    server_name sultanxgame.com;

    root /var/www/sultanx-website/current;
    index index.html;

    # Pre-launch lock (see Step 8). Remove both lines when Ashish approves go-live.
    auth_basic "Sultan X preview";
    auth_basic_user_file /etc/nginx/.htpasswd-sultanx;

    # Astro static output: /en/ -> /en/index.html, /about -> /about/index.html
    location / {
        try_files $uri $uri/ $uri.html =404;
    }
    error_page 404 /404.html;

    # Hashed build assets: cache for a year
    location /_astro/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    # Video / images: cache a week, allow range requests (Nginx does them by default)
    location ~* \.(mp4|webm|png|jpg|jpeg|webp|avif|svg|woff2)$ {
        expires 7d;
        add_header Cache-Control "public";
        try_files $uri =404;
    }

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml text/xml application/xml;
}
```

### 5b. Dev API: `/etc/nginx/sites-available/sultanx-api-dev`

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name api-dev.sultanxgame.com;

    client_max_body_size 5m;    # keep at or above HTTP_BODY_LIMIT_BYTES

    location / {
        proxy_pass http://127.0.0.1:5001;
        proxy_http_version 1.1;

        # Socket.IO websocket upgrade
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_read_timeout 120s;    # long-lived sockets; Socket.IO pings every ~25 s
        proxy_send_timeout 120s;
    }
}
```

There's no path prefix here: the API sees `/auth/...` and `/socket.io/` directly, just as it does locally. **Leave your existing `/dev/` config as it is** until the Unity builds move over (Step 9).

> If the `map $http_upgrade` block already exists in your old `/dev/` config, don't add it again. Nginx refuses duplicate maps. Run `grep -rn "connection_upgrade" /etc/nginx/` first.

### 5c. Enable and test

```bash
sudo ln -s /etc/nginx/sites-available/sultanx-website /etc/nginx/sites-enabled/
sudo ln -s /etc/nginx/sites-available/sultanx-api-dev /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Create the pre-launch password (Step 8 explains why):

```bash
sudo apt install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd-sultanx sultanx
```

## Step 6. HTTPS (Let's Encrypt)

Only after Step 1 shows the droplet IP for all three names:

```bash
sudo certbot --nginx -d sultanxgame.com -d www.sultanxgame.com -d api-dev.sultanxgame.com
```

- Enter an email for expiry notices, accept the terms, and choose **redirect** (HTTP → HTTPS).
- Certbot edits both server blocks to add `listen 443 ssl` and a port-80 redirect.
- Auto-renewal check: `sudo certbot renew --dry-run`. `systemctl list-timers | grep certbot` should list the timer.

## Step 7. Backend env for HTTPS behind Nginx

Edit the **dev** app's `env` block in the droplet's `ecosystem.config.js`. Don't commit this file. Add or change:

```js
TRUST_PROXY: '1',          // one proxy hop (Nginx on the same box); needed for real client IPs + rate limits
HTTPS_ONLY: 'true',        // reject non-HTTPS requests (/health is exempt); requires TRUST_PROXY
SOCKET_ALLOWED_ORIGINS: '',// leave empty: Unity sends no Origin. Only add https://... if a browser client needs the API
```

Leave `PORT`, the Mongo and Redis settings, and `NODE_ENV` as they are.

> **The old `http://<ip>/dev/` path stops working** with `HTTPS_ONLY=true`, because it is plain HTTP. Choose one:
> - Switch Unity to `https://api-dev...` first, then turn on `HTTPS_ONLY` (recommended), **or**
> - Keep `HTTPS_ONLY: 'false'` during the overlap and set it to `'true'` once Unity has moved over.
>
> `TRUST_PROXY: '1'` is safe to set right away.

Apply the change. `--update-env` is required, or PM2 keeps the old values:

```bash
pm2 restart <dev-app-name> --update-env
pm2 logs <dev-app-name> --lines 50     # look for the listen line and no Zod env errors
pm2 save
```

## Step 8. Website go-live gate

The site still uses game-canvas art that is approved for **preview only**, and going live needs Ashish's OK. Keep the `auth_basic` lock from 5a until both are true:

1. Ashish approves the content.
2. Smit's final cleared art has replaced the preview art.

Then remove the two `auth_basic` lines, run `sudo nginx -t && sudo systemctl reload nginx`, and submit `https://sultanxgame.com/sitemap-index.xml` in Google Search Console.

Also note: the planned website backend (contact/waitlist form, `/admin`) was designed for Cloudflare Pages Functions + D1. On the droplet it needs a different design: a small Node service behind Nginx, or routes in an existing backend. Decide that before website build step 4.

## Step 9. Verify

From your PC:

```powershell
curl.exe -s https://api-dev.sultanxgame.com/health
```

```powershell
curl.exe -s https://api-dev.sultanxgame.com/health/ready
```

```powershell
curl.exe -sI http://api-dev.sultanxgame.com/health
```

(The last one should return `301` to https.)

```powershell
curl.exe -s "https://api-dev.sultanxgame.com/socket.io/?EIO=4&transport=polling"
```

(It should start with `0{"sid":` and `"upgrades":["websocket"]`.)

```powershell
curl.exe -sI https://www.sultanxgame.com
```

(It should return `301` to `https://sultanxgame.com/`.)

In a browser, open `https://sultanxgame.com` and `https://sultanxgame.com/en/` and log in with the preview password. Check the padlock, the trailer video and the Arabic/English switch.

On SSL Labs (`ssllabs.com/ssltest`), `api-dev.sultanxgame.com` should get an A grade. iOS App Transport Security needs TLS 1.2+, which Certbot's defaults already cover.

## Step 10. Unity switch-over

Tell the Unity team:

| Setting        | Old                                      | New                                  |
| -------------- | ---------------------------------------- | ------------------------------------ |
| API base URL   | `http://<DROPLET_IP>/dev`                | `https://api-dev.sultanxgame.com`    |
| Socket.IO URL  | `http://<DROPLET_IP>` + path `/dev/socket.io` | `https://api-dev.sultanxgame.com` + path `/socket.io` (default) |

After every dev build uses the new URL:

1. Set `HTTPS_ONLY: 'true'` (if it isn't set yet), then run `pm2 restart <dev-app-name> --update-env`.
2. Remove the old `/dev/` location from the IP-based Nginx config and reload Nginx.
3. Optional: make the default server (bare IP) return `444` so the droplet IP no longer serves anything.

## Step 11. Later (not part of this pass)

- **Google Play RTDN** (dev): create a Pub/Sub push subscription to `https://api-dev.sultanxgame.com/iap/google/rtdn`, then set `IAP_RTDN_AUDIENCE` and `IAP_RTDN_SERVICE_ACCOUNT_EMAIL` in the dev env. Until then that route returns 404.
- **Prod**: add an `A api` record, copy 5b as `sultanx-api` pointing at the prod port, run `certbot --nginx -d api.sultanxgame.com`, and apply the same Step 7 env. A separate prod droplet with at least 2 GB RAM is still recommended before alpha.
- **Website deploys**: repeat Step 4. Delete old release folders now and then, keeping the last 3.

## Checklist

- [ ] DNS A records `@`, `www`, `api-dev` → droplet IP; no stray AAAA/parking records
- [ ] Swap present, ufw allows only 22/80/443
- [ ] Website built with `SITE_URL=https://sultanxgame.com`, uploaded to `releases/<stamp>`, `current` symlinked
- [ ] Nginx `sultanx-website` + `sultanx-api-dev` enabled, `nginx -t` OK
- [ ] Pre-launch basic auth on the website
- [ ] Certbot certificate for all three names, renew dry-run OK
- [ ] Dev ecosystem: `TRUST_PROXY=1`; `HTTPS_ONLY` per Step 7; `pm2 restart --update-env`; `pm2 save`
- [ ] `/health`, `/health/ready` and socket polling OK over HTTPS
- [ ] Unity team given the new dev URLs; old `/dev/` path removed afterwards
