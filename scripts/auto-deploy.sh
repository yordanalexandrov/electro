#!/usr/bin/env bash
# Runs on homesrv, from scripts/systemd/electro-deploy.timer: when origin/master
# has a new commit and its `ci` check on GitHub has passed, pulls it, rebuilds the
# container and checks /api/health. homesrv asks GitHub, so GitHub needs no access
# to homesrv. GitHub's API is asked only while a commit waits (60 calls an hour
# without a token). A commit that fails 3 times is left until the next one, or
# until scripts/deploy.sh.
#
#   scripts/auto-deploy.sh
set -euo pipefail

api=https://api.github.com/repos/yordanalexandrov/electro
health=http://127.0.0.1:18097/api/health
branch=master
tries=3

# in a function, so that bash has read all of it before the pull replaces this file
main() {
  cd "$(dirname "$0")/.."
  # shared with scripts/deploy.sh: never two deploys at once
  exec 9>.git/deploy.lock
  flock -n 9 || { echo "auto-deploy: върви друг deploy."; exit 0; }

  git fetch -q origin "$branch"
  local sha deployed failed='' count=0 ci
  sha=$(git rev-parse "origin/$branch")
  deployed=$(cat .git/deployed 2>/dev/null || true)
  [ "$sha" != "$deployed" ] || exit 0
  [ ! -f .git/deploy-failed ] || read -r failed count < .git/deploy-failed
  [ "$failed" = "$sha" ] || count=0
  [ "$count" -lt "$tries" ] || exit 0

  ci=$(curl -fsS --max-time 20 "$api/commits/$sha/check-runs?check_name=ci" |
    jq -r '[.check_runs[] | select(.app.slug == "github-actions")][0] | .conclusion // .status // "none"')
  [ "$ci" = success ] || { echo "auto-deploy: ${sha:0:7} чака, CI: $ci"; exit 0; }

  # counted before the try, so a deploy cut off by a timeout counts too
  echo "$sha $((count + 1))" > .git/deploy-failed
  [ "$(git branch --show-current)" = "$branch" ] || { echo "auto-deploy: ~/electro не е на $branch." >&2; exit 1; }
  git merge -q --ff-only "$sha"
  echo "auto-deploy: $(git log -1 --oneline)"
  docker compose up -d --build --quiet-pull

  for _ in $(seq 30); do
    if [[ $(curl -fsS --max-time 5 "$health" 2>/dev/null) == *'"ok":true'* ]]; then
      echo "$sha" > .git/deployed
      rm -f .git/deploy-failed
      echo "auto-deploy: ${sha:0:7} работи"
      exit 0
    fi
    sleep 2
  done
  echo "auto-deploy: $health не отговаря." >&2
  exit 1
}
main "$@"
