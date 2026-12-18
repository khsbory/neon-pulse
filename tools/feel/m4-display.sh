#!/bin/bash
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
refresh=${NEON_REFRESH_HELPER:?Set NEON_REFRESH_HELPER to the existing Control Center accessibility helper}
readHz(){ /usr/bin/swift -e 'import CoreGraphics;print(CGDisplayCopyDisplayMode(CGMainDisplayID())!.refreshRate)'; }
original=$($refresh)
[[ $original == ProMotion && $(readHz) == 120.0 ]]
rollback(){
  local status=$?
  trap - EXIT
  if ! "$refresh" ProMotion || [[ $("$refresh") != ProMotion || $(readHz) != 120.0 ]]; then
    printf 'Failed to verify ProMotion restoration\n' >&2; exit 3
  fi
  printf 'Restored display to %s %s Hz\n' "$("$refresh")" "$(readHz)"
  exit "$status"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
r120=0
node tools/feel/m4-frames.cjs 120 || r120=$?
[[ $r120 -le 1 ]]
"$refresh" '60 Hertz'
[[ $(readHz) == 60.0 ]]
r60=0
node tools/feel/m4-frames.cjs 60 || r60=$?
printf 'M4 frame runner status: 120 Hz=%d, 60 Hz=%d\n' "$r120" "$r60"
[[ $r60 -le 1 ]] || exit "$r60"
[[ $r120 -eq 0 && $r60 -eq 0 ]]
