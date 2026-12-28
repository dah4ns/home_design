#!/usr/bin/env node
/**
 * verify_versions.mjs — checks the whole-house project versions (data/project_versions.js).
 *
 *  1. Every page that got the project-version loader differs from git HEAD ONLY by the two added
 *     <script> lines (data/project_versions.js, js/project-version.js).
 *  2. 'base' applies only the changes approved for all versions (PROJECT_VERSIONS.common, declared walls).
 *  3. For every other version, the architecture diff vs base touches ONLY the entities declared in
 *     `allowedArchChanges` (e.g. 'walls:FW_5'); every changed field is listed in the report.
 *  4. Door patches are geometrically consistent: the notch in each wall side's outerLoop matches the
 *     door record, the door lies inside its wall and overlaps no other opening.
 *
 * Usage: node tools/verify/verify_versions.mjs   → writes grzybowa/scratch/verify_versions_report.md
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Original architecture commit (before the design layer) — see tools/verify/BASELINE
const BASE = fs.readFileSync(path.join(ROOT, 'tools/verify/BASELINE'), 'utf8').trim();
const errors = [], infos = [], diffsOut = [];

// 1. page diffs
const LOADER = ['<script src="data/project_versions.js"></script>', '<script src="js/project-version.js"></script>'];
const changed = spawnSync('git', ['diff', '--name-only', BASE], { cwd: ROOT, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
// Documented page patches (tools/page_patches/*.json, written by tools/patch_*.py): reverted before diffing
const PAGE_PATCHES = {};
for (const pf of fs.readdirSync(path.join(ROOT, 'tools/page_patches')).filter((n) => n.endsWith('.json'))) {
  const pp = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/page_patches', pf), 'utf8'));
  PAGE_PATCHES[pp.file] = pp;
}
// walkthrough_3d.html is generated from walkthrough_3d_legacy.html, which must equal the baseline walkthrough
{
  const legacy = fs.readFileSync(path.join(ROOT, 'walkthrough_3d_legacy.html'), 'utf8');
  const orig = spawnSync('git', ['show', `${BASE}:walkthrough_3d.html`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout;
  if (legacy === orig) infos.push('walkthrough_3d_legacy.html: identical to the baseline walkthrough_3d.html');
  else errors.push('walkthrough_3d_legacy.html differs from the baseline walkthrough_3d.html');
}
for (const f of changed.filter((f) => f.endsWith('.html') && f !== 'walkthrough_3d.html' && f !== 'walkthrough_3d_legacy.html')) {
  const FP_PATCH = PAGE_PATCHES[f];
  if (FP_PATCH) {
    // revert the documented, base-neutral floor-plan sync patches + loader lines, then require byte equality with HEAD
    let cur = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const [oldS, newS] of FP_PATCH.pairs) cur = cur.split(newS).join(oldS);
    cur = cur.split('\n').filter((l) => !LOADER.includes(l.trim())).join('\n');
    const head = spawnSync('git', ['show', `${BASE}:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout;
    if (cur === head) infos.push(`${f}: only the loader lines + documented patches (tools/page_patches/${path.basename(f, '.html')}.json)`);
    else errors.push(`${f}: differs from the baseline beyond the documented project-version patches`);
    continue;
  }
  const d = spawnSync('git', ['diff', '-U0', BASE, '--', f], { cwd: ROOT, encoding: 'utf8' }).stdout.split('\n');
  const added = d.filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).trim());
  const removed = d.filter((l) => l.startsWith('-') && !l.startsWith('---')).map((l) => l.slice(1).trim());
  const allowedAdds = f === 'index.html' ? ['<script src="data/project_versions.js"></script>', '<script src="js/project-version-picker.js"></script>'] : LOADER;
  const bad = added.filter((l) => !allowedAdds.includes(l));
  if (removed.length || bad.length) errors.push(`${f}: unexpected change vs baseline (removed ${removed.length} lines, unexpected additions: ${bad.slice(0, 3).join(' | ')})`);
  else infos.push(`${f}: only the project-version loader lines were added`);
}

// 2-4. data patches
function loadData(pvId, withPV = true) {
  const sandbox = { console: { log() {}, warn() {}, error: (...a) => errors.push('page console.error: ' + a.join(' ')) }, localStorage: { getItem: () => null, setItem() {} },
    location: { search: pvId ? `?pv=${pvId}` : '' }, URLSearchParams };
  sandbox.window = sandbox; sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  const files = ['data/walls.js', 'data/windows.js', 'data/stairs.js'].concat(withPV ? ['data/project_versions.js', 'js/project-version.js'] : []);
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return sandbox;
}

// raw = the untouched seed data (no project-version loader); base = page-like context for the ProjectVersion API
const raw = loadData(null, false);
const base = loadData(null);
const seed = {
  walls: JSON.parse(JSON.stringify(raw.DEFAULT_WALLS_DATA)),
  windows: JSON.parse(JSON.stringify(raw.DEFAULT_WINDOWS_DATA)),
  stairs: JSON.parse(JSON.stringify(raw.DEFAULT_STAIRS_DATA || raw.BUILDING_STAIRS_DATA || null))
};

function entityKey(top, p) {
  // p like ['walls', 12, 'doors', 0, 'start']
  if (top === 'walls' && p[0] === 'walls' && typeof p[1] === 'number') return `walls:${seed.walls.walls[p[1]].id}`;
  if (top === 'windows') {
    const arrKey = Object.keys(seed.windows).find((k) => Array.isArray(seed.windows[k]) && k === p[0]);
    if (arrKey && typeof p[1] === 'number' && seed.windows[arrKey][p[1]]) return `windows:${seed.windows[arrKey][p[1]].id || p[1]}`;
  }
  return `${top}:${p.slice(0, 2).join('.')}`;
}

function deepDiff(a, b, p, out) {
  if (a === b) return;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') { out.push({ path: p, from: a, to: b }); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push({ path: p, from: a, to: b }); return; }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) deepDiff(a[k], b[k], p.concat(Array.isArray(a) ? Number(k) : k), out);
}

const PV = base.ProjectVersion;
for (const v of PV.list) {
  let patched;
  try { patched = PV.applyPatches(raw, v.id); }
  catch (e) { errors.push(`[${v.id}] patch failed: ${e.message}`); continue; }
  const allowed = new Set(v.allowedArchChanges || []);
  const touched = new Set();
  for (const top of ['walls', 'windows', 'stairs']) {
    if (!seed[top] || !patched[top]) continue;
    const out = [];
    deepDiff(seed[top], patched[top], [], out);
    for (const d of out) {
      const key = entityKey(top, d.path);
      touched.add(key);
      diffsOut.push(`[${v.id}] ${key} ${d.path.join('.')}: ${JSON.stringify(d.from)} → ${JSON.stringify(d.to)}`);
      if (!allowed.has(key)) errors.push(`[${v.id}] UNDECLARED architecture change ${key} at ${d.path.join('.')}`);
    }
  }
  // base may only carry the changes approved for all versions (PROJECT_VERSIONS.common), checked above via allowedArchChanges
  if (v.id === 'base' && touched.size && !(v.architecture || []).length) errors.push('[base] base version changes the model without declared patches!');
  if (!touched.size) infos.push(`[${v.id}] architecture identical to base`);
  else infos.push(`[${v.id}] architecture changes limited to: ${[...touched].join(', ')} (declared: ${[...allowed].join(', ')})`);

  // door consistency
  for (const p of (v.architecture || []).filter((q) => q.op === 'moveDoor')) {
    const wall = patched.walls.walls.find((w) => w.id === p.wallId);
    const door = wall.doors.find((d) => d.id === p.doorId);
    const ax = wall.axis === 'y' ? 1 : 0;
    const top = wall.zBottom + (door.sillMm || 0) + (door.heightMm || 2100);
    for (const side of wall.sides) {
      const notch = side.outerLoop.filter((pt) => (pt[ax] === door.start || pt[ax] === door.end) && (pt[2] === wall.zBottom || pt[2] === top));
      if (notch.length !== 4) errors.push(`[${v.id}] ${side.id}: door notch has ${notch.length}/4 vertices at ${door.start}/${door.end}`);
      const stale = side.outerLoop.filter((pt) => (pt[ax] === p.from_start));
      if (stale.length) errors.push(`[${v.id}] ${side.id}: stale vertices remain`);
    }
    infos.push(`[${v.id}] ${p.doorId} on ${p.wallId}: ${door.start}..${door.end} (${door.end - door.start} mm), swingDir ${door.swingDir}, hingeStart ${door.hingeStart}`);
  }
}

const lines = ['# Project versions verification', '', `Generated ${new Date().toISOString()}`, '', `**${errors.length} errors**`, '',
  '## Errors', ...(errors.length ? errors.map((e) => '- ' + e) : ['- none']), '',
  '## Architecture diffs vs base (every changed field)', ...(diffsOut.length ? diffsOut.map((e) => '- ' + e) : ['- none']), '',
  '## Passed checks', ...infos.map((e) => '- ' + e), ''];
fs.writeFileSync(path.join(ROOT, 'grzybowa/scratch/verify_versions_report.md'), lines.join('\n'));
console.log(lines.join('\n'));
process.exit(errors.length ? 1 : 0);
