#!/usr/bin/env bash
# Deploys master to homesrv (spec #27, §4.6): push, then on homesrv pull and
# `docker compose up -d --build`, then check /api/health over HTTPS at
# https://electro.<tailnet>.ts.net, the Tailscale Service svc:electro. The first
# run clones ~/electro; every run (re)applies the same `tailscale serve` config,
# which is idempotent.
#
#   scripts/deploy.sh            # DEPLOY_HOST overrides the ssh host (homesrv)
set -euo pipefail

host=${DEPLOY_HOST:-homesrv}
port=18097
service=electro
repo=https://github.com/yordanalexandrov/electro.git
branch=master

[ "$(git branch --show-current)" = "$branch" ] || { echo "deploy: пуска се само от $branch." >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "deploy: има незаписани промени; commit-ни ги първо." >&2; exit 1; }

echo "deploy: git push ($branch)"
git push origin "$branch"

echo "deploy: $host: pull и docker compose up -d --build"
ssh "$host" bash -s -- "$branch" "$repo" "$port" "$service" <<'REMOTE'
set -euo pipefail
branch=$1 repo=$2 port=$3 service=$4
[ -d ~/electro/.git ] || git clone -q "$repo" ~/electro
cd ~/electro
# shared with scripts/auto-deploy.sh: never two deploys at once
exec 9>.git/deploy.lock
flock -w 600 9 || { echo "deploy: друг deploy още върви." >&2; exit 1; }
git fetch -q origin
git checkout -q "$branch"
git pull -q --ff-only origin "$branch"
echo "deploy: $(git log -1 --oneline)"
# the bind mount must exist and belong to the user, or Docker makes it as root
mkdir -p data
docker compose up -d --build
# so that auto-deploy.sh does not deploy the same commit again
git rev-parse HEAD > .git/deployed
rm -f .git/deploy-failed
# The Service must be defined in the admin console and homesrv approved as its
# host; until then the command may wait on a prompt, so give up after 30 s and
# show what it printed.
if ! out=$(timeout 30 tailscale serve --yes --service="svc:$service" --https=443 "http://127.0.0.1:$port" 2>&1); then
  echo "deploy: tailscale serve не тръгна:" >&2
  echo "$out" >&2
  exit 1
fi
REMOTE

tailnet=$(ssh "$host" tailscale status --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).CurrentTailnet.MagicDNSSuffix))')
[ -n "$tailnet" ] || { echo "deploy: не намерих името на tailnet-а." >&2; exit 1; }
url="https://$service.$tailnet/api/health"

for _ in $(seq 30); do
  if body=$(curl -fsS --max-time 5 "$url" 2>/dev/null) && [[ $body == *'"ok":true'* ]]; then
    echo "deploy: $url → $body"
    exit 0
  fi
  sleep 2
done
echo "deploy: $url не отговаря." >&2
exit 1
