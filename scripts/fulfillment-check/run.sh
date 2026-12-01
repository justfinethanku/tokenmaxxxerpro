#!/usr/bin/env bash
# Fulfillment report: build the standalone server, check the function traces,
# start the server with a throwaway signing key and the PayPal stand-in, and
# walk the buyer journey over HTTP. Needs `npm ci` first. No secrets, no
# PayPal account and no live payment: the stand-in refuses the live host.
#   bash scripts/fulfillment-check/run.sh            # build, then check
#   SKIP_BUILD=1 bash scripts/fulfillment-check/run.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
here="$PWD/scripts/fulfillment-check"
port="${FULFILLMENT_PORT:-3100}"
status=0

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  FULFILLMENT_CHECK_STANDALONE=1 npm run build || exit 2
fi

node "$here/trace.mjs" || status=1

# Run the server from a folder outside the project. Inside it, Node would
# find a package the trace left out by climbing into the project's own
# node_modules, and the Nov 6 failure would pass. A Vercel function has no
# parent node_modules either.
outside="$(mktemp -d)"
server="$outside/app"
cp -R .next/standalone "$server"
cp -R public "$server/" 2>/dev/null || true
mkdir -p "$server/.next" && cp -R .next/static "$server/.next/"

log="$(mktemp)"
(
  cd "$server" &&
  exec env -i PATH="$PATH" HOME="${HOME:-/tmp}" \
    NODE_ENV=production PORT="$port" HOSTNAME=127.0.0.1 \
    DOWNLOAD_TOKEN_SECRET="fulfillment-report-$(date +%s%N)" \
    PAYPAL_ENVIRONMENT=sandbox PAYPAL_CLIENT_ID=stand-in PAYPAL_CLIENT_SECRET=stand-in \
    node --import "$here/paypal-stand-in.mjs" server.js
) >"$log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; rm -rf "$outside"' EXIT

for _ in $(seq 1 60); do
  curl -fsS -o /dev/null "http://127.0.0.1:$port/" 2>/dev/null && break
  if ! kill -0 "$pid" 2>/dev/null; then echo "server exited:"; cat "$log"; exit 2; fi
  sleep 0.5
done

FULFILLMENT_BASE_URL="http://127.0.0.1:$port" node "$here/journey.mjs" || status=1
if [ "$status" -ne 0 ]; then echo "--- server log"; tail -n 40 "$log"; fi
exit "$status"
