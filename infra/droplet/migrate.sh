#!/usr/bin/env bash
# Install on the droplet as /var/www/sultanx/migrate.sh (owner deploy, chmod 750). Run by hand, never by CI.
# migrate.sh <dev|staging> <user-api|admin-api> <status|up|down> [release-dir]
# Reads MONGODB_URI from ecosystem.config.js, so no secret is typed or printed.
set -euo pipefail
ENV="$1"; APP="$2"; CMD="$3"
DIR="${4:-/var/www/sultanx/$ENV/$APP/current}"
case "$CMD" in status|up|down) ;; *) echo "command must be status, up or down"; exit 1 ;; esac

URI="$(node -e '
  const c = require("/var/www/sultanx/ecosystem.config.js");
  const a = c.apps.find(x => x.name === process.argv[1]);
  if (!a || !a.env || !a.env.MONGODB_URI) { console.error("No MONGODB_URI for " + process.argv[1]); process.exit(1); }
  process.stdout.write(a.env.MONGODB_URI);
' "$APP-$ENV")"
export MONGODB_URI="$URI"

cd "$DIR"
echo "migrate-mongo $CMD for $APP ($ENV) using $DIR/migrations"
# migrate-mongo is a devDependency, so it isn't in the production node_modules.
npx --yes migrate-mongo@14.0.7 "$CMD"
