#!/bin/sh
# tools/pc-test.sh — INFRA-01 (DEC-735): queue a FULL gate run (`run-all --all`) on the Windows PC.
# The ref goes over as a git BUNDLE (one file holding the commits) by Taildrop. Nothing is pushed anywhere.
# The PC's hourly scheduled task (tools/pc-test-runner.mjs) runs the queue between 02:00 and 18:00, never during a perf run,
# and Taildrops each log back. Bundles carry only the commits past origin/main, which the PC fetches from GitHub itself.
#
#   tools/pc-test.sh [ref]    queue <ref> (default HEAD; run it inside any worktree)
#   tools/pc-test.sh --get    collect the returned logs into main's wip/pc-test/results/
#
# The PC's tailscale name: $AUTOS_PC, or the file wip/pc-test/pc-host in the main checkout (never committed: public repo).
set -e
Q="$(git rev-parse --path-format=absolute --git-common-dir)/../wip/pc-test"
mkdir -p "$Q/out" "$Q/results"
if [ "$1" = --get ]; then
  tailscale file get --conflict=rename "$Q/results"
  ls -t "$Q/results" | head -5
  exit 0
fi
PC=${AUTOS_PC:-$(cat "$Q/pc-host" 2>/dev/null)}
[ -n "$PC" ] || { echo "set AUTOS_PC or write the PC's tailscale name to $Q/pc-host"; exit 1; }
ref=${1:-HEAD}
sha=$(git rev-parse --short=10 "$ref^{commit}")
name=$(git rev-parse --abbrev-ref "$ref" | tr '/' '-')
[ "$name" = HEAD ] && name=detached
f="$Q/out/$name@$sha.bundle"
git update-ref "refs/pc-test/$name" "$sha"        # a bundle needs a ref to carry; dropped again below
git bundle create -q "$f" "refs/pc-test/$name" ^origin/main
git update-ref -d "refs/pc-test/$name"
tailscale file cp "$f" "$PC:"
echo "queued $name@$sha ($(du -h "$f" | cut -f1)) → the PC runs it after 02:00; collect with: tools/pc-test.sh --get"
