#!/usr/bin/env bash
# Install on the droplet as /var/www/sultanx/deploy.sh (owner deploy, chmod 750).
# deploy.sh <dev|staging> <git-sha>              unpack the uploaded bundle and switch to it
# deploy.sh <dev|staging> <git-sha> --rollback   switch back to a release already on disk
set -euo pipefail
ENV="$1"; SHA="$2"; MODE="${3:-deploy}"
BASE="${SULTANX_BASE:-/var/www/sultanx}"   # override only for testing
ROOT="$BASE/$ENV"
TGZ="$BASE/incoming/sultanx-$SHA.tgz"
APPS="user-api admin-api admin-web user-web"
KEEP=3

case "$ENV" in
  dev)     PORT_USER=5001; PORT_ADMIN=5002 ;;
  staging) PORT_USER=5003; PORT_ADMIN=5004 ;;
  *) echo "env must be dev or staging"; exit 1 ;;
esac

# 1. Unpack the bundle into releases/<sha>
if [ "$MODE" != "--rollback" ]; then
  TMP=$(mktemp -d)
  tar -xzf "$TGZ" -C "$TMP"
  for app in user-api admin-api; do
    rm -rf "$ROOT/$app/releases/$SHA"
    cp -a "$TMP/$app" "$ROOT/$app/releases/$SHA"
  done
  for app in admin-web user-web; do
    rm -rf "$ROOT/$app/releases/$SHA"
    cp -a "$TMP/$app-$ENV" "$ROOT/$app/releases/$SHA"
  done
  rm -rf "$TMP"
  # cp -a keeps the bundle's timestamps; stamp the deploy time so pruning keeps the newest releases
  for app in $APPS; do touch "$ROOT/$app/releases/$SHA"; done
fi

for app in $APPS; do
  [ -d "$ROOT/$app/releases/$SHA" ] || { echo "Missing $ROOT/$app/releases/$SHA"; exit 1; }
done

# 2. Remember the current releases, then switch the links (atomic rename)
declare -A PREV
for app in $APPS; do PREV[$app]=$(readlink "$ROOT/$app/current" || true); done
switch() { ln -sfn "$2" "$ROOT/$1/current.tmp" && mv -Tf "$ROOT/$1/current.tmp" "$ROOT/$1/current"; }
for app in $APPS; do switch "$app" "$ROOT/$app/releases/$SHA"; done

# 3. Restart this environment's two APIs (starts them on the first deploy)
pm2 startOrReload "$BASE/ecosystem.config.js" --only "user-api-$ENV,admin-api-$ENV" --update-env

# 4. Health check for up to 60 s; roll back if it fails
healthy() {
  for _ in $(seq 1 20); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$PORT_USER/health" \
       && curl -fsS -o /dev/null "http://127.0.0.1:$PORT_ADMIN/health-check"; then
      return 0
    fi
    sleep 3
  done
  return 1
}
if ! healthy; then
  echo "Health check FAILED for $ENV $SHA - switching back"
  for app in $APPS; do
    if [ -n "${PREV[$app]}" ]; then switch "$app" "${PREV[$app]}"; fi
  done
  pm2 startOrReload "$BASE/ecosystem.config.js" --only "user-api-$ENV,admin-api-$ENV" --update-env
  exit 1
fi
pm2 save

# 5. Keep the newest $KEEP releases (never delete the live one)
for app in $APPS; do
  live=$(readlink -f "$ROOT/$app/current")
  ls -1dt "$ROOT/$app/releases/"*/ | tail -n +$((KEEP + 1)) | while read -r d; do
    [ "$(readlink -f "$d")" = "$live" ] || rm -rf "$d"
  done
done
rm -f "$TGZ"
echo "Deployed $SHA to $ENV"
