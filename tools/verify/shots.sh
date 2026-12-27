#!/bin/zsh
# Renders the standard review views for every design version + a design-OFF baseline.
# Usage: tools/verify/shots.sh <outdir>
OUT="${1:-/tmp/id_shots}"; mkdir -p "$OUT"
S="$(dirname "$0")/shoot.sh"
typeset -A CAMS
CAMS=(
  salon     "6200,9600,1650,198,2"
  dining    "3000,10600,1650,340,-2"
  hall      "15000,9950,1650,180,8"
  study     "3600,5350,1600,222,-6"
  master    "9800,3800,4980,121,-6"
  mbath     "10900,6600,4950,-60,-8"
  wardrobe  "9800,10900,4980,225,-6"
  gym       "19600,16300,1650,150,-4"
  bedNW     "18800,6300,4980,215,-6"
)
for name in ${(k)CAMS}; do
  for v in ${=VERSIONS:-pines}; do
    $S "$OUT/${name}_${v}.png" "design=$v&id=1&hideui=1&quality=high&mood=${MOOD:-day}&cam=${CAMS[$name]}" ${W:-1280} ${H:-720} | tail -1
  done
  if [ -n "$BASELINE" ]; then $S "$OUT/${name}_OFF.png" "id=0&hideui=1&cam=${CAMS[$name]}" ${W:-1280} ${H:-720} | tail -1; fi
done
