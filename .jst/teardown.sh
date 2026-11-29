#!/usr/bin/env bash
# .jst/teardown.sh: stop and remove this issue worktree's instance (written by jst-stack).
# Run it by hand before removing the worktree: it tears down the instance this worktree
# claimed (JST_INSTANCE=<N> to name it, when it holds several).
set -euo pipefail
cd "$(dirname "$0")/.."
state="$HOME/.local/state/$(sed -n 's/^NAME_PREFIX=//p' stack.d/resources.conf)"; here=$(pwd -P)
if [ -z "${JST_INSTANCE:-}" ]; then
  # This worktree's claim (instance.sh lookup), never the issue key's hash.
  JST_INSTANCE=$(for f in "$state"/i*/owner; do
    [ "$(cat "$f" 2>/dev/null)" != "$here" ] || { f=${f%/owner}; echo "${f##*/i}"; }; done)
  case $JST_INSTANCE in
    '') echo "teardown: $here has no instance claimed: nothing to tear down" >&2; exit 2 ;;
    *[!0-9]*) echo "teardown: $here holds several instances (${JST_INSTANCE//$'\n'/ }): JST_INSTANCE=<N> .jst/teardown.sh" >&2; exit 2 ;;
  esac
fi
# Only an N this worktree owns (instance.sh owner <N>), never another's or an unclaimed one.
owner=$(cat "$state/i$JST_INSTANCE/owner" 2>/dev/null || true)
if [ "$owner" != "$here" ]; then
  echo "teardown: N=$JST_INSTANCE is not $here's (owner: ${owner:-none}): nothing torn down" >&2; exit 2
fi
./stack stop --instance "$JST_INSTANCE"
./stack teardown --instance "$JST_INSTANCE"
# The worktree is about to go: release its claim (instance.sh release).
rm -f "$state/i$JST_INSTANCE/owner"
