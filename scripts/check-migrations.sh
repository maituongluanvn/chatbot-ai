#!/bin/sh
# Fails when a D1 migration that is already on the base branch was changed or removed.
# Wrangler records applied migrations by file name, so it never runs an edited one again,
# and databases that already applied it silently keep the old schema.
#
# Usage: git fetch origin master && sh scripts/check-migrations.sh [base-ref]
# The default base is origin/master. An old copy of it hides changes, so fetch first.
set -eu

base=${1:-origin/master}
cd "$(git rev-parse --show-toplevel)"

if ! merge_base=$(git merge-base "$base" HEAD); then
  echo "Cannot compare with '$base'. Fetch it first, with its history." >&2
  exit 1
fi

changed=$(git diff --name-only --no-renames --diff-filter=a "$merge_base" -- packages/db/migrations)
if [ -n "$changed" ]; then
  echo "These migrations are already on $base and must not change:" >&2
  printf '%s\n' "$changed" >&2
  echo "Restore them and add a new migration instead." >&2
  exit 1
fi
echo "No existing migration was changed."
