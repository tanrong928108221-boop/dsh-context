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

cleanup_stale_installs() {
  local home="$LOCALAPPDATA/hermes/plugins"
  [[ -d "$home" ]] || return 0
  local stale
  stale="$(find "$home" -maxdepth 1 -type d -name '.install-*' 2>/dev/null || true)"
  [[ -n "$stale" ]] || return 0
  python -c '
import ctypes, os, sys
from ctypes import wintypes
class S(ctypes.Structure):
    _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR), ("pTo", wintypes.LPCWSTR), ("fFlags", wintypes.UINT), ("fAnyOperationsAborted", wintypes.BOOL), ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", wintypes.LPCWSTR)]
base = os.path.join(os.environ["LOCALAPPDATA"], "hermes", "plugins")
flags = 0x0040 | 0x0010 | 0x0400 | 0x0004
for name in os.listdir(base):
    if not name.startswith(".install-"):
        continue
    p = os.path.join(base, name)
    op = S(None, 3, p + "\0\0", None, flags, False, None, None)
    ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
' >/dev/null 2>&1 || true
}

cleanup_stale_installs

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
