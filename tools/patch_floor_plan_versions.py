#!/usr/bin/env python3
"""Makes floor_plan.html follow the active project version where it keeps its own hard-coded copies of
wall data (INTERNAL_WALLS used for socket snapping / fallbacks, and the FW_5 and FW_2a/1.03 dimension chains).

Every patch reproduces the original drawing when no patch touches the wall (values come from the wall model), and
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
            "            if (!PV || !PV.status.ok || !PV.version || !(PV.version.architecture || []).length) return;\n"
            "            const touched = (PV.version.allowedArchChanges || []).filter(k => k.indexOf('walls:') === 0).map(k => k.slice(6));\n"
            "            const src = ((window.DEFAULT_WALLS_DATA || {}).walls || []);\n"
            "            Object.keys(INTERNAL_WALLS).forEach(fl => (INTERNAL_WALLS[fl] || []).forEach(w => {\n"
            "                if (touched.indexOf(w.id) < 0) return;\n"
            "                const s = src.find(x => x.id === w.id);\n"
            "                if (!s || !Array.isArray(s.doors) || !Array.isArray(w.doors) || s.doors.length !== w.doors.length) return;\n"
            "                // only doors the version actually moved; the page keeps its own swing convention and flips it only\n"
            "                // when the version flipped the model's swing\n"
            "                s.doors.forEach((d, i) => {\n"
            "                    const mv = (PV.movedDoors || {})[d.id];\n"
            "                    if (!mv) return;\n"
            "                    w.doors[i].start = d.start; w.doors[i].end = d.end; w.doors[i].hingeStart = d.hingeStart;\n"
            "                    if (d.swingDir !== mv.fromSwingDir) w.doors[i].swingDir = -w.doors[i].swingDir;\n"
            "                });\n"
            "                w.specs = s.specs;\n"
            "            }));\n"
            "        })();\n"
            "\n        // Room labels & dimensions ")

DIM2_OLD = ("                drawWallSpanDim(group, 15435, 6780, 14755, 6780, -1);\n"
            "                drawWallSpanDim(group, 14755, 6780, 13855, 6780, -1);\n"
            "                drawWallSpanDim(group, 13855, 6780, 13175, 6780, -1);\n")
DIM2_NEW = ("                // PROJECT-VERSION: 1.03 chain on FW_2a follows the (possibly patched) door D_FW4_1 from the wall model\n"
            "                const fw4DoorPV = ((((window.DEFAULT_WALLS_DATA || {}).walls || []).find(w => w.id === 'FW_2a') || {}).doors || []).find(d => d.id === 'D_FW4_1') || { start: 13855, end: 14755 };\n"
            "                drawWallSpanDim(group, 15435, 6780, fw4DoorPV.end, 6780, -1);\n"
            "                drawWallSpanDim(group, fw4DoorPV.end, 6780, fw4DoorPV.start, 6780, -1);\n"
            "                drawWallSpanDim(group, fw4DoorPV.start, 6780, 13175, 6780, -1);\n")

# The documented pair for the sync IIFE is the inserted block itself (no trailing anchor text), so external
# edits next to it don't break the revert in verify_versions.mjs.
SYNC_BLOCK = SYNC_NEW[len("};\n"):-len("\n        // Room labels & dimensions ")]
SYNC_BLOCK_START = "        // PROJECT-VERSION: walls changed by the active project version"

def main():
    s = PAGE.read_text(encoding='utf-8')
    if 'PROJECT-VERSION: FW_5 chain' not in s:
        assert s.count(DIM_OLD) == 1, 'FW_5 dimension chain not found'
        s = s.replace(DIM_OLD, DIM_NEW)
    OLD_GUARD = "            if (!PV || PV.id === 'base' || !PV.status.ok || !PV.version) return;\n"
    NEW_GUARD = "            if (!PV || !PV.status.ok || !PV.version || !(PV.version.architecture || []).length) return;\n"
    if 'syncInternalWallsToProjectVersion' in s and OLD_GUARD in s:
        s = s.replace(OLD_GUARD, NEW_GUARD)
    if 'PROJECT-VERSION: 1.03 chain' not in s:
        assert s.count(DIM2_OLD) == 1, 'FW_2a / 1.03 dimension chain not found'
        s = s.replace(DIM2_OLD, DIM2_NEW)
    if 'syncInternalWallsToProjectVersion' in s and SYNC_BLOCK not in s:
        i = s.index(SYNC_BLOCK_START)
        j = s.index("        })();\n", i) + len("        })();\n")
        s = s[:i] + SYNC_BLOCK + s[j:]
    if 'syncInternalWallsToProjectVersion' not in s:
        assert s.count(SYNC_ANCHOR) == 1, 'INTERNAL_WALLS end anchor not found'
        s = s.replace(SYNC_ANCHOR, SYNC_NEW)
    PAGE.write_text(s, encoding='utf-8')
    import json
    (ROOT / 'tools' / 'page_patches' / 'floor_plan.json').write_text(json.dumps(
        {'file': 'floor_plan.html', 'pairs': [[DIM_OLD, DIM_NEW], [DIM2_OLD, DIM2_NEW], ['', SYNC_BLOCK]]}, ensure_ascii=False, indent=1), encoding='utf-8')
    print('floor_plan.html patched')

if __name__ == '__main__':
    main()
