#!/usr/bin/env python3
"""Adds the project-version loader (data/project_versions.js + js/project-version.js) to every page that
loads the canonical wall model, right after its last data/*.js include (before any service reads it).
Idempotent. walkthrough_3d.html is handled by tools/port_walkthrough_to_three.py."""
import re
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
TAG = '<script src="data/project_versions.js"></script>'
for page in sorted(ROOT.glob('*.html')):
    if page.name in ('walkthrough_3d.html', 'walkthrough_3d_legacy.html'):
        continue
    s = page.read_text(encoding='utf-8')
    if 'src="data/walls.js"' not in s or TAG in s:
        continue
    lines = s.split('\n')
    last = max(i for i, l in enumerate(lines) if re.search(r'<script src="data/[^"]+\.js"></script>', l))
    indent = re.match(r'\s*', lines[last]).group(0)
    lines[last + 1:last + 1] = [indent + TAG, indent + '<script src="js/project-version.js"></script>']
    page.write_text('\n'.join(lines), encoding='utf-8')
    print('patched', page.name)
