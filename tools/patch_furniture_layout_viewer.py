#!/usr/bin/env python3
"""Adds the Design 2D viewer (plans + wall elevations of everything placed in the 3D walkthrough) to
furniture_layout.html: script includes only, appended before </body>. Idempotent. The exact added block is
recorded in tools/page_patches/furniture_layout.json so tools/verify/verify_versions.mjs can revert it and
prove the rest of the page is unchanged vs the baseline commit (tools/verify/BASELINE)."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / 'furniture_layout.html'
ANCHOR = '</body>'
BLOCK = ('    <!-- Design 2D viewer: plans & wall elevations of the walkthrough furniture (js/design-2d-viewer.js) -->\n'
         '    <script src="vendor/three/three-r171-bundle.min.js"></script>\n'
         '    <script src="js/three-engine.js"></script>\n'
         '    <script src="js/interior-design-models.js"></script>\n'
         '    <script src="data/interior_designs.js"></script>\n'
         '    <script src="js/interior-design.js"></script>\n'
         '    <script src="data/rooms.js"></script>\n'
         '    <script src="js/design-2d-viewer.js"></script>\n'
         '    <script src="js/design-2d-mount.js"></script>\n')
s = PAGE.read_text(encoding='utf-8')
if 'js/design-2d-viewer.js' not in s:
    assert s.count(ANCHOR) == 1
    s = s.replace(ANCHOR, BLOCK + ANCHOR)
    PAGE.write_text(s, encoding='utf-8')
(ROOT / 'tools' / 'page_patches' / 'furniture_layout.json').write_text(json.dumps({'file': 'furniture_layout.html', 'pairs': [[ANCHOR, BLOCK + ANCHOR]]}, indent=1), encoding='utf-8')
print('furniture_layout.html patched')
