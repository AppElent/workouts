#!/usr/bin/env bash
# The watch app's client and outbox against a real dev deployment (APP-1180):
# pair a throwaway user with `watch.pair`, start a session, add an exercise,
# log a set through the outbox (and again, to prove it counts once), finish,
# and check that an unknown key is refused; then revoke the key. A session that
# an interrupted run left active is cancelled first: the watch API cannot finish
# an empty one, and it would refuse the next start.
#
#   apps/mobile/scripts/watch-e2e.sh [dev:<deployment>]
#
# Defaults to the shared dev deployment. Refuses anything but `dev:`: never
# production. Needs `pnpm exec convex login`. The key is never printed.
set -euo pipefail

DEPLOYMENT="${1:-dev:colorless-sturgeon-704}"
case "$DEPLOYMENT" in
dev:*) ;;
*)
  echo "Refusing: $DEPLOYMENT is not a dev deployment." >&2
  exit 1
  ;;
esac

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
IDENTITY='{"subject":"user_watch_e2e_app1180","name":"Watch E2E"}'
EXERCISE="shipped:exercise:barbell-bench-press"
INSTALL="watch-e2e-$(date +%s)"

convex_run() {
  (cd "$ROOT" && CONVEX_DEPLOY_KEY= CONVEX_DEPLOYMENT_TOKEN= CONVEX_DEPLOYMENT="$DEPLOYMENT" \
    node_modules/.bin/convex run --identity "$IDENTITY" "$@")
}

# Cancels the throwaway user's active session, if any. Prints nothing without one.
cancel_active() {
  local active id
  active="$(convex_run workoutSessions:getActive)"
  id="$(node -e 'console.log(JSON.parse(process.argv[1] || "null")?._id ?? "")' "$active")"
  [ -z "$id" ] && return 0
  convex_run workoutSessions:cancel "{\"id\":\"$id\"}" >/dev/null
  echo "cancelled leftover session $id"
}

cancel_active

ANSWER="$(convex_run watch:pair "{\"installId\":\"$INSTALL\",\"sessionId\":\"sess_watche2e1180\"}")"
DEVICE="$(node -e 'console.log(JSON.parse(process.argv[1]).deviceId)' "$ANSWER")"
SITE="$(node -e 'console.log(JSON.parse(process.argv[1]).siteUrl)' "$ANSWER")"
KEY="$(node -e 'console.log(JSON.parse(process.argv[1]).key)' "$ANSWER")"
unset ANSWER
echo "paired device $DEVICE on $SITE (key present)"

cleanup() {
  convex_run watch:revoke "{\"deviceId\":\"$DEVICE\"}" >/dev/null && echo "revoked $DEVICE"
  cancel_active
}
trap cleanup EXIT

cd "$ROOT/apps/mobile"
FOUNDRY_WATCH_E2E_KEY="$KEY" FOUNDRY_WATCH_E2E_SITE="$SITE" FOUNDRY_WATCH_E2E_EXERCISE="$EXERCISE" \
  swift test --package-path targets --scratch-path node_modules/.cache/watch-core --filter LiveTests
