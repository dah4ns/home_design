#!/bin/zsh
# Usage: tools/verify/shoot.sh <out.png> "<query string>" [width height]
# Renders walkthrough_3d.html headlessly (SwiftShader WebGL) with the given query params.
# Env: VTB = virtual time budget ms (default 30000), MAXWAIT = watchdog seconds (default 120)
OUT="$1"; QS="$2"; W="${3:-1600}"; H="${4:-900}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROFILE="$(mktemp -d /tmp/wt_shot_XXXX)"
LOG="$PROFILE.log"
rm -f "$OUT"
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader \
  --window-size=$W,$H --virtual-time-budget=${VTB:-30000} --enable-logging=stderr --v=0 --user-data-dir="$PROFILE" \
  --screenshot="$OUT" "file://$ROOT/walkthrough_3d.html?$QS" > "$LOG" 2>&1 &
PID=$!
for i in $(seq 1 ${MAXWAIT:-120}); do
  if [ -s "$OUT" ]; then sleep 2; break; fi
  if ! kill -0 $PID 2>/dev/null; then break; fi
  sleep 1
done
kill $PID 2>/dev/null; sleep 1; kill -9 $PID 2>/dev/null
grep -E "CONSOLE|Uncaught" "$LOG" | grep -v "GPU stall" | head -20
rm -rf "$PROFILE" "$LOG"
[ -s "$OUT" ] && echo "saved $OUT" || echo "FAILED $OUT"
