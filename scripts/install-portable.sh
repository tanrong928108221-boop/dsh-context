#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORTABLE="$ROOT/portable/dsh-context"
SRC="$ROOT/.tmp/dsh-context-install-src"
NAME="dsh-context"

if [[ ! -d "$PORTABLE" ]]; then
  echo "Missing portable package: $PORTABLE" >&2
  exit 1
fi

if [[ "${1:-}" == "--from" && -n "${2:-}" ]]; then
  IDENTIFIER="$2"
  case "$IDENTIFIER" in
    *"#"*) ;;
    *) IDENTIFIER="$IDENTIFIER#portable/dsh-context" ;;
  esac
else
  mkdir -p "$ROOT/.tmp"
  rm -rf "$SRC" 2>/dev/null || true
  cp -r "$PORTABLE" "$SRC"
  git -C "$SRC" init -q
  git -C "$SRC" add -A
  git -C "$SRC" -c user.name=dsh-context -c user.email=dsh-context@local commit -q -m "portable dsh-context"
  IDENTIFIER="$(node -e "console.log(require('node:url').pathToFileURL(process.argv[1]).href)" "$SRC")"
fi

if hermes plugins show "$NAME" 2>/dev/null | grep -q "Status:"; then
  hermes plugins disable "$NAME" >/dev/null 2>&1 || true
  hermes gateway restart >/dev/null 2>&1 || true
fi

INSTALLED=0
for attempt in 1 2 3; do
  if hermes plugins install "$IDENTIFIER" --force --enable 2>&1; then
    INSTALLED=1
    break
  fi
  hermes gateway restart >/dev/null 2>&1 || true
  sleep 1
done

if [[ "$INSTALLED" -eq 0 ]]; then
  echo "Install blocked by a file lock; close the Hermes app and re-run this script." >&2
  exit 1
fi

hermes plugins doctor "$NAME"
echo "One-line install complete. Verify: hermes plugins show $NAME"
