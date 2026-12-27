#!/usr/bin/env python3
"""Makes floor_plan.html follow the active project version where it keeps its own hard-coded copies of
wall data (INTERNAL_WALLS used for socket snapping / fallbacks, and the FW_5 dimension chain).

Every patch is a no-op for the base version (values come from the unmodified seed data), and
tools/verify/verify_versions.mjs reverts exactly these strings before diffing floor_plan.html vs the baseline commit (tools/verify/BASELINE).
Idempotent."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / 'floor_plan.html'

DIM_OLD = ("                drawWallSpanDim(group, 10410, 3170, 10410, 4560, 1);\n"
           "                drawWallSpanDim(group, 10410, 4560, 10410, 5460, 1);\n"
           "                drawWallSpanDim(group, 10410, 5460, 10410, 6940, 1);\n")
DIM_NEW = ("                // PROJECT-VERSION: FW_5 chain follows the (possibly patched) door position from the wall model\n"
           "                const fw5DoorPV = ((((window.DEFAULT_WALLS_DATA || {}).walls || []).find(w => w.id === 'FW_5') || {}).doors || [])[0] || { start: 4560, end: 5460 };\n"
           "                drawWallSpanDim(group, 10410, 3170, 10410, fw5DoorPV.start, 1);\n"
           "                drawWallSpanDim(group, 10410, fw5DoorPV.start, 10410, fw5DoorPV.end, 1);\n"
           "                drawWallSpanDim(group, 10410, fw5DoorPV.end, 10410, 6940, 1);\n")

SYNC_ANCHOR = "};\n\n        // Room labels & dimensions "
SYNC_NEW = ("};\n"
            "        // PROJECT-VERSION: walls changed by the active project version (data/project_versions.js) are synced\n"
            "        // into this page's legacy INTERNAL_WALLS copy (doors use this page's inverted swing convention).\n"
            "        (function syncInternalWallsToProjectVersion() {\n"
            "            const PV = window.ProjectVersion;\n"
            "            if (!PV || PV.id === 'base' || !PV.status.ok || !PV.version) return;\n"
            "            const touched = (PV.version.allowedArchChanges || []).filter(k => k.indexOf('walls:') === 0).map(k => k.slice(6));\n"
            "            const src = ((window.DEFAULT_WALLS_DATA || {}).walls || []);\n"
            "            Object.keys(INTERNAL_WALLS).forEach(fl => (INTERNAL_WALLS[fl] || []).forEach(w => {\n"
            "                if (touched.indexOf(w.id) < 0) return;\n"
            "                const s = src.find(x => x.id === w.id);\n"
            "                if (!s || !Array.isArray(s.doors) || !Array.isArray(w.doors) || s.doors.length !== w.doors.length) return;\n"
            "                s.doors.forEach((d, i) => { w.doors[i].start = d.start; w.doors[i].end = d.end; w.doors[i].swingDir = -d.swingDir; w.doors[i].hingeStart = d.hingeStart; });\n"
            "                w.specs = s.specs;\n"
            "            }));\n"
            "        })();\n"
            "\n        // Room labels & dimensions ")

def main():
    s = PAGE.read_text(encoding='utf-8')
    if 'PROJECT-VERSION: FW_5 chain' not in s:
        assert s.count(DIM_OLD) == 1, 'FW_5 dimension chain not found'
        s = s.replace(DIM_OLD, DIM_NEW)
    if 'syncInternalWallsToProjectVersion' not in s:
        assert s.count(SYNC_ANCHOR) == 1, 'INTERNAL_WALLS end anchor not found'
        s = s.replace(SYNC_ANCHOR, SYNC_NEW)
    PAGE.write_text(s, encoding='utf-8')
    import json
    (ROOT / 'tools' / 'page_patches' / 'floor_plan.json').write_text(json.dumps(
        {'file': 'floor_plan.html', 'pairs': [[DIM_OLD, DIM_NEW], [SYNC_ANCHOR, SYNC_NEW]]}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('floor_plan.html patched')

if __name__ == '__main__':
    main()
