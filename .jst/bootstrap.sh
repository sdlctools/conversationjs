#!/usr/bin/env bash
# .jst/bootstrap.sh: start this issue worktree's instance (written by jst-stack).
# The executor runs it with JST_INSTANCE set; by hand it starts the instance this worktree
# claimed (JST_INSTANCE=<N> to name it).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${JST_INSTANCE:-}" ]; then
  # This worktree's claim (instance.sh lookup), never the issue key's hash.
  prefix=$(sed -n 's/^NAME_PREFIX=//p' stack.d/resources.conf); here=$(pwd -P)
  JST_INSTANCE=$(for f in "$HOME/.local/state/$prefix"/i*/owner; do
    [ "$(cat "$f" 2>/dev/null)" != "$here" ] || { f=${f%/owner}; echo "${f##*/i}"; }; done)
  case $JST_INSTANCE in
    '') echo "bootstrap: $here has no instance claimed: the executor assigns one (instance.sh assign <KEY>)" >&2; exit 2 ;;
    *[!0-9]*) echo "bootstrap: $here holds several instances (${JST_INSTANCE//$'\n'/ }): JST_INSTANCE=<N> .jst/bootstrap.sh" >&2; exit 2 ;;
  esac
fi
exec ./stack start --instance "$JST_INSTANCE"
