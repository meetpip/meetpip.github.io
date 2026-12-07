#!/bin/sh
# Usage: tools/release.sh 2.1 "what changed"  - bumps the version everywhere and pushes to live.
set -e
V="$1"; MSG="${2:-update}"
[ -n "$V" ] || { echo "usage: tools/release.sh VERSION \"message\""; exit 1; }
cd "$(dirname "$0")/.."
sed -i.bak "s/window.PIP_VERSION = \"[^\"]*\"/window.PIP_VERSION = \"$V\"/" index.html && rm index.html.bak
printf '{"version":"%s"}\n' "$V" > version.json
sed -i.bak "s/const C = \"pip-[^\"]*\"/const C = \"pip-$V\"/" sw.js && rm sw.js.bak
git add -A && git commit -m "Pip $V: $MSG" && git pull --rebase && git push
