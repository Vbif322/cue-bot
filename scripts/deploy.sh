#!/usr/bin/env bash
# Deploy cue-bot: build locally, ship only the artifacts, activate on the server.
#
#   npm run deploy                 # deploy origin/master (or DEPLOY_REF)
#   npm run deploy -- <git-ref>    # deploy any commit/branch/tag, e.g. HEAD
#   npm run deploy:rollback        # switch the server back to the previous release
#
# The build is made from a clean `git archive` of the ref (uncommitted changes and
# local dist/ never leak into a release). Before building, that same checkout must
# pass the CI gate: lint, typecheck, unit + integration tests with coverage
# thresholds (integration needs a running Docker). Nothing touches the server until
# they pass. DEPLOY_SKIP_CHECKS=1 skips them — emergencies only.
# Settings: deploy/deploy.env (see deploy/deploy.env.example). Server side: deploy/remote.sh.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

if [ -f deploy/deploy.env ]; then
  # shellcheck source=/dev/null
  . deploy/deploy.env
fi
: "${DEPLOY_HOST:?set DEPLOY_HOST in deploy/deploy.env (ssh host or alias)}"
: "${DEPLOY_PATH:?set DEPLOY_PATH in deploy/deploy.env (absolute path on the server)}"
DEPLOY_SERVICE=${DEPLOY_SERVICE:-cuebot.service}
DEPLOY_KEEP=${DEPLOY_KEEP:-5}
case "$DEPLOY_PATH" in /*) ;; *) echo "DEPLOY_PATH must be absolute" >&2; exit 1 ;; esac

# One ssh connection for the whole run (one password/2FA prompt, faster steps).
ctl=$(mktemp -d)
work=""
ssh_opts=(-o ControlMaster=auto -o "ControlPath=$ctl/%C" -o ControlPersist=120)
cleanup() {
  ssh "${ssh_opts[@]}" -O exit "$DEPLOY_HOST" 2>/dev/null || true
  rm -rf "$ctl" ${work:+"$work"}
}
trap cleanup EXIT
remote() { ssh "${ssh_opts[@]}" "$DEPLOY_HOST" "$@"; }
# With a tty: sudo on the server may ask for a password.
remote_tty() { ssh -t "${ssh_opts[@]}" "$DEPLOY_HOST" "$@"; }

if [ "${1:-}" = "--rollback" ]; then
  remote_tty "bash '$DEPLOY_PATH/current/deploy/remote.sh' rollback '$DEPLOY_PATH' '$DEPLOY_SERVICE'"
  exit
fi

ref=${1:-${DEPLOY_REF:-origin/master}}
git fetch --quiet origin
sha=$(git rev-parse --verify --quiet "$ref^{commit}") || { echo "Unknown ref: $ref" >&2; exit 1; }
short=$(git rev-parse --short "$sha")
id="$(date -u +%Y%m%d-%H%M%S)-$short"  # UTC: ids sort chronologically from any machine
echo "==> Deploying $ref ($short: $(git log -1 --format=%s "$sha")) as release $id"

checks=1
if [ "${DEPLOY_SKIP_CHECKS:-}" = "1" ]; then
  checks=""
  echo "    WARNING: DEPLOY_SKIP_CHECKS=1 — lint and tests are skipped"
elif ! docker info >/dev/null 2>&1; then
  # Fail before the slow install, not halfway through the tests.
  echo "ERROR: Docker is not reachable — integration tests need it (npm run db:up starts it)." >&2
  echo "       DEPLOY_SKIP_CHECKS=1 deploys without tests (emergencies only)." >&2
  exit 1
fi

echo "==> [1/6] Installing dependencies in a clean checkout"
work=$(mktemp -d)
src="$work/src"
mkdir -p "$src"
git archive "$sha" | tar -x -C "$src"
(cd "$src" && npm ci --no-audit --no-fund --loglevel=error)

echo "==> [2/6] Checks: lint, typecheck, unit + integration tests"
if [ -n "$checks" ]; then
  # Same gate as .github/workflows/ci.yml. Runs before the server's build-time
  # values are exported below, so the tests see the same env as in CI.
  (
    cd "$src"
    npm run lint
    npx tsc --noEmit
    npm run test:coverage
  ) || { echo "ERROR: checks failed for $short — nothing was deployed." >&2; exit 1; }
else
  echo "    skipped"
fi

echo "==> [3/6] Reading build-time settings from $DEPLOY_HOST:$DEPLOY_PATH/shared/.env"
# The landing bakes these into static HTML; take them from the production .env so the
# build never picks up local dev values. Only these keys leave the server.
remote "test -f '$DEPLOY_PATH/shared/.env'" ||
  { echo "ERROR: $DEPLOY_PATH/shared/.env not found on the server (see README, «Деплой»)" >&2; exit 1; }
build_keys=(PUBLIC_BASE_URL ADMIN_BASE_URL LANDING_BASE_URL BOT_USERNAME LANDING_CONTACT_URL)
unset "${build_keys[@]}"
while IFS= read -r line; do
  key=${line%%=*}
  value=${line#*=}
  value=${value%\"}; value=${value#\"}; value=${value%\'}; value=${value#\'}
  export "$key=$value"
done < <(remote "grep -E '^($(IFS='|'; echo "${build_keys[*]}"))=' '$DEPLOY_PATH/shared/.env'" || true)

echo "==> [4/6] Building"
(
  cd "$src"
  npm run build
  npm run build:admin
  npm run build:app
  if [ -n "${LANDING_BASE_URL:-}" ]; then
    npm run build:landing
  else
    echo "    LANDING_BASE_URL is not set on the server — skipping the landing"
  fi
)

echo "==> [5/6] Packing and uploading"
stage="$work/release"
mkdir -p "$stage/admin" "$stage/app" "$stage/landing" "$stage/deploy"
cp -r "$src/build" "$src/drizzle" "$src/package.json" "$src/package-lock.json" "$stage/"
cp -r "$src/admin/dist" "$stage/admin/"
cp -r "$src/app/dist" "$stage/app/"
if [ -d "$src/landing/dist" ]; then cp -r "$src/landing/dist" "$stage/landing/"; fi
cp "$src/deploy/remote.sh" "$stage/deploy/"
echo "$sha" > "$stage/REVISION"
tar -czf "$work/release.tgz" -C "$stage" .
echo "    $(du -h "$work/release.tgz" | cut -f1) -> $DEPLOY_PATH/releases/$id"
remote "mkdir -p '$DEPLOY_PATH/releases/$id' && tar -xzf - -C '$DEPLOY_PATH/releases/$id'" < "$work/release.tgz"

echo "==> [6/6] Activating on the server"
remote_tty "bash '$DEPLOY_PATH/releases/$id/deploy/remote.sh' activate '$DEPLOY_PATH' '$id' '$DEPLOY_SERVICE' '$DEPLOY_KEEP'"

echo
echo "==> Done: $id is live. Logs: ssh $DEPLOY_HOST journalctl -u $DEPLOY_SERVICE -f"
