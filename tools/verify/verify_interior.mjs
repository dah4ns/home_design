#!/usr/bin/env node
/**
 * verify_interior.mjs — guards the architecture while the interior design layer evolves.
 *
 *  A. ARCHITECTURE IMMUTABILITY (static)
 *     1. Model data & geometry services are byte-identical to git HEAD
 *        (data/walls.js, data/windows.js, data/stairs.js, js/wall-service.js, js/window-*.js, ...).
 *     2. walkthrough_3d_legacy.html is byte-identical to `git show <base>:walkthrough_3d.html`.
 *     3. buildSceneMeshes() and every geometry helper in walkthrough_3d.html are identical to the legacy
 *        file once the known, non-geometric engine patches are reverted (name tags, mesh disposal,
 *        room-furniture bucket split).
 *  B. FURNITURE PLACEMENT (dynamic) — item bounding boxes are computed in a real browser
 *     (walkthrough_3d.html?verify=1, dumped from #interiorVerifyOut) and checked against the surveyed
 *     model geometry (grzybowa/scratch/geometry_summary.json):
 *     walls (penetration), windows (blocking), door swing clear-zones, stairs, floor voids,
 *     fixed built-in joinery, room containment and item-to-item overlaps.
 *
 * Usage:  node tools/verify/verify_interior.mjs [--base HEAD] [--boxes file.json] [--no-browser]
 * Exit code 1 on any ERROR. Writes grzybowa/scratch/verify_report.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const argVal = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
// Original architecture commit (before the design layer) — see tools/verify/BASELINE
const BASE = argVal('--base', fs.readFileSync(new URL('./BASELINE', import.meta.url), 'utf8').trim());
const PV = argVal('--pv', 'base');
const PV_SUFFIX = PV !== 'base' ? '_' + PV : '';

const errors = [], warns = [], infos = [];
const err = (m) => errors.push(m), warn = (m) => warns.push(m), info = (m) => infos.push(m);

function git(...a) { return spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }

// ---------------------------------------------------------------------------
// A1 — model data untouched
// ---------------------------------------------------------------------------
const PROTECTED = [
  'data/walls.js', 'data/windows.js', 'data/stairs.js', 'data/furniture.js', 'data/room_furniture.js',
  'data/pipes.js', 'data/sockets.js', 'js/wall-service.js', 'js/window-component.js', 'js/window-store.js',
  'js/stair-component.js', 'js/coordinate-service.js', 'js/room-furniture-store.js', 'js/persistence.js'
];
for (const f of PROTECTED) {
  const r = git('diff', '--quiet', BASE, '--', f);
  if (r.status === 0) info(`unchanged vs ${BASE}: ${f}`);
  else err(`PROTECTED FILE CHANGED vs ${BASE}: ${f}`);
}

// ---------------------------------------------------------------------------
// A2/A3 — walkthrough geometry code identical to legacy
// ---------------------------------------------------------------------------
const legacyPath = path.join(ROOT, 'walkthrough_3d_legacy.html');
const newPath = path.join(ROOT, 'walkthrough_3d.html');
const legacy = fs.readFileSync(legacyPath, 'utf8');
const cur = fs.readFileSync(newPath, 'utf8');
const headOrig = git('show', `${BASE}:walkthrough_3d.html`);
if (headOrig.status !== 0) warn(`could not read ${BASE}:walkthrough_3d.html (${headOrig.stderr.trim()})`);
else if (headOrig.stdout === legacy) info(`walkthrough_3d_legacy.html == ${BASE}:walkthrough_3d.html`);
else err(`walkthrough_3d_legacy.html differs from ${BASE}:walkthrough_3d.html — legacy baseline is not the original`);

function extractFunction(src, name) {
  const sig = `function ${name}(`;
  const i = src.indexOf(sig);
  if (i < 0) return null;
  let j = src.indexOf('{', i), depth = 0;
  for (let k = j; k < src.length; k++) {
    const c = src[k];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  return null;
}

// Reverse the known engine-port patches (none of them touch vertex positions or normals)
function normalizeNew(s) {
  return s
    .replace(/uploadMesh\((b[A-Za-z0-9]+), \{ name: '\1', /g, 'uploadMesh($1, {')
    .replace('        disposeEngineMeshes();\n', '')
    .replace("(isRoomFurniture ? 'R_' : '') +\n            ", '')
    .replace(',\n              isRoomFurniture: !!isRoomFurniture\n            };', '\n            };')
    .replace('          if (isRoomFurniture) lineTarget = null; // no shared edge lines for swappable room furniture\n', '')
    .replace('if (lineTarget && Array.isArray(part.wireframeLines3D))', 'if (Array.isArray(part.wireframeLines3D))')
    .replace(',\n              isRoomFurniture: bInfo.isRoomFurniture\n            }));', '\n            }));')
    // F2 cabinet shadow-gap colouring (colour bucket only, geometry identical)
    .replace("        function processFurniturePart(part, furnNormal, isFront, isRoomFurniture, edgeRgb) {", "        function processFurniturePart(part, furnNormal, isFront, isRoomFurniture) {")
    .replace("          var edgeBuilder = null;\n          if (edgeRgb && !effectiveFront && !isRoomFurniture && role === 'carcass_panel') {\n            var edgeKey = 'S_P_EDGE_' + Math.round(edgeRgb[0] * 255) + '_' + Math.round(edgeRgb[1] * 255) + '_' + Math.round(edgeRgb[2] * 255);\n            if (!furnBuckets[edgeKey]) furnBuckets[edgeKey] = { builder: createBuilder(), color: [edgeRgb[0], edgeRgb[1], edgeRgb[2]], isFront: false, isMetallic: false, isReflectiveGlass: false, isRoomFurniture: false };\n            edgeBuilder = furnBuckets[edgeKey].builder;\n          }\n          (part.faces3D || []).forEach(function (face) {\n            var lb = face.noWireframe ? null : lineTarget;\n            var fnn = face.normal || [0, 0, 0];\n            var faceTarget = (edgeBuilder && (fnn[0] * furnNormal[0] + fnn[1] * furnNormal[1] + fnn[2] * furnNormal[2]) > 0.9) ? edgeBuilder : targetBuilder;\n            addFurnFaceLoop(faceTarget, face.loop3D, face.normal, face.vertexNormals3D, furnNormal, effectiveFront, lb, isRoomFurniture);\n          });", "          (part.faces3D || []).forEach(function (face) {\n            var lb = face.noWireframe ? null : lineTarget;\n            addFurnFaceLoop(targetBuilder, face.loop3D, face.normal, face.vertexNormals3D, furnNormal, effectiveFront, lb, isRoomFurniture);\n          });")
    .replace("          var edgeRgb = null;\n          (furn.frontParts3D || []).some(function (p) {\n            if ((p.role === 'door_front' || p.role === 'drawer_front' || p.role === 'front_panel') && Array.isArray(p.colorRgb)) { edgeRgb = p.colorRgb; return true; }\n            return false;\n          });\n          (furn.skeletonParts3D || []).forEach(function (part) {\n            processFurniturePart(part, fn, false, isRoomFurn, edgeRgb);", "          (furn.skeletonParts3D || []).forEach(function (part) {\n            processFurniturePart(part, fn, false, isRoomFurn);");
}

const GEOMETRY_FUNCS = ['buildSceneMeshes', 'createBuilder', 'pushVertex', 'computeTriNormal', 'addTriangle3D', 'addQuad3D',
  'addBoxZUp', 'addOpenVerticalBoxZUp', 'signedArea2D', 'ptInTri2D', 'earClip2D', 'pointInPolygon2D', 'addWallFace3D',
  'addEarthlineLamellasOnFace3D', 'addWallReveals3D', 'computeContinuousStairZ', 'computeCameraEyeZ', 'computeTargetFloorZ'];
for (const fn of GEOMETRY_FUNCS) {
  const a = extractFunction(legacy, fn), b = extractFunction(cur, fn);
  if (!a && !b) { warn(`function ${fn} not found in either file`); continue; }
  if (!a || !b) { err(`function ${fn} missing in ${a ? 'walkthrough_3d.html' : 'legacy'}`); continue; }
  if (normalizeNew(b) === a) info(`geometry code identical: ${fn}()`);
  else {
    const na = a.split('\n'), nb = normalizeNew(b).split('\n');
    let line = 0; while (line < Math.min(na.length, nb.length) && na[line] === nb[line]) line++;
    err(`GEOMETRY CODE CHANGED in ${fn}() at line +${line}: legacy «${(na[line] || '').trim()}» vs new «${(nb[line] || '').trim()}»`);
  }
}
// Walls / windows / stairs data reach the scene only via WallService — make sure the new page still loads them
for (const s of ['data/walls.js', 'data/windows.js', 'data/stairs.js', 'js/wall-service.js']) {
  if (!cur.includes(`<script src="${s}"></script>`)) err(`walkthrough_3d.html no longer loads ${s}`);
}

// ---------------------------------------------------------------------------
// B — furniture placement
// ---------------------------------------------------------------------------
const geomPath = path.join(ROOT, `grzybowa/scratch/geometry_summary${PV_SUFFIX}.json`);
const regen = spawnSync(process.execPath, [path.join(ROOT, 'tools/geometry/dump_geometry.mjs')], { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { PV }) });
if (regen.status !== 0) warn('could not regenerate geometry_summary.json: ' + (regen.stderr || '').slice(0, 300));
const geom = JSON.parse(fs.readFileSync(geomPath, 'utf8'));

let boxes = null;
const boxesFile = argVal('--boxes', null);
if (boxesFile) boxes = JSON.parse(fs.readFileSync(boxesFile, 'utf8'));
else if (!args.includes('--no-browser')) {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'idverify_'));
  const r = spawnSync(chrome, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=800,600',
    '--virtual-time-budget=1500', `--user-data-dir=${prof}`, '--dump-dom', `file://${newPath}?verify=1&id=1&pv=${PV}`],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 180000 });
  fs.rmSync(prof, { recursive: true, force: true });
  const m = (r.stdout || '').match(/<pre id="interiorVerifyOut"[^>]*>([\s\S]*?)<\/pre>/);
  if (!m) err('browser verification output not found (page failed to initialise the interior design layer?)');
  else {
    const txt = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    boxes = JSON.parse(txt);
    fs.writeFileSync(path.join(ROOT, `grzybowa/scratch/interior_item_boxes${PV_SUFFIX}.json`), JSON.stringify(boxes));
  }
}

// geometry helpers
const polyArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; };
function clipPolyRect(poly, r) { // Sutherland–Hodgman
  let out = poly;
  const edges = [
    (p) => p[0] >= r.x0, (p) => p[0] <= r.x1, (p) => p[1] >= r.y0, (p) => p[1] <= r.y1
  ];
  const inter = (a, b, k) => {
    const [ax, ay] = a, [bx, by] = b;
    if (k < 2) { const x = k === 0 ? r.x0 : r.x1; const t = (x - ax) / (bx - ax); return [x, ay + t * (by - ay)]; }
    const y = k === 2 ? r.y0 : r.y1; const t = (y - ay) / (by - ay); return [ax + t * (bx - ax), y];
  };
  for (let k = 0; k < 4; k++) {
    const inp = out; out = [];
    if (!inp.length) break;
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      const ia = edges[k](a), ib = edges[k](b);
      if (ia && ib) out.push(b);
      else if (ia && !ib) out.push(inter(a, b, k));
      else if (!ia && ib) { out.push(inter(a, b, k)); out.push(b); }
    }
  }
  return out;
}
const rectOverlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const zOverlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 5;
const shrink = (r, t) => ({ x0: r.x0 + t, x1: r.x1 - t, y0: r.y0 + t, y1: r.y1 - t });
const ptInPoly = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) c = !c; } return c; };

const IGNORE_DOORS = new Set(['rug', 'floorFinish', 'pendant']);

// Door stops declared by the project version (design.doorStops: { doorId: maxOpeningDegrees }). For such a door
// the rectangular clear zone is replaced by the real swept sector (hinge, leaf length, 0..stop degrees).
const DOOR_STOPS = (() => {
  try {
    const ctx = { console };
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['data/project_versions.js', 'js/project-version.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    const v = ctx.ProjectVersion.byId(PV);
    return (v && v.design && v.design.doorStops) || {};
  } catch (e) { console.error('door stops: ' + e.message); return {}; }
})();
function sweptArea(d, r) {
  const cz = d.swing.clearZone, stop = DOOR_STOPS[d.id];
  const ix0 = Math.max(r.x0, cz.x0), ix1 = Math.min(r.x1, cz.x1), iy0 = Math.max(r.y0, cz.y0), iy1 = Math.min(r.y1, cz.y1);
  if (ix1 <= ix0 || iy1 <= iy0) return 0;
  if (stop === undefined) return (ix1 - ix0) * (iy1 - iy0);
  const hingeAlong = Number(String(d.swing.hingeAt).split('=')[1]);
  const otherAlong = hingeAlong === d.alongStart ? d.alongEnd : d.alongStart;
  let h, closed, open;
  if (d.axis === 'y') {
    const intoPlus = cz.x0 >= d.wallFaces.x1 - 1;
    h = [intoPlus ? cz.x0 : cz.x1, hingeAlong]; closed = [0, Math.sign(otherAlong - hingeAlong)]; open = [intoPlus ? 1 : -1, 0];
  } else {
    const intoPlus = cz.y0 >= d.wallFaces.y1 - 1;
    h = [hingeAlong, intoPlus ? cz.y0 : cz.y1]; closed = [Math.sign(otherAlong - hingeAlong), 0]; open = [0, intoPlus ? 1 : -1];
  }
  const leaf = d.swing.leafMm || d.width, step = 5;
  let hits = 0;
  for (let x = ix0 + step / 2; x < ix1; x += step) for (let y = iy0 + step / 2; y < iy1; y += step) {
    const dx = x - h[0], dy = y - h[1];
    if (Math.hypot(dx, dy) > leaf) continue;
    const ang = Math.atan2(dx * open[0] + dy * open[1], dx * closed[0] + dy * closed[1]) * 180 / Math.PI;
    if (ang >= -0.5 && ang <= stop) hits++;
  }
  return hits * step * step;
}
const CURTAINS = new Set(['curtain']);
const BACKGROUND = new Set(['rug', 'floorFinish', 'decor', 'tableLamp', 'pendant', 'wallPanel', 'headboardWall', 'artwork', 'wallLight', 'curtain', 'mirror']);
const OK_PAIRS = [['diningChair', 'diningTable'], ['officeChair', 'desk'], ['ottoman', 'desk'], ['bed', 'headboardWall'], ['bed', 'nightstand'],
  ['vanity', 'mirror'], ['toilet', 'wallPanel'], ['vanity', 'wallPanel'], ['shower', 'wallPanel'], ['tv', 'wallPanel'], ['nightstand', 'wallPanel'], ['nightstand', 'headboardWall'], ['sofa', 'sideTable'], ['bathtubLoop', 'tubFiller'], ['bathtub', 'tubFiller'], ['featureWall', 'towelRail'], ['toilet', 'paperHolder'], ['toiletSubway3', 'paperHolder']];
const okPair = (a, b) => OK_PAIRS.some(([p, q]) => (a === p && b === q) || (a === q && b === p));

function floorOf(z) { return z > 2500 ? 'upper' : 'ground'; }

let checked = 0;
if (boxes) {
  for (const [vid, items] of Object.entries(boxes.versions)) {
    for (const it of items) {
      checked++;
      const fl = geom.floors[floorOf(it.min[2] + 10)];
      const r = { x0: it.min[0], x1: it.max[0], y0: it.min[1], y1: it.max[1] };
      const z0 = it.min[2], z1 = it.max[2];
      const tag = `[${vid}] ${it.id || it.type} (${it.type})`;
      const rot = it.item.rot;
      const oblique = rot !== undefined && Math.abs(rot % 90) > 1;
      const report = (m) => (oblique ? warn : err)(m + (oblique ? ' [oblique item, AABB approximation]' : ''));

      // walls: penetration > 25 mm
      const sr = shrink(r, 25);
      if (sr.x1 > sr.x0 && sr.y1 > sr.y0) {
        for (const w of fl.walls) {
          if (!zOverlap(z0, z1, w.zBottom, w.zTop)) continue;
          const c = clipPolyRect(w.footprint, sr);
          const a = c.length >= 3 ? polyArea(c) : 0;
          if (a > 400) report(`${tag} penetrates wall ${w.id} by ${Math.round(a / 1)} mm² of footprint`);
        }
      }
      // windows
      if (!CURTAINS.has(it.type) && it.type !== 'floorFinish' && it.type !== 'rug' && it.type !== 'windowSeat') {
        for (const wnd of fl.windows) {
          if (!wnd.active) continue;
          // item.counterZNearWindow: declared height of the part of the item that reaches the window zone (e.g. a
          // vanity counter running into the window corner while its basin and taps stand well away from the glass)
          const zw = it.item.counterZNearWindow ? Math.min(z1, (it.item.z || 0) + it.item.counterZNearWindow) : z1;
          if (!zOverlap(z0, zw, wnd.sillZ, wnd.headZ)) continue;
          if (zw <= wnd.sillZ + 10) continue;
          const depth = 150;
          let zr;
          if (wnd.axis === 'x') {
            const f = wnd.interiorFaceCoord, inward = wnd.facade === 'N' ? 1 : -1;
            zr = { x0: Math.min(wnd.alongStart, wnd.alongEnd), x1: Math.max(wnd.alongStart, wnd.alongEnd), y0: Math.min(f, f + inward * depth), y1: Math.max(f, f + inward * depth) };
          } else {
            const f = wnd.interiorFaceCoord, inward = wnd.facade === 'E' ? 1 : -1;
            zr = { y0: Math.min(wnd.alongStart, wnd.alongEnd), y1: Math.max(wnd.alongStart, wnd.alongEnd), x0: Math.min(f, f + inward * depth), x1: Math.max(f, f + inward * depth) };
          }
          if (rectOverlap(r, zr) > 100) report(`${tag} blocks window ${wnd.id} (${wnd.facade}, sill ${wnd.sillAFF ?? wnd.sillZ})`);
        }
      }
      // doors
      if (!IGNORE_DOORS.has(it.type)) {
        for (const d of fl.doors) {
          const cz = d.swing && d.swing.clearZone;
          if (!cz) continue;
          if (!zOverlap(z0, z1, d.zBottom, d.zTop)) continue;
          if (sweptArea(d, r) > 100) report(`${tag} obstructs swing zone of door ${d.id}` + (DOOR_STOPS[d.id] !== undefined ? ` (door stop ${DOOR_STOPS[d.id]}°)` : ''));
        }
      } else if (it.type === 'rug') {
        for (const d of fl.doors) { const cz = d.swing && d.swing.clearZone; if (cz && rectOverlap(r, cz) > 100) warn(`${tag} lies under the swing of door ${d.id} (check door undercut)`); }
      }
      // stairs (ground items, except pendants above)
      if (it.type !== 'pendant') {
        for (const s of (fl.stairs || [])) {
          const c = clipPolyRect(s.footprint, shrink(r, 10));
          if (c.length >= 3 && polyArea(c) > 400 && zOverlap(z0, z1, s.zBottom ?? 0, s.zTop ?? 3330)) report(`${tag} overlaps stairs ${s.id}`);
        }
      }
      // floor openings / voids (items standing on missing floor)
      if (it.type !== 'pendant' && it.type !== 'curtain') {
        for (const o of (fl.floorOpenings || [])) {
          const c = clipPolyRect(o.polygon, shrink(r, 10));
          if (c.length >= 3 && polyArea(c) > 400) report(`${tag} stands over floor opening ${o.id}`);
        }
      }
      // fixed joinery
      if (!BACKGROUND.has(it.type)) {
        for (const f of fl.furniture) {
          if (f.movable) continue;
          if (!zOverlap(z0, z1, f.zBottom, f.zTop)) continue;
          if (rectOverlap(shrink(r, 10), f.bbox) > 400) report(`${tag} collides with fixed ${f.id}`);
        }
      }
      // room containment
      const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
      const inRoom = fl.rooms.some((rm) => ptInPoly(cx, cy, rm.polygon));
      const balcony = it.room === 'balcony';
      if (!inRoom && !balcony) warn(`${tag} centre (${Math.round(cx)}, ${Math.round(cy)}) is not inside any surveyed room`);
    }
    // item-item overlaps within a version
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (BACKGROUND.has(a.type) || BACKGROUND.has(b.type) || okPair(a.type, b.type)) continue;
        if (!zOverlap(a.min[2], a.max[2], b.min[2], b.max[2])) continue;
        const ra = shrink({ x0: a.min[0], x1: a.max[0], y0: a.min[1], y1: a.max[1] }, 15);
        const rb = shrink({ x0: b.min[0], x1: b.max[0], y0: b.min[1], y1: b.max[1] }, 15);
        if (rectOverlap(ra, rb) > 2000) warn(`[${vid}] ${a.id} (${a.type}) overlaps ${b.id} (${b.type})`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const lines = [];
lines.push('# Interior design verification report', '', `Generated ${new Date().toISOString()} — base \`${BASE}\` — project version \`${PV}\``, '');
lines.push(`**${errors.length} errors, ${warns.length} warnings** — ${checked} item placements checked.`, '');
lines.push('## Errors', ...(errors.length ? errors.map((e) => '- ' + e) : ['- none']), '');
lines.push('## Warnings', ...(warns.length ? warns.map((e) => '- ' + e) : ['- none']), '');
lines.push('## Passed checks', ...infos.map((e) => '- ' + e), '');
fs.writeFileSync(path.join(ROOT, `grzybowa/scratch/verify_report${PV_SUFFIX}.md`), lines.join('\n'));
console.log(lines.slice(0, 6).join('\n'));
if (errors.length) { console.log('\nERRORS:\n' + errors.map((e) => ' - ' + e).join('\n')); }
if (warns.length) { console.log('\nWARNINGS:\n' + warns.map((e) => ' - ' + e).join('\n')); }
process.exit(errors.length ? 1 : 0);
