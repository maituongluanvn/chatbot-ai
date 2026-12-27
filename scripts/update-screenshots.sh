#!/bin/sh
# Compares the screens with tests/e2e/screenshots, using the Linux browser that CI has.
# Add --update-snapshots=all after a wanted change, then look at the new pictures.
# The apps must be running (docker compose up).
set -eu
cd "$(dirname "$0")/.."
version=$(pnpm exec playwright --version | cut -d' ' -f2)
app=$(docker compose ps --quiet dev)
# The browser container cannot call Docker, so sign the users in here (see global-setup.ts).
mkdir -p test-results
docker compose exec -T dev node apps/api/scripts/seed-sessions.ts 200 --mock-only > test-results/.sessions.json
exec docker run --rm --init --ipc=host --network "container:$app" \
  --volume "$PWD:/work" --workdir /work --env SCREENSHOTS=1 \
  "mcr.microsoft.com/playwright:v$version-noble" \
  node node_modules/@playwright/test/cli.js test screenshots.spec.ts \
  --workers=1 --reporter=line --output=/tmp/results "$@"
