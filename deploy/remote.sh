#!/usr/bin/env bash
# Server side of the deploy. Shipped inside every release and invoked over ssh by
# scripts/deploy.sh — not meant to be run by hand (except `rollback`, see README).
#
#   remote.sh activate <base> <release-id> <service> <keep>
#   remote.sh rollback <base> <service>
#
# Layout under <base>:
#   shared/.env            production env (the only state kept between releases)
#   releases/<id>/         one unpacked artifact each: build/, admin/dist, app/dist,
#                          landing/dist, drizzle/, package*.json, node_modules/
#   current -> releases/<id>   what systemd runs (WorkingDirectory=<base>/current)
set -euo pipefail

cmd=${1:?usage: remote.sh activate|rollback ...}
base=${2:?base path required}
cd "$base"

# Project-local Node (<base>/node -> an unpacked nodejs.org tarball), shared by the deploy
# user and the systemd unit, so the server needs no global node. Falls back to PATH.
if [ -x "$base/node/bin/node" ]; then
  export PATH="$base/node/bin:$PATH"
fi
command -v node >/dev/null || { echo "ERROR: node not found: install it into $base/node (see README)" >&2; exit 1; }

# Switch `current` atomically: a rename over the old symlink, never a moment without one.
switch_current() {
  ln -sfn "releases/$1" current.tmp
  mv -Tf current.tmp current
}

# Restart the unit and wait for /api/health; non-zero if the app did not come up.
restart_and_check() {
  local service=$1 port
  echo "==> Restarting $service"
  sudo systemctl restart "$service"
  port=$(grep -E '^ADMIN_PORT=' shared/.env | tail -1 | cut -d= -f2- | tr -d "\"' ") || true
  port=${port:-3000}
  for _ in $(seq 1 30); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$port/api/health" 2>/dev/null; then
      echo "    Healthy: /api/health on :$port"
      return 0
    fi
    sleep 1
  done
  echo "ERROR: /api/health on :$port did not answer in 30s" >&2
  sudo systemctl status "$service" --no-pager -l | head -20 >&2 || true
  return 1
}

case "$cmd" in
  activate)
    id=${3:?release id required}
    service=${4:?service required}
    keep=${5:-5}
    release="releases/$id"
    [ -f shared/.env ] || { echo "ERROR: $base/shared/.env not found" >&2; exit 1; }

    echo "==> [1/5] Installing runtime dependencies"
    ln -sfn "$base/shared/.env" "$release/.env"
    # Root deps only: the workspaces (admin/app/landing/ui) are build-time and absent here.
    (cd "$release" && npm ci --omit=dev --workspaces=false --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error)

    echo "==> [2/5] Backing up database"
    mkdir -p "$HOME/backups"
    db_url=$(grep '^DATABASE_URL=' shared/.env | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//')
    [ -n "$db_url" ] || { echo "ERROR: DATABASE_URL not found in shared/.env" >&2; exit 1; }
    backup="$HOME/backups/cuebot-$(date +%F-%H%M%S).sql"
    pg_dump "$db_url" > "$backup"
    echo "    Backup: $backup ($(du -h "$backup" | cut -f1))"

    echo "==> [3/5] Running migrations"
    # Only replays the committed SQL (drizzle/); generation happens in dev.
    (cd "$release" && node --env-file=.env build/db/migrate.js)

    echo "==> [4/5] Switching current -> $id"
    previous=$(readlink current 2>/dev/null || true)
    switch_current "$id"
    if ! restart_and_check "$service"; then
      echo >&2
      echo "Release $id is live but unhealthy. Previous: ${previous:-none}." >&2
      echo "Roll back with: npm run deploy:rollback  (migrations are NOT reverted)" >&2
      exit 1
    fi

    echo "==> [5/5] Pruning old releases (keeping $keep)"
    current_id=$(basename "$(readlink current)")
    # Release ids start with a timestamp, so a plain sort is chronological.
    # shellcheck disable=SC2012
    ls -1 releases | sort | head -n "-$keep" | while read -r old; do
      [ "$old" = "$current_id" ] && continue
      rm -rf "releases/$old"
      echo "    Removed $old"
    done
    ;;

  rollback)
    service=${3:?service required}
    current_id=$(basename "$(readlink current)")
    target=$(ls -1 releases | sort | grep -B1 -x "$current_id" | head -n1 || true)
    if [ -z "$target" ] || [ "$target" = "$current_id" ]; then
      echo "ERROR: no release older than $current_id to roll back to" >&2
      exit 1
    fi
    echo "==> Rolling back $current_id -> $target (database migrations stay applied)"
    switch_current "$target"
    restart_and_check "$service"
    ;;

  *)
    echo "unknown command: $cmd" >&2
    exit 1
    ;;
esac
