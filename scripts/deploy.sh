#!/usr/bin/env bash
# Deploys master to homesrv (spec #27, §4.6): push, then on homesrv pull and
# `docker compose up -d --build`, then check /api/health over HTTPS in
# Tailscale. The first run clones ~/electro; every run (re)applies the same
# `tailscale serve` config, which is idempotent.
#
#   scripts/deploy.sh            # DEPLOY_HOST overrides the ssh host (homesrv)
set -euo pipefail

host=${DEPLOY_HOST:-homesrv}
port=18097
repo=https://github.com/yordanalexandrov/electro.git
branch=master

[ "$(git branch --show-current)" = "$branch" ] || { echo "deploy: пуска се само от $branch." >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "deploy: има незаписани промени; commit-ни ги първо." >&2; exit 1; }

echo "deploy: git push ($branch)"
git push origin "$branch"

echo "deploy: $host: pull и docker compose up -d --build"
ssh "$host" bash -s -- "$branch" "$repo" "$port" <<'REMOTE'
set -euo pipefail
branch=$1 repo=$2 port=$3
[ -d ~/electro/.git ] || git clone -q "$repo" ~/electro
cd ~/electro
git fetch -q origin
git checkout -q "$branch"
git pull -q --ff-only origin "$branch"
echo "deploy: $(git log -1 --oneline)"
# the bind mount must exist and belong to the user, or Docker makes it as root
mkdir -p data
docker compose up -d --build
# Serve must be enabled for the tailnet once; until then the command waits on
# a login.tailscale.com link, so give up after 30 s and show what it printed.
if ! out=$(timeout 30 tailscale serve --bg --https="$port" "http://127.0.0.1:$port" 2>&1); then
  echo "deploy: tailscale serve не тръгна:" >&2
  echo "$out" >&2
  exit 1
fi
REMOTE

dns=$(ssh "$host" tailscale status --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).Self.DNSName.replace(/\.$/,"")))')
[ -n "$dns" ] || { echo "deploy: не намерих името на $host в Tailscale." >&2; exit 1; }
url="https://$dns:$port/api/health"

for _ in $(seq 30); do
  if body=$(curl -fsS --max-time 5 "$url" 2>/dev/null) && [[ $body == *'"ok":true'* ]]; then
    echo "deploy: $url → $body"
    exit 0
  fi
  sleep 2
done
echo "deploy: $url не отговаря." >&2
exit 1
