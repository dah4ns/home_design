#!/usr/bin/env node
// dump_geometry.mjs — extracts a structured interior-design geometry summary of the house model.
//
// Loads data/*.js + js/*-store.js + js/wall-service.js in a Node `vm` context (see load_model.mjs),
// detects rooms by flood-filling a wall raster (non-uniform grid on exact wall coordinates), and writes:
//   grzybowa/scratch/geometry_summary.json
//   grzybowa/scratch/plan_{basement,ground,upper}.svg   (1 px = 20 mm, North up, X(=West) to the LEFT)
//
// Usage: /opt/homebrew/bin/node tools/geometry/dump_geometry.mjs [--out <dir>]
// Read-only with respect to the repo: it never modifies existing files.
import fs from 'node:fs';
import path from 'node:path';
import { loadModel, extractWalkthroughConstants, REPO } from './load_model.mjs';

const args = process.argv.slice(2);
const OUT_DIR = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : path.join(REPO, 'grzybowa', 'scratch');
fs.mkdirSync(OUT_DIR, { recursive: true });

const model = loadModel();
if (model.errors.length) { console.error('Script load errors:', model.errors); }
const WS = model.sandbox.WallService;
const WT = extractWalkthroughConstants();
const warnings = [];
const r0 = (v) => Math.round(v);

// ---------------------------------------------------------------------------------------------
// Floor configuration (levels as rendered by walkthrough_3d.html / WallService)
// ---------------------------------------------------------------------------------------------
const FLOORS = {
  basement: { key: 'basement', wallFloor: 'basement', furnFloor: 'basement', defFloor: -1, floorZ: -2470, label: 'Basement (-1 Piwnica)' },
  ground: { key: 'ground', wallFloor: 'ground', furnFloor: 'ground', defFloor: 0, floorZ: 0, label: 'Ground floor (Parter)' },
  upper: { key: 'upper', wallFloor: 'first', furnFloor: 'first', defFloor: 1, floorZ: 3330, label: 'Upper floor (Piętro)' }
};

// Open-plan boundaries / wall gaps that have no physical wall in the model. Used as zero-thickness
// flood-fill separators so that each named room becomes its own region; reported as `open_passage`.
const SEPARATORS = [
  // ground
  { floor: 'ground', axis: 'v', at: 6315, from: 6290, to: 11200, label: 'Open plan: 0.11 Salon | 0.12 Jadalnia (no wall, x=6315)' },
  { floor: 'ground', axis: 'h', at: 6290, from: 6495, to: 11915, label: 'Open plan: 0.13 Kuchnia | 0.12 Jadalnia (no wall, y=6290)' },
  { floor: 'ground', axis: 'v', at: 11915, from: 8360, to: 11200, label: 'Open plan: 0.12 Jadalnia | 0.07 Hall & stairs (no wall, x=11915 = GW_3 west face line; stair starts at x=11910)' },
  { floor: 'ground', axis: 'h', at: 11200, from: 15075, to: 16175, label: 'Opening: 0.07 Hall | 0.16 SW corridor (no door)' },
  { floor: 'ground', axis: 'v', at: 16355, from: 13420, to: 15250, label: 'MISSING WALL: 0.17 Sauna east side open to 0.16 corridor (x=16235..16355 strip, no wall/door modelled)' },
  { floor: 'ground', axis: 'h', at: 15130, from: 16355, to: 17705, label: 'MISSING WALL: 0.17 Sauna south side open to 0.10 Gym (GW_12 stops at x=17705)' },
  { floor: 'ground', axis: 'h', at: 15250, from: 15075, to: 16355, label: 'Opening: 0.16 SW corridor | 0.10 Gym (no wall/door)' },
  // upper
  { floor: 'upper', axis: 'h', at: 6940, from: 9525, to: 10575, label: 'Wall gap: 1.01 Sypialnia | 1.08 Garderoba (FW_7 stops at x=9525; 1050 mm open passage, no door)' },
  { floor: 'upper', axis: 'v', at: 15535, from: 7120, to: 8320, label: 'Opening: 1.06 Corridor | 1.06a door alcove (1200 mm, no door)' }
];

// Extra named spaces that ROOM_DEFINITIONS does not contain (seed rectangles only)
const EXTRA_DEFS = [
  { floor: 1, name: '1.06a Przedsionek (Door alcove to 1.04/1.05)', x0: 15535, x1: 17255, y0: 7120, y1: 8320, kind: 'room' },
  { floor: 1, name: 'VOID Pustka nad salonem (double-height void over 0.11 Salon)', x0: 95, x1: 6315, y0: 6290, y1: 11200, kind: 'void' }
];

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------
function inPoly(pt, poly) {
  const [x, y] = pt; let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function bboxOfPts(pts) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  return { x0, x1, y0, y1 };
}
function polyArea(loop) { let a = 0; for (let i = 0; i < loop.length; i++) { const p = loop[i], q = loop[(i + 1) % loop.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
function subtractIntervals(base, cuts) {
  // base [a,b]; cuts [[c,d],...] -> list of remaining [a,b]
  let parts = [base];
  for (const [c, d] of cuts) {
    const next = [];
    for (const [a, b] of parts) {
      if (d <= a || c >= b) { next.push([a, b]); continue; }
      if (c > a) next.push([a, c]);
      if (d < b) next.push([d, b]);
    }
    parts = next;
  }
  return parts;
}
function polyRects(poly) {
  // decompose a rectilinear polygon into horizontal-band rectangles
  const ys = Array.from(new Set(poly.map((p) => p[1]))).sort((a, b) => a - b);
  const xs = Array.from(new Set(poly.map((p) => p[0]))).sort((a, b) => a - b);
  const rects = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const ym = (ys[j] + ys[j + 1]) / 2; let start = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const inside = inPoly([(xs[i] + xs[i + 1]) / 2, ym], poly);
      if (inside && start === null) start = xs[i];
      if (!inside && start !== null) { rects.push({ x0: start, x1: xs[i], y0: ys[j], y1: ys[j + 1] }); start = null; }
    }
    if (start !== null) rects.push({ x0: start, x1: xs[xs.length - 1], y0: ys[j], y1: ys[j + 1] });
  }
  return rects;
}
function uniqSorted(arr) { return Array.from(new Set(arr.map(r0))).sort((a, b) => a - b); }
function facadeOf(n) {
  if (!n) return null;
  if (Math.abs(n[1]) > Math.abs(n[0])) return n[1] < 0 ? 'N' : 'S';
  return n[0] < 0 ? 'E' : 'W';
}
function roomIdOf(name) { const m = /^(-?\d+(?:\.\d+)?[a-z]?)\s/.exec(name); return m ? m[1] : name.split(' ')[0]; }

// ---------------------------------------------------------------------------------------------
// Model data
// ---------------------------------------------------------------------------------------------
const allWalls = WS.getWalls();
const slabs = WS.getFloors3D();
const stairs3D = WS.getStairs3D();
const windows3D = WS.getWindows3D({ activeOnly: false });
const furn3D = WS.getFurniture3D();
const slabById = Object.fromEntries(slabs.map((s) => [s.id, s]));
function inSlab(slab, p) {
  if (!slab || !Array.isArray(slab.footprint2D)) return false;
  if (!inPoly(p, slab.footprint2D)) return false;
  for (const h of slab.holes2D || []) if (h.polygon2D && inPoly(p, h.polygon2D)) return false;
  return true;
}
const CEILING_SLABS = {
  basement: ['FLOOR_LOWER_INSULATION', 'TERRACE_UPPER', 'CEILING_KITCHEN_DINING', 'FLOOR_UPPER_CONCRETE', 'ROOF_UPPER'],
  ground: ['CEILING_KITCHEN_DINING', 'TERRACE_UPPER', 'FLOOR_UPPER_CONCRETE', 'ROOF_GYM', 'ROOF_GARAGE', 'ROOF_UPPER'],
  upper: ['ROOF_UPPER']
};
function ceilingAt(floorKey, p) {
  const fz = FLOORS[floorKey].floorZ; let best = null;
  for (const id of CEILING_SLABS[floorKey]) {
    const s = slabById[id]; if (!s || s.zBottom <= fz) continue;
    if (inSlab(s, p) && (best === null || s.zBottom < best.z)) best = { z: s.zBottom, slab: id };
  }
  return best;
}
function hasFloorAt(floorKey, p) {
  if (floorKey === 'upper') return inSlab(slabById.FLOOR_UPPER_FLOORING, p);
  if (floorKey === 'ground') return inSlab(slabById.FLOOR_LOWER_FLOORING, p);
  return inSlab(slabById.FLOOR_BASEMENT, p);
}

// ---------------------------------------------------------------------------------------------
// Per-floor raster (non-uniform grid on exact coordinates) + flood fill room detection
// ---------------------------------------------------------------------------------------------
function buildFloor(floorKey) {
  const F = FLOORS[floorKey];
  const walls = allWalls.filter((w) => w.floor === F.wallFloor && w.id !== 'WALL_BAND');
  const seps = SEPARATORS.filter((s) => s.floor === floorKey);
  const defs = [...(WT.ROOM_DEFINITIONS || []), ...EXTRA_DEFS].filter((d) => d.floor === F.defFloor && d.name !== 'NE Covered Upper Balcony');
  const xsRaw = [-1500, 22000], ysRaw = [-1500, 22500];
  for (const w of walls) for (const p of w.footprint2D || []) { xsRaw.push(p[0]); ysRaw.push(p[1]); }
  for (const s of seps) { if (s.axis === 'v') { xsRaw.push(s.at); ysRaw.push(s.from, s.to); } else { ysRaw.push(s.at); xsRaw.push(s.from, s.to); } }
  const slabIds = [...CEILING_SLABS[floorKey], floorKey === 'upper' ? 'FLOOR_UPPER_FLOORING' : floorKey === 'ground' ? 'FLOOR_LOWER_FLOORING' : 'FLOOR_BASEMENT'];
  for (const id of slabIds) {
    const s = slabById[id]; if (!s) continue;
    for (const p of s.footprint2D || []) { xsRaw.push(p[0]); ysRaw.push(p[1]); }
    for (const h of s.holes2D || []) for (const p of h.polygon2D || []) { xsRaw.push(p[0]); ysRaw.push(p[1]); }
  }
  const xs = uniqSorted(xsRaw), ys = uniqSorted(ysRaw);
  const NX = xs.length - 1, NY = ys.length - 1;
  const idx = (i, j) => j * NX + i;
  const wallOf = new Array(NX * NY).fill(null);
  const floorOf = new Array(NX * NY).fill(false);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const c = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
    for (const w of walls) { if (w.footprint2D && inPoly(c, w.footprint2D)) { wallOf[idx(i, j)] = w.id; break; } }
    floorOf[idx(i, j)] = hasFloorAt(floorKey, c);
  }
  const blockedV = (iLine, cy) => seps.some((s) => s.axis === 'v' && s.at === xs[iLine] && cy >= s.from && cy <= s.to);
  const blockedH = (jLine, cx) => seps.some((s) => s.axis === 'h' && s.at === ys[jLine] && cx >= s.from && cx <= s.to);
  const comp = new Array(NX * NY).fill(-1);
  let nComp = 0;
  for (let j0 = 0; j0 < NY; j0++) for (let i0 = 0; i0 < NX; i0++) {
    if (wallOf[idx(i0, j0)] || comp[idx(i0, j0)] >= 0) continue;
    const stack = [[i0, j0]]; comp[idx(i0, j0)] = nComp;
    while (stack.length) {
      const [i, j] = stack.pop();
      const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
      const nb = [];
      if (i > 0 && !blockedV(i, cy)) nb.push([i - 1, j]);
      if (i < NX - 1 && !blockedV(i + 1, cy)) nb.push([i + 1, j]);
      if (j > 0 && !blockedH(j, cx)) nb.push([i, j - 1]);
      if (j < NY - 1 && !blockedH(j + 1, cx)) nb.push([i, j + 1]);
      for (const [a, b] of nb) { const k = idx(a, b); if (!wallOf[k] && comp[k] < 0) { comp[k] = nComp; stack.push([a, b]); } }
    }
    nComp++;
  }
  const exteriorComp = comp[idx(0, 0)];
  const cellAt = (x, y) => {
    let i = -1, j = -1;
    for (let a = 0; a < NX; a++) if (x >= xs[a] && x < xs[a + 1]) { i = a; break; }
    for (let b = 0; b < NY; b++) if (y >= ys[b] && y < ys[b + 1]) { j = b; break; }
    return i < 0 || j < 0 ? null : [i, j];
  };
  // name components with room definitions
  const compName = new Map();
  for (const d of defs) {
    let seed = null;
    const cand = [[(d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2]];
    for (let fx = 0.15; fx <= 0.85; fx += 0.14) for (let fy = 0.15; fy <= 0.85; fy += 0.14) cand.push([d.x0 + fx * (d.x1 - d.x0), d.y0 + fy * (d.y1 - d.y0)]);
    for (const p of cand) { const c = cellAt(p[0], p[1]); if (c && !wallOf[idx(c[0], c[1])]) { seed = c; break; } }
    if (!seed) { warnings.push(`${floorKey}: no seed cell for ${d.name}`); continue; }
    const k = comp[idx(seed[0], seed[1])];
    if (k === exteriorComp) { warnings.push(`${floorKey}: ${d.name} seed lies in exterior region`); continue; }
    if (compName.has(k)) { warnings.push(`${floorKey}: ${d.name} merges with ${compName.get(k).name} (no separating wall)`); continue; }
    compName.set(k, d);
  }
  return { F, floorKey, walls, seps, defs, xs, ys, NX, NY, idx, wallOf, floorOf, comp, nComp, exteriorComp, compName, cellAt };
}

function rectsFromCells(G, cellSet) {
  // merge rows of runs then identical runs vertically
  const rows = [];
  for (let j = 0; j < G.NY; j++) {
    const runs = []; let start = -1;
    for (let i = 0; i <= G.NX; i++) {
      const on = i < G.NX && cellSet.has(G.idx(i, j));
      if (on && start < 0) start = i;
      if (!on && start >= 0) { runs.push([start, i - 1]); start = -1; }
    }
    rows.push(runs);
  }
  const rects = []; let open = [];
  for (let j = 0; j <= G.NY; j++) {
    const runs = j < G.NY ? rows[j] : [];
    const nextOpen = [];
    for (const o of open) {
      if (runs.some((r) => r[0] === o.i0 && r[1] === o.i1)) { o.j1 = j; nextOpen.push(o); }
      else rects.push(o);
    }
    for (const r of runs) if (!nextOpen.some((o) => o.i0 === r[0] && o.i1 === r[1])) nextOpen.push({ i0: r[0], i1: r[1], j0: j, j1: j });
    open = nextOpen;
  }
  return rects.map((o) => ({ x0: G.xs[o.i0], x1: G.xs[o.i1 + 1], y0: G.ys[o.j0], y1: G.ys[o.j1 + 1] }))
    .map((r) => ({ ...r, w: r.x1 - r.x0, d: r.y1 - r.y0 }))
    .sort((a, b) => (b.w * b.d) - (a.w * a.d));
}
function outlineFromCells(G, cellSet) {
  // directed boundary edges (CCW in x-right/y-down math sense doesn't matter); chain into loops
  const edges = new Map(); const key = (p) => p[0] + ',' + p[1];
  const add = (a, b) => { const k = key(a); if (!edges.has(k)) edges.set(k, []); edges.get(k).push(b); };
  for (const k of cellSet) {
    const i = k % G.NX, j = Math.floor(k / G.NX);
    const x0 = G.xs[i], x1 = G.xs[i + 1], y0 = G.ys[j], y1 = G.ys[j + 1];
    if (!(j > 0 && cellSet.has(G.idx(i, j - 1)))) add([x0, y0], [x1, y0]);
    if (!(i < G.NX - 1 && cellSet.has(G.idx(i + 1, j)))) add([x1, y0], [x1, y1]);
    if (!(j < G.NY - 1 && cellSet.has(G.idx(i, j + 1)))) add([x1, y1], [x0, y1]);
    if (!(i > 0 && cellSet.has(G.idx(i - 1, j)))) add([x0, y1], [x0, y0]);
  }
  const loops = [];
  while (edges.size) {
    const startK = edges.keys().next().value; const start = startK.split(',').map(Number);
    const loop = [start]; let cur = start;
    for (let guard = 0; guard < 100000; guard++) {
      const k = key(cur); const lst = edges.get(k); if (!lst || !lst.length) break;
      const nxt = lst.shift(); if (!lst.length) edges.delete(k);
      if (nxt[0] === start[0] && nxt[1] === start[1]) break;
      loop.push(nxt); cur = nxt;
    }
    // drop collinear points
    const simp = loop.filter((p, n) => {
      const a = loop[(n - 1 + loop.length) % loop.length], b = loop[(n + 1) % loop.length];
      return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]));
    });
    loops.push(simp);
  }
  loops.sort((a, b) => Math.abs(polyArea(b)) - Math.abs(polyArea(a)));
  return loops;
}

// ---------------------------------------------------------------------------------------------
// Build rooms
// ---------------------------------------------------------------------------------------------
const G = {};
const out = { meta: {}, floors: {}, roomDefinitionsRaw: WT.ROOM_DEFINITIONS, teleportPresets: { exterior: WT.EXTERIOR_PRESETS, ground: WT.GROUND_PRESETS, upper: WT.UPPER_PRESETS }, warnings };

function roomLookup(floorKey, x, y) {
  const g = G[floorKey]; const c = g.cellAt(x, y); if (!c) return null;
  const k = g.idx(c[0], c[1]);
  if (g.wallOf[k]) return { wall: g.wallOf[k] };
  const comp = g.comp[k];
  if (comp === g.exteriorComp) return { room: 'EXTERIOR', exterior: true };
  const r = g.roomsByComp.get(comp);
  if (!r) return { room: `UNNAMED_${floorKey}_${comp}` };
  return { room: r.id, name: r.name, void: floorKey === 'upper' ? !g.floorOf[k] : false };
}

for (const floorKey of Object.keys(FLOORS)) {
  const g = buildFloor(floorKey); G[floorKey] = g;
  const F = g.F;
  g.roomsByComp = new Map();
  const rooms = [];
  // gather cells per comp
  const cellsByComp = new Map();
  for (let k = 0; k < g.NX * g.NY; k++) { const c = g.comp[k]; if (c < 0 || c === g.exteriorComp) continue; if (!cellsByComp.has(c)) cellsByComp.set(c, new Set()); cellsByComp.get(c).add(k); }
  for (const [c, cells] of cellsByComp) {
    const def = g.compName.get(c);
    let area = 0; for (const k of cells) { const i = k % g.NX, j = Math.floor(k / g.NX); area += (g.xs[i + 1] - g.xs[i]) * (g.ys[j + 1] - g.ys[j]); }
    if (!def) {
      if (area > 50000) warnings.push(`${floorKey}: unnamed enclosed space ${Math.round(area / 1e4) / 100} m² (component ${c})`);
      continue;
    }
    const floorCells = new Set(), voidCells = new Set();
    for (const k of cells) (g.floorOf[k] ? floorCells : voidCells).add(k);
    const isVoidRoom = def.kind === 'void' || floorCells.size === 0;
    // upper floor: rooms are the floored part only (voids reported separately);
    // ground/basement: rooms include floor openings (stair holes), reported as floorOpeningZones
    const mainCells = isVoidRoom || floorKey !== 'upper' ? cells : floorCells;
    const rects = rectsFromCells(g, mainCells);
    const loops = outlineFromCells(g, mainCells);
    const bb = bboxOfPts(loops[0]);
    let mainArea = 0; for (const r of rects) mainArea += r.w * r.d;
    // ceiling zones
    const zoneMap = new Map();
    for (const k of mainCells) {
      const i = k % g.NX, j = Math.floor(k / g.NX);
      const ce = ceilingAt(floorKey, [(g.xs[i] + g.xs[i + 1]) / 2, (g.ys[j] + g.ys[j + 1]) / 2]);
      const key = ce ? ce.z + '|' + ce.slab : 'open|none';
      if (!zoneMap.has(key)) zoneMap.set(key, new Set());
      zoneMap.get(key).add(k);
    }
    const ceilingZones = [...zoneMap.entries()].map(([key, set]) => {
      const [z, slab] = key.split('|');
      const zr = rectsFromCells(g, set);
      const a = zr.reduce((s, r) => s + r.w * r.d, 0);
      const note = floorKey === 'basement' && slab !== 'FLOOR_LOWER_INSULATION' ? 'stair opening (open up to ground floor 0.14 Spiżarnia)' : undefined;
      return { ceilingZ: z === 'open' ? null : Number(z), clearHeight: z === 'open' ? null : Number(z) - F.floorZ, slab, note, areaM2: +(a / 1e6).toFixed(2), rects: zr };
    }).sort((a, b) => b.areaM2 - a.areaM2);
    const id = def.kind === 'void' ? 'VOID_SALON' : roomIdOf(def.name);
    const defRect = { x0: def.x0, x1: def.x1, y0: def.y0, y1: def.y1 };
    const room = {
      id, name: def.name, kind: isVoidRoom ? 'void' : 'room', floor: floorKey, floorZ: F.floorZ,
      bbox: { ...bb, w: bb.x1 - bb.x0, d: bb.y1 - bb.y0 },
      isRectangular: rects.length === 1,
      areaM2: +(mainArea / 1e6).toFixed(2),
      polygon: loops[0], holes: loops.slice(1),
      rects,
      ceilingZones,
      clearHeightMin: Math.min(...ceilingZones.filter((z) => z.clearHeight && !z.note).map((z) => z.clearHeight)),
      clearHeightMax: Math.max(...ceilingZones.filter((z) => z.clearHeight && !z.note).map((z) => z.clearHeight)),
      doubleHeight: floorKey !== 'basement' && ceilingZones.some((z) => z.clearHeight && z.clearHeight > 4500),
      voidZones: voidCells.size && !isVoidRoom && floorKey === 'upper' ? rectsFromCells(g, voidCells) : [],
      floorOpeningZones: voidCells.size && floorKey !== 'upper' ? rectsFromCells(g, voidCells) : [],
      roomDefinitionRect: defRect,
      roomDefinitionMatches: Math.abs(defRect.x0 - bb.x0) <= 20 && Math.abs(defRect.x1 - bb.x1) <= 20 && Math.abs(defRect.y0 - bb.y0) <= 20 && Math.abs(defRect.y1 - bb.y1) <= 20 && rects.length === 1,
      cells: mainCells
    };
    if (!room.roomDefinitionMatches) room.roomDefinitionNote = `ROOM_DEFINITIONS rect x ${defRect.x0}..${defRect.x1}, y ${defRect.y0}..${defRect.y1} differs from detected clear extent x ${bb.x0}..${bb.x1}, y ${bb.y0}..${bb.y1}${rects.length > 1 ? ' (non-rectangular: ' + rects.length + ' rects)' : ''}`;
    rooms.push(room); g.roomsByComp.set(c, room);
  }
  if (floorKey === 'upper') {
    const def = (WT.ROOM_DEFINITIONS || []).find((d) => d.name === 'NE Covered Upper Balcony');
    if (def) {
      const t = slabById.TERRACE_UPPER;
      rooms.push({
        id: 'BALCONY_NE', name: 'NE Covered Upper Balcony (exterior terrace)', kind: 'exterior', floor: 'upper', floorZ: t ? t.zTop : 3330,
        bbox: { x0: 95, x1: 6115, y0: 3170, y1: 5890, w: 6020, d: 2720 }, isRectangular: true,
        areaM2: +((6020 * 2720) / 1e6).toFixed(2), polygon: [[95, 3170], [6115, 3170], [6115, 5890], [95, 5890]], holes: [],
        rects: [{ x0: 95, x1: 6115, y0: 3170, y1: 5890, w: 6020, d: 2720 }],
        ceilingZones: [{ ceilingZ: 6300, clearHeight: 6300 - 3330, slab: 'ROOF_UPPER (overhang)', areaM2: 16.37, rects: [] }],
        clearHeightMin: 2970, clearHeightMax: 2970, doubleHeight: false, voidZones: [],
        roomDefinitionRect: { x0: def.x0, x1: def.x1, y0: def.y0, y1: def.y1 }, roomDefinitionMatches: false,
        roomDefinitionNote: `Walkable terrace tiles x 95..6115, y 3170..5890 (TERRACE_UPPER top z=${t ? t.zTop : 3330}); glass balustrade along N (y≈2805..2825) and E (x≈-270..-250) edges; ROOM_DEFINITIONS rect (x -285..6115, y 2790..5890) is to the outer wall faces below.`,
        cells: new Set()
      });
    }
  }
  out.floors[floorKey] = { key: floorKey, label: F.label, floorZ: F.floorZ, rooms, walls: [], doors: [], openPassages: [], windows: [], furniture: [], stairs: [], floorOpenings: [], obstacles: [] };
}

// ---------------------------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------------------------
const floorKeyOfWall = (w) => (w.floor === 'basement' ? 'basement' : w.floor === 'ground' ? 'ground' : w.floor === 'first' ? 'upper' : null);
for (const w of allWalls) {
  const fk = floorKeyOfWall(w); if (!fk) continue;
  const bb = bboxOfPts(w.footprint2D || [[w.x1, w.y1], [w.x2, w.y2]]);
  const axis = w.axis || (bb.x1 - bb.x0 > bb.y1 - bb.y0 ? 'x' : 'y');
  // rooms on each side (sample at middle of the wall, 250 mm off each face)
  const mid = axis === 'x' ? [(bb.x0 + bb.x1) / 2, null] : [null, (bb.y0 + bb.y1) / 2];
  const sideRooms = new Set();
  const n = 9;
  for (let s = 1; s < n; s++) {
    const t = s / n;
    if (axis === 'x') {
      const x = bb.x0 + t * (bb.x1 - bb.x0);
      for (const y of [bb.y0 - 250, bb.y1 + 250]) { const r = roomLookup(fk, x, y); if (r && r.room) sideRooms.add(r.room); }
    } else {
      const y = bb.y0 + t * (bb.y1 - bb.y0);
      for (const x of [bb.x0 - 250, bb.x1 + 250]) { const r = roomLookup(fk, x, y); if (r && r.room) sideRooms.add(r.room); }
    }
  }
  void mid;
  out.floors[fk].walls.push({
    id: w.id, name: w.name, category: w.category === 'internal' ? 'interior' : w.category, axis,
    thickness: w.thickness, zBottom: w.zBottom, zTop: w.zTop,
    footprint: w.footprint2D, bbox: bb,
    start: axis === 'x' ? [bb.x0, (bb.y0 + bb.y1) / 2] : [(bb.x0 + bb.x1) / 2, bb.y0],
    end: axis === 'x' ? [bb.x1, (bb.y0 + bb.y1) / 2] : [(bb.x0 + bb.x1) / 2, bb.y1],
    plasterMm: w.totalPlasterThicknessMm ? w.totalPlasterThicknessMm / (w.category === 'internal' ? 2 : 1) : 0,
    roomsDataLabel: w.rooms,
    roomsDetected: [...sideRooms],
    openingIds: (w.openings || []).map((o) => o.id)
  });
}

// ---------------------------------------------------------------------------------------------
// Doors (interior doors from wall openings + exterior doors) and open passages
// ---------------------------------------------------------------------------------------------
function sideSamples(fk, axis, bb, along) {
  if (axis === 'x') return { minus: roomLookup(fk, along, bb.y0 - 250), plus: roomLookup(fk, along, bb.y1 + 250), minusDir: 'N (-y)', plusDir: 'S (+y)' };
  return { minus: roomLookup(fk, bb.x0 - 250, along), plus: roomLookup(fk, bb.x1 + 250, along), minusDir: 'E (-x)', plusDir: 'W (+x)' };
}
const rn = (r) => (r ? (r.room || (r.wall ? 'wall:' + r.wall : '?')) : '?');
for (const w of allWalls) {
  const fk = floorKeyOfWall(w); if (!fk) continue;
  const bb = bboxOfPts(w.footprint2D);
  const axis = w.axis || (bb.x1 - bb.x0 > bb.y1 - bb.y0 ? 'x' : 'y');
  for (const o of w.openings || []) {
    if (o.kind === 'window') continue;
    const along = (o.start + o.end) / 2;
    const ss = sideSamples(fk, axis, bb, along);
    const width = o.end - o.start;
    const cx = axis === 'x' ? along : (bb.x0 + bb.x1) / 2, cy = axis === 'x' ? (bb.y0 + bb.y1) / 2 : along;
    const d = {
      id: o.id, kind: o.kind, wallId: w.id, axis, center: [r0(cx), r0(cy)],
      alongStart: o.start, alongEnd: o.end, width, height: o.zMax - o.zMin, zBottom: o.zMin, zTop: o.zMax,
      wallFaces: axis === 'x' ? { y0: bb.y0, y1: bb.y1 } : { x0: bb.x0, x1: bb.x1 },
      connects: [rn(ss.minus), rn(ss.plus)], connectsSides: [ss.minusDir, ss.plusDir]
    };
    if (o.kind === 'interior_door') {
      const sd = o.swingDir || 1, hs = !!o.hingeStart, leaf = Math.min(width, 1100);
      const hinge = hs ? o.start : o.end;
      const intoRoom = sd > 0 ? rn(ss.plus) : rn(ss.minus);
      let zone;
      if (axis === 'x') { const y0 = sd > 0 ? bb.y1 : bb.y0 - leaf; zone = { x0: hs ? o.start : o.end - leaf, x1: hs ? o.start + leaf : o.end, y0, y1: y0 + leaf }; }
      else { const x0 = sd > 0 ? bb.x1 : bb.x0 - leaf; zone = { x0, x1: x0 + leaf, y0: hs ? o.start : o.end - leaf, y1: hs ? o.start + leaf : o.end }; }
      d.swing = { swingDir: sd, hingeStart: hs, hingeAt: axis === 'x' ? `x=${hinge}` : `y=${hinge}`, opensInto: intoRoom, leafMm: leaf, clearZone: zone, source: 'walls.js swingDir/hingeStart (as drawn by plumbing-2d.js)' };
    } else if (o.kind === 'entrance_door') d.swing = { opensInto: 'EXTERIOR (outward, per floor_plan.html)', note: 'Main entrance with sidelight' };
    else if (o.kind === 'garage_door') d.swing = { opensInto: 'overhead sectional', note: 'Garage door' };
    out.floors[fk].doors.push(d);
  }
}
// Balcony door D1 is the floor-level part of corner window O14b (UW_TERRACE_EAST)
{
  const win = windows3D.find((w) => w.id === 'O14b');
  if (win && Array.isArray(win.outerLoop)) {
    const low = win.outerLoop.filter((p) => p[2] <= 3335).map((p) => p[1]);
    if (low.length >= 2) {
      const y0 = Math.min(...low), y1 = Math.max(...low);
      const wall = allWalls.find((w) => w.id === 'UW_TERRACE_EAST');
      const bb = bboxOfPts(wall.footprint2D);
      const ss = sideSamples('upper', 'y', { x0: 6115, x1: 6495 }, (y0 + y1) / 2);
      out.floors.upper.doors.push({
        id: 'D1 (part of O14b)', kind: 'balcony_door', wallId: 'UW_TERRACE_EAST', axis: 'y', center: [r0((bb.x0 + bb.x1) / 2), r0((y0 + y1) / 2)],
        alongStart: y0, alongEnd: y1, width: y1 - y0, height: 6130 - 3330, zBottom: 3330, zTop: 6130,
        wallFaces: { x0: 6115, x1: 6495 }, connects: ['BALCONY_NE', rn(ss.plus)], connectsSides: ['E (-x)', 'W (+x)'],
        swing: { opensInto: 'unknown (glazed terrace door, swing not modelled)' }
      });
    }
  }
}
for (const s of SEPARATORS) {
  const fk = s.floor; const mid = (s.from + s.to) / 2;
  const a = s.axis === 'v' ? roomLookup(fk, s.at - 150, mid) : roomLookup(fk, mid, s.at - 150);
  const b = s.axis === 'v' ? roomLookup(fk, s.at + 150, mid) : roomLookup(fk, mid, s.at + 150);
  out.floors[fk].openPassages.push({
    id: `OPEN_${fk}_${s.axis}${s.at}`, kind: s.label.startsWith('MISSING') ? 'missing_wall' : 'open_passage',
    line: s.axis === 'v' ? { x: s.at, y0: s.from, y1: s.to } : { y: s.at, x0: s.from, x1: s.to },
    width: s.to - s.from, connects: [rn(a), rn(b)], note: s.label
  });
}

// ---------------------------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------------------------
for (const win of windows3D) {
  const wall = allWalls.find((w) => w.id === win.hostWallId); if (!wall) continue;
  const fk = floorKeyOfWall(wall);
  const bb = bboxOfPts(wall.footprint2D);
  const n = win.normal || [0, -1, 0];
  const facade = facadeOf(n);
  const axis = Math.abs(n[1]) > Math.abs(n[0]) ? 'x' : 'y';
  const lp = win.outerLoop || [];
  const al = lp.map((p) => (axis === 'x' ? p[0] : p[1]));
  const a0 = Math.min(...al), a1 = Math.max(...al);
  const zs = lp.map((p) => p[2]);
  const zMin = Math.min(...zs), zMax = Math.max(...zs);
  // interior face = wall face opposite to outward normal
  const interiorFace = axis === 'x' ? (n[1] < 0 ? bb.y1 : bb.y0) : (n[0] < 0 ? bb.x1 : bb.x0);
  const inward = axis === 'x' ? -Math.sign(n[1]) : -Math.sign(n[0]);
  const lit = [];
  for (let a = a0 + 25; a < a1; a += 50) {
    const p = axis === 'x' ? [a, interiorFace + inward * 200] : [interiorFace + inward * 200, a];
    const r = roomLookup(fk, p[0], p[1]);
    const id = r ? (r.room || 'wall:' + r.wall) + (r.void ? ' (void)' : '') : '?';
    const last = lit[lit.length - 1];
    if (last && last.room === id) last.to = a + 25; else lit.push({ room: id, from: a - 25, to: a + 25 });
  }
  for (const l of lit) { l.from = Math.max(a0, r0(l.from)); l.to = Math.min(a1, r0(l.to)); }
  for (let q = lit.length - 1; q >= 0; q--) if (lit[q].room.startsWith('wall:')) lit.splice(q, 1);
  const fz = FLOORS[fk].floorZ;
  out.floors[fk].windows.push({
    id: win.id, active: !!win.active, type: win.openingType, wallId: win.hostWallId, facade, axis,
    alongStart: a0, alongEnd: a1, width: a1 - a0, interiorFaceCoord: interiorFace,
    extentText: axis === 'x' ? `x ${a0}..${a1} @ y=${interiorFace} (interior face)` : `y ${a0}..${a1} @ x=${interiorFace} (interior face)`,
    sillZ: zMin, headZ: zMax, sillAFF: zMin - fz, headAFF: zMax - fz, height: zMax - zMin,
    outlineNote: lp.length > 4 ? 'non-rectangular outline (floor-level door part D1 + raised fixed pane)' : undefined,
    rooms: lit, roomDataLabel: win.room
  });
}

// ---------------------------------------------------------------------------------------------
// Stairs, floor openings, guardrails
// ---------------------------------------------------------------------------------------------
for (const s of stairs3D) {
  const rec = { id: s.id, name: s.name, footprint: s.footprint2D, bbox: { x0: s.xMin, x1: s.xMax, y0: s.yMin, y1: s.yMax }, zBottom: s.zBottom, zTop: s.zTop, flightWidth: s.flightWidthMm, risers: s.riserCount, riserH: s.riserHeightMm, tread: s.treadDepthMm, rooms: s.rooms, planCutLine: s.planCutLine2D };
  if (s.id === 'STAIRS_1') {
    out.floors.ground.stairs.push({ ...rec, note: 'Bottom step x 15175..16175, y 9370..9640 (entered from the south, from the 0.07 hall); winder turn x 15175..16175, y 8360..9370 (z 220..740); straight flight x 11910..15175, y 8360..9370 (along GW_7) rising toward the EAST (decreasing x) to z=3330 at x=11910. Soffit is roughly z = 740 + (15175 - x) * 0.79, so >= ~2.0 m headroom under the flight only for x < ~13300 (the under-stair WC door D_GW7_2 is at x 12195..13055).' });
    out.floors.upper.stairs.push({ ...rec, note: 'Arrives on upper landing at x 10695..11910, y 8360..9370; stairwell void x 11910..15535, y 8360..9370 (guardrail along y≈8300..8355).' });
  } else if (s.id === 'STAIRS_BASEMENT') {
    out.floors.basement.stairs.push({ ...rec, note: 'Lower flight x 4205..5495 at y 5210..6070 arrives at basement floor near x=4205 (east end).' });
    out.floors.ground.floorOpenings.push({ id: 'VOID_SPIZARNIA_STAIRS', room: '0.14', polygon: s.footprint2D, bbox: { x0: s.xMin, x1: s.xMax, y0: s.yMin, y1: s.yMax }, note: 'Basement stair opening inside 0.14 Spiżarnia (top step at y=4770, x 5495..6315).' });
  }
}
out.floors.upper.floorOpenings.push(
  { id: 'VOID_SALON', polygon: [[95, 6290], [6315, 6290], [6315, 11200], [95, 11200]], note: 'Double-height void over 0.11 Salon (no upper floor); bounded by FW_9 (x 6315..6495) toward 1.08 Garderoba.' },
  { id: 'VOID_STAIRWELL_HALL', polygon: [[11910, 8360], [15535, 8360], [15535, 11200], [10695, 11200], [10695, 9370], [11910, 9370]], note: 'Stairwell + High Hall void over 0.07 (and over the 0.12 strip x 10695..11910, y 9370..11200).' }
);
out.floors.upper.obstacles.push(
  { id: 'GUARD_STAIRWELL_N', kind: 'guardrail', bbox: { x0: 11912, x1: 15530, y0: 8300, y1: 8355 }, zTop: 4230, note: 'Guardrail (posts + rail, top z=4230 = +900 AFF) along the north edge of the stairwell void, inside the corridor floor' },
  { id: 'GUARD_GALLERY_S', kind: 'guardrail', bbox: { x0: 10697, x1: 11908, y0: 9310, y1: 9370 }, zTop: 4230, note: 'Gallery guardrail at the south edge of the upper landing overlooking the High Hall' }
);
out.floors.ground.obstacles.push({ id: 'STAIR_BALUSTRADE_GF', kind: 'balustrade', bbox: { x0: 11910, x1: 15175, y0: 9310, y1: 9380 }, zTop: null, note: 'South balustrade of STAIRS_1 straight flight (walkthrough collision box)' });
out.floors.basement.obstacles.push(
  { id: 'STAIRS_BASEMENT_NORTH_CHEEK', kind: 'stair cheek', bbox: { x0: 4205, x1: 6315, y0: 5150, y1: 5210 }, note: 'walkthrough collision box only' },
  { id: 'STAIRS_BASEMENT_WEST_CHEEK', kind: 'stair cheek', bbox: { x0: 6315, x1: 6395, y0: 4770, y1: 6070 }, note: 'walkthrough collision box only' }
);

// ---------------------------------------------------------------------------------------------
// Furniture & built-ins
// ---------------------------------------------------------------------------------------------
function shortLabel(f) {
  const id = f.id;
  const map = { KITCHEN_ISLAND: 'Island', KITCHEN_COUNTERTOP: 'Worktop', KITCHEN_SINK_N2: 'Sink', PANTRY_FRIDGE: 'Freezer', PANTRY_COUNTERTOP: 'P.top', PANTRY_STAIR_POST: 'Post', SOFA_LIVING_1: 'Sofa L226', BED_MASTER_1: 'Bed', BOOKCASE_MASTER_1: 'Books', LAUNDRY_HANGING_NICHE: 'Hang' };
  if (map[id]) return map[id];
  return id.replace(/^CAB_(KITCHEN|PANTRY|LAUNDRY|DINING_ROOM)_/, '').replace(/^KITCHEN_SPLASHBACK_GLASS.*/, 'Glass').replace('LEFT_DRYING_BAY', 'Dry').replace('LEFT_TALL', 'Tall').replace('RIGHT_1600', 'Util').replace('BASE_800', 'Hamp').replace('HOUSEKEEPING', 'Mops').replace('CORNER_BUCKET', 'Bkt');
}
for (const f of furn3D) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of [...(f.skeletonParts3D || []), ...(f.frontParts3D || [])]) for (const fc of p.faces3D || []) for (const q of fc.loop3D || []) {
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]);
  }
  if (!isFinite(x0)) { x0 = f.xMin; x1 = f.xMax; y0 = f.yMin; y1 = f.yMax; z0 = f.zBottom; z1 = f.zTop; }
  const fk = f.floor === 'first' ? 'upper' : f.floor === 'basement' ? 'basement' : 'ground';
  const fz = FLOORS[fk].floorZ;
  // room by max overlap with room rects
  let best = null, bestA = 0;
  for (const r of out.floors[fk].rooms) for (const rc of r.rects) {
    const a = Math.max(0, Math.min(x1, rc.x1) - Math.max(x0, rc.x0)) * Math.max(0, Math.min(y1, rc.y1) - Math.max(y0, rc.y0));
    if (a > bestA) { bestA = a; best = r.id; }
  }
  const zb = r0(z0) - fz;
  out.floors[fk].furniture.push({
    id: f.id, label: shortLabel(f), name: f.shortName || f.name, category: f.category, subtype: f.subtype || null,
    source: f.isRoomFurniture ? 'data/room_furniture.js (movable, RoomFurnitureStore)' : 'data/furniture.js (fixed built-in)',
    movable: !!f.isRoomFurniture,
    bbox: { x0: r0(x0), x1: r0(x1), y0: r0(y0), y1: r0(y1), w: r0(x1 - x0), d: r0(y1 - y0) },
    declaredBbox: { x0: f.xMin, x1: f.xMax, y0: f.yMin, y1: f.yMax },
    zBottom: r0(z0), zTop: r0(z1), zBottomAFF: zb, zTopAFF: r0(z1) - fz,
    mount: zb >= 1000 ? 'wall-hung/high' : zb >= 300 ? 'raised' : 'floor-standing',
    room: best, roomDataLabel: f.room, hostWallId: f.hostWallId || null, frontNormal: f.normal,
    footprint: f.footprint2D || null,
    shownByFurnitureToggle: true,
    hiddenByCabinetFrontsToggle: (f.frontParts3D || []).length > 0 ? 'fronts only' : false,
    blocksWalkingInWalkthrough: f.isRoomFurniture ? true : (f.zBottom || 0) < 400
  });
}

// ---------------------------------------------------------------------------------------------
// Room boundary analysis: wall runs, doors/windows/furniture on each wall, free lengths
// ---------------------------------------------------------------------------------------------
for (const fk of Object.keys(FLOORS)) {
  const g = G[fk]; const FL = out.floors[fk];
  for (const room of FL.rooms) {
    if (!room.cells || !room.cells.size) { room.boundary = []; continue; }
    const edges = [];
    for (const k of room.cells) {
      const i = k % g.NX, j = Math.floor(k / g.NX);
      const x0 = g.xs[i], x1 = g.xs[i + 1], y0 = g.ys[j], y1 = g.ys[j + 1];
      const nbs = [
        { side: 'N', ni: i, nj: j - 1, coord: y0, a: x0, b: x1, axis: 'x' },
        { side: 'S', ni: i, nj: j + 1, coord: y1, a: x0, b: x1, axis: 'x' },
        { side: 'E', ni: i - 1, nj: j, coord: x0, a: y0, b: y1, axis: 'y' },
        { side: 'W', ni: i + 1, nj: j, coord: x1, a: y0, b: y1, axis: 'y' }
      ];
      for (const e of nbs) {
        if (e.ni < 0 || e.nj < 0 || e.ni >= g.NX || e.nj >= g.NY) continue;
        const nk = g.idx(e.ni, e.nj);
        if (room.cells.has(nk)) continue;
        let type, target;
        if (g.wallOf[nk]) { type = 'wall'; target = g.wallOf[nk]; }
        else {
          const nr = g.roomsByComp.get(g.comp[nk]);
          if (nr && nr.id === room.id) { type = 'void-edge'; target = 'void'; }
          else if (g.comp[nk] === g.exteriorComp) { type = 'exterior'; target = 'EXTERIOR'; }
          else { type = 'open'; target = nr ? nr.id : 'unnamed'; }
        }
        edges.push({ side: e.side, coord: e.coord, a: e.a, b: e.b, axis: e.axis, type, target });
      }
    }
    // merge contiguous edges
    edges.sort((p, q) => (p.side + p.coord + p.type + p.target).localeCompare(q.side + q.coord + q.type + q.target) || p.a - q.a);
    const runs = [];
    for (const e of edges) {
      const last = runs[runs.length - 1];
      if (last && last.side === e.side && last.coord === e.coord && last.type === e.type && last.target === e.target && last.b === e.a) last.b = e.b;
      else runs.push({ ...e });
    }
    // annotate wall runs
    const doorsHere = [...FL.doors];
    for (const run of runs) {
      run.length = run.b - run.a;
      if (run.type !== 'wall') continue;
      const items = [];
      for (const d of doorsHere) {
        if (d.wallId === run.target && d.axis === run.axis) {
          const c0 = Math.max(run.a, d.alongStart), c1 = Math.min(run.b, d.alongEnd);
          if (c1 > c0) items.push({ type: 'door', id: d.id, from: c0, to: c1, block: true });
        }
        if (d.swing && d.swing.clearZone) {
          const z = d.swing.clearZone;
          // strip 600 mm in front of the wall run, inside the room
          let sx0, sx1, sy0, sy1;
          if (run.axis === 'x') { sx0 = run.a; sx1 = run.b; sy0 = run.side === 'N' ? run.coord : run.coord - 600; sy1 = sy0 + 600; }
          else { sy0 = run.a; sy1 = run.b; sx0 = run.side === 'E' ? run.coord : run.coord - 600; sx1 = sx0 + 600; }
          const ix0 = Math.max(sx0, z.x0), ix1 = Math.min(sx1, z.x1), iy0 = Math.max(sy0, z.y0), iy1 = Math.min(sy1, z.y1);
          if (ix1 > ix0 + 1 && iy1 > iy0 + 1) {
            const c0 = run.axis === 'x' ? ix0 : iy0, c1 = run.axis === 'x' ? ix1 : iy1;
            if (!(d.wallId === run.target && d.axis === run.axis)) items.push({ type: 'door-swing', id: d.id, from: c0, to: c1, block: true });
          }
        }
      }
      for (const w of FL.windows) {
        if (w.wallId !== run.target || w.axis !== run.axis) continue;
        const c0 = Math.max(run.a, w.alongStart), c1 = Math.min(run.b, w.alongEnd);
        if (c1 > c0) items.push(w.active
          ? { type: 'window', id: w.id, from: c0, to: c1, sillAFF: w.sillAFF, headAFF: w.headAFF, block: true }
          : { type: 'window-inactive', id: w.id, from: c0, to: c1, sillAFF: w.sillAFF, block: false, note: 'inactive in data (not built in walkthrough)' });
      }
      for (const f of FL.furniture) {
        const b = f.bbox; let near, c0, c1;
        if (run.axis === 'x') { near = run.side === 'N' ? (b.y0 <= run.coord + 120 && b.y1 > run.coord) : (b.y1 >= run.coord - 120 && b.y0 < run.coord); c0 = Math.max(run.a, b.x0); c1 = Math.min(run.b, b.x1); }
        else { near = run.side === 'E' ? (b.x0 <= run.coord + 120 && b.x1 > run.coord) : (b.x1 >= run.coord - 120 && b.x0 < run.coord); c0 = Math.max(run.a, b.y0); c1 = Math.min(run.b, b.y1); }
        if (near && c1 > c0) items.push({ type: 'furniture', id: f.id, from: c0, to: c1, zAFF: [f.zBottomAFF, f.zTopAFF], block: true });
      }
      // stairs / floor openings / obstacles touching this wall run
      const blockers = [];
      if (fk !== 'upper') for (const s of FL.stairs) for (const rc of polyRects(s.footprint)) blockers.push({ type: 'stairs', id: s.id, b: rc });
      for (const o of FL.floorOpenings) if (fk !== 'upper') for (const rc of polyRects(o.polygon)) blockers.push({ type: 'floor-opening', id: o.id, b: rc });
      for (const o of FL.obstacles) blockers.push({ type: o.kind, id: o.id, b: o.bbox });
      for (const bl of blockers) {
        const b = bl.b; let near, c0, c1;
        if (run.axis === 'x') { near = run.side === 'N' ? (b.y0 <= run.coord + 120 && b.y1 > run.coord) : (b.y1 >= run.coord - 120 && b.y0 < run.coord); c0 = Math.max(run.a, b.x0); c1 = Math.min(run.b, b.x1); }
        else { near = run.side === 'E' ? (b.x0 <= run.coord + 120 && b.x1 > run.coord) : (b.x1 >= run.coord - 120 && b.x0 < run.coord); c0 = Math.max(run.a, b.y0); c1 = Math.min(run.b, b.y1); }
        if (near && c1 > c0 + 5 && !items.some((it) => it.id === bl.id && it.from === c0)) items.push({ type: bl.type, id: bl.id, from: c0, to: c1, block: true });
      }
      items.sort((p, q) => p.from - q.from);
      run.items = items;
      run.free = subtractIntervals([run.a, run.b], items.filter((it) => it.block).map((it) => [it.from, it.to])).filter(([p, q]) => q - p >= 300).map(([p, q]) => ({ from: p, to: q, length: q - p }));
      // segments usable for LOW furniture: subtract doors, swings, furniture, and only windows with sill < 500 AFF
      const lowCuts = items.filter((it) => it.block && (it.type !== 'window' || it.sillAFF < 500)).map((it) => [it.from, it.to]);
      run.freeLow = subtractIntervals([run.a, run.b], lowCuts).filter(([p, q]) => q - p >= 300).map(([p, q]) => {
        const ws = items.filter((it) => it.type === 'window' && it.sillAFF >= 500 && it.to > p && it.from < q);
        return { from: p, to: q, length: q - p, maxHeightAFF: ws.length ? Math.min(...ws.map((x) => x.sillAFF)) : null };
      }).filter((s) => s.maxHeightAFF !== null);
    }
    room.boundary = runs.map((r) => ({ side: r.side, axis: r.axis, coord: r.coord, from: r.a, to: r.b, length: r.length, type: r.type, target: r.target, items: r.items, freeFullHeight: r.free, freeBelowWindowSill: r.freeLow }));
    room.doors = FL.doors.filter((d) => d.connects.includes(room.id)).map((d) => d.id);
    room.openPassages = FL.openPassages.filter((p) => p.connects.includes(room.id)).map((p) => p.id);
    room.furniture = FL.furniture.filter((f) => f.room === room.id).map((f) => f.id);
    room.stairs = fk === 'upper' ? (room.id === '1.06' ? ['STAIRS_1 (arrives on landing x 10695..11910, y 8360..9370)'] : [])
      : FL.stairs.filter((s) => polyRects(s.footprint).some((sr) => room.rects.some((rc) => Math.min(sr.x1, rc.x1) - Math.max(sr.x0, rc.x0) > 50 && Math.min(sr.y1, rc.y1) - Math.max(sr.y0, rc.y0) > 50))).map((s) => s.id);
    room.windows = FL.windows.filter((w) => w.active && w.rooms.some((x) => x.room.split(' ')[0] === room.id)).map((w) => w.id);
  }
  // also windows on ground lighting double-height rooms from upper floor (O9/O10/O12 in voids)
  for (const room of FL.rooms) delete room.cells;
}
// Cross-floor: upper-level windows that light a ground double-height room through the void
const upperVoidWin = out.floors.upper.windows.filter((w) => w.rooms.some((r) => r.room.includes('(void)') || r.room === 'VOID_SALON'));
for (const w of upperVoidWin) {
  for (const r of w.rooms) {
    const fl = out.floors.ground; const mid = (r.from + r.to) / 2;
    const p = w.axis === 'x' ? [mid, w.interiorFaceCoord + (w.facade === 'N' ? 300 : -300)] : [w.interiorFaceCoord + (w.facade === 'E' ? 300 : -300), mid];
    const g = roomLookup('ground', p[0], p[1]);
    if (g && g.room) { r.alsoLightsGroundRoom = g.room; const gr = fl.rooms.find((x) => x.id === g.room); if (gr && !gr.windowsAboveFromUpperLevel) gr.windowsAboveFromUpperLevel = []; if (gr && !gr.windowsAboveFromUpperLevel.includes(w.id)) gr.windowsAboveFromUpperLevel.push(w.id); }
  }
}

// ---------------------------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------------------------
out.meta = {
  generatedBy: 'tools/geometry/dump_geometry.mjs',
  generatedAt: new Date().toISOString(),
  units: 'mm',
  axes: 'X: East(-285) -> West(20705); Y: North(-290) -> South(21130); Z up. "N wall" of a room = boundary at its min-Y edge, "S" = max-Y, "E" = min-X, "W" = max-X.',
  levels: {
    basement: 'finished floor z=-2470 (FLOOR_BASEMENT top); ceiling z=-220 (underside of FLOOR_LOWER_INSULATION) => 2250 clear',
    ground: 'finished floor z=0; ceiling = underside of FLOOR_UPPER_CONCRETE / ROOF_GYM / ROOF_GARAGE z=2960, suspended CEILING_KITCHEN_DINING z=2800, TERRACE_UPPER underside z=2850 over 0.14/0.15; double-height voids reach ROOF_UPPER underside z=6300',
    upper: 'finished floor z=3330 (FLOOR_UPPER_FLOORING top); ceiling z=6300 (ROOF_UPPER underside) => 2970 clear; exterior upper walls start at z=3430 so upper window sills are at >= +100 AFF'
  },
  clearDimensionsNote: 'Room extents are measured to the raw structural wall faces used by the 3D model (walls.js). The data also declares plaster (≈20 mm per interior face); subtract ~20 mm per side for a finished-face fit.',
  roomDetection: 'Flood fill on a raster built from exact wall footprints (doors treated as closed) with zero-thickness separators for open-plan boundaries (see openPassages). Seeds = ROOM_DEFINITIONS centres from walkthrough_3d.html (+2 extra spaces).',
  furnitureToggle: 'All items from WallService.getFurniture3D() (fixed data/furniture.js + movable data/room_furniture.js) are uploaded with isFurniture=true and are hidden by the walkthrough "Furniture" toggle; frontParts are additionally hidden by "Cabinet fronts". Stairs, guardrails, window frames and doors are NOT furniture.',
  separators: SEPARATORS,
  scriptLoadErrors: model.errors
};

const PV_SUFFIX = (process.env.PV && process.env.PV !== 'base') ? '_' + process.env.PV : '';
fs.writeFileSync(path.join(OUT_DIR, `geometry_summary${PV_SUFFIX}.json`), JSON.stringify(out, null, 1));

// ---------------------------------------------------------------------------------------------
// SVG plans (1 px = 20 mm). X increases to the LEFT (West on the left), Y increases downward (South down).
// ---------------------------------------------------------------------------------------------
const S = 20; const XMIN = -1000, XMAX = 22000, YMIN = -1000, YMAX = 22000; const M = 70;
const W_PX = (XMAX - XMIN) / S + 2 * M, H_PX = (YMAX - YMIN) / S + 2 * M;
const px = (x) => +(M + (XMAX - x) / S).toFixed(1);
const py = (y) => +(M + (y - YMIN) / S).toFixed(1);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ptsAttr = (poly) => poly.map((p) => `${px(p[0])},${py(p[1])}`).join(' ');
function rectEl(b, attrs) { const x = px(b.x1), y = py(b.y0); return `<rect x="${x}" y="${y}" width="${+((b.x1 - b.x0) / S).toFixed(1)}" height="${+((b.y1 - b.y0) / S).toFixed(1)}" ${attrs}/>`; }

function renderFloor(fk) {
  const FL = out.floors[fk]; const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W_PX}" height="${H_PX}" viewBox="0 0 ${W_PX} ${H_PX}" font-family="Helvetica, Arial, sans-serif">`);
  parts.push(`<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="#c9a227" stroke-width="1.5"/></pattern>
<pattern id="hatchB" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="10" stroke="#7aa6d6" stroke-width="1"/></pattern></defs>`);
  parts.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
  // grid
  for (let x = 0; x <= 21000; x += 1000) {
    const major = x % 2000 === 0;
    parts.push(`<line x1="${px(x)}" y1="${py(YMIN)}" x2="${px(x)}" y2="${py(YMAX)}" stroke="${major ? '#c8c8c8' : '#e6e6e6'}" stroke-width="${major ? 1 : 0.7}"/>`);
    if (major) { parts.push(`<text x="${px(x)}" y="${py(YMIN) - 6}" font-size="11" text-anchor="middle" fill="#555">${x}</text>`); parts.push(`<text x="${px(x)}" y="${py(YMAX) + 16}" font-size="11" text-anchor="middle" fill="#555">${x}</text>`); }
  }
  for (let y = 0; y <= 21000; y += 1000) {
    const major = y % 2000 === 0;
    parts.push(`<line x1="${px(XMAX)}" y1="${py(y)}" x2="${px(XMIN)}" y2="${py(y)}" stroke="${major ? '#c8c8c8' : '#e6e6e6'}" stroke-width="${major ? 1 : 0.7}"/>`);
    if (major) { parts.push(`<text x="${px(XMAX) - 6}" y="${py(y) + 4}" font-size="11" text-anchor="end" fill="#555">${y}</text>`); parts.push(`<text x="${px(XMIN) + 6}" y="${py(y) + 4}" font-size="11" text-anchor="start" fill="#555">${y}</text>`); }
  }
  // axis captions
  parts.push(`<text x="${W_PX / 2}" y="20" font-size="14" text-anchor="middle" font-weight="bold">${esc(FL.label)} — floor z=${FL.floorZ} mm — 1 px = 20 mm, grid 1 m (labels every 2 m)</text>`);
  parts.push(`<text x="${W_PX / 2}" y="40" font-size="12" text-anchor="middle" fill="#333">X (mm) increases to the LEFT = WEST  ◀────  |  ────▶ EAST (X decreasing)      Y (mm) increases DOWN = SOUTH</text>`);
  parts.push(`<text x="${W_PX - 30}" y="${M + 20}" font-size="18" font-weight="bold" text-anchor="middle">N</text><path d="M ${W_PX - 30} ${M + 26} l -8 22 l 8 -6 l 8 6 z" fill="#000"/>`);
  parts.push(`<text x="16" y="${H_PX / 2}" font-size="14" font-weight="bold" fill="#333">W</text><text x="${W_PX - 26}" y="${H_PX / 2}" font-size="14" font-weight="bold" fill="#333">E</text>`);
  // rooms
  for (const r of FL.rooms) {
    const fill = r.kind === 'void' ? 'url(#hatch)' : r.kind === 'exterior' ? '#eef6ee' : '#fbf8f1';
    parts.push(`<polygon points="${ptsAttr(r.polygon)}" fill="${fill}" stroke="none"/>`);
    for (const v of r.voidZones || []) parts.push(rectEl(v, 'fill="url(#hatch)" stroke="#c9a227" stroke-width="1" stroke-dasharray="4,3"'));
    for (const z of r.ceilingZones || []) if (z.clearHeight && z.clearHeight > 4500 && r.kind === 'room') for (const rc of z.rects) parts.push(rectEl(rc, 'fill="url(#hatchB)" stroke="#7aa6d6" stroke-width="1" stroke-dasharray="6,3"'));
  }
  for (const o of FL.floorOpenings || []) parts.push(`<polygon points="${ptsAttr(o.polygon)}" fill="none" stroke="#c9a227" stroke-width="1.5" stroke-dasharray="5,3"/>`);
  // stairs
  for (const s of FL.stairs) {
    const poly = fk === 'upper' ? [[11910, 8360], [15535, 8360], [15535, 9370], [11910, 9370]] : s.footprint;
    parts.push(`<polygon points="${ptsAttr(poly)}" fill="#e9e1d3" stroke="#8a7a5c" stroke-width="1.2"/>`);
    const bb = bboxOfPts(poly); const c = [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2];
    parts.push(`<text x="${px(c[0])}" y="${py(c[1]) + 4}" font-size="10" text-anchor="middle" fill="#6b5a3a">${esc(s.id)} z${s.zBottom}..${s.zTop}${fk === 'upper' ? ' (in stairwell void)' : ''}</text>`);
  }
  for (const gr of FL.obstacles || []) parts.push(rectEl(gr.bbox, 'fill="#9bb" stroke="#577" stroke-width="0.8"'));
  // furniture
  for (const f of FL.furniture) {
    const high = f.mount === 'wall-hung/high';
    const thin = f.bbox.w < 30 || f.bbox.d < 30;
    if (f.category === 'countertop' || thin) { parts.push(rectEl(f.bbox, 'fill="none" stroke="#777" stroke-width="0.8" stroke-dasharray="2,2"')); continue; }
    if (high) { parts.push(rectEl(f.bbox, 'fill="none" stroke="#666" stroke-width="0.8" stroke-dasharray="3,2"')); continue; }
    if (f.footprint && f.movable) parts.push(`<polygon points="${ptsAttr(f.footprint)}" fill="#b9b9b9" stroke="#555" stroke-width="0.8"/>`);
    else parts.push(rectEl(f.bbox, 'fill="#c4c4c4" stroke="#555" stroke-width="0.8"'));
    const cx = px((f.bbox.x0 + f.bbox.x1) / 2), cy = py((f.bbox.y0 + f.bbox.y1) / 2);
    const vertical = f.bbox.d > f.bbox.w * 1.6 && f.bbox.w < 800;
    parts.push(`<text x="${cx}" y="${cy + 3}" font-size="8" text-anchor="middle" fill="#222"${vertical ? ` transform="rotate(-90 ${cx} ${cy})"` : ''}>${esc(f.label)}</text>`);
  }
  // walls
  for (const w of FL.walls) parts.push(`<polygon points="${ptsAttr(w.footprint)}" fill="${w.category === 'exterior' ? '#262626' : '#4a4a4a'}" stroke="#111" stroke-width="0.5"/>`);
  // windows
  for (const w of FL.windows) {
    const wall = FL.walls.find((x) => x.id === w.wallId); if (!wall) continue;
    const b = w.axis === 'x' ? { x0: w.alongStart, x1: w.alongEnd, y0: wall.bbox.y0, y1: wall.bbox.y1 } : { x0: wall.bbox.x0, x1: wall.bbox.x1, y0: w.alongStart, y1: w.alongEnd };
    const col = w.active ? '#1e6fd9' : '#9cc3f5';
    parts.push(rectEl(b, `fill="${w.active ? '#cfe3ff' : '#eef5ff'}" stroke="${col}" stroke-width="1.2"${w.active ? '' : ' stroke-dasharray="3,2"'}`));
    const mid = (w.alongStart + w.alongEnd) / 2;
    const off = 420;
    const lx = w.axis === 'x' ? px(mid) : (w.facade === 'E' ? px(wall.bbox.x0 - off) : px(wall.bbox.x1 + off));
    const ly = w.axis === 'x' ? (w.facade === 'N' ? py(wall.bbox.y0 - off) : py(wall.bbox.y1 + off) + 8) : py(mid);
    const txt = `${w.id} sill${w.sillAFF}/head${w.headAFF}`;
    if (!w.active) continue;
    parts.push(`<text x="${lx}" y="${ly}" font-size="9" fill="${col}" text-anchor="middle"${w.axis === 'y' ? ` transform="rotate(-90 ${lx} ${ly})"` : ''}>${esc(txt)}</text>`);
  }
  // doors
  for (const d of FL.doors) {
    const wall = FL.walls.find((x) => x.id === d.wallId); if (!wall) continue;
    const b = d.axis === 'x' ? { x0: d.alongStart, x1: d.alongEnd, y0: wall.bbox.y0 - 10, y1: wall.bbox.y1 + 10 } : { x0: wall.bbox.x0 - 10, x1: wall.bbox.x1 + 10, y0: d.alongStart, y1: d.alongEnd };
    parts.push(rectEl(b, 'fill="#ffffff" stroke="#d11" stroke-width="1.3"'));
    if (d.swing && d.swing.clearZone) {
      const z = d.swing.clearZone; const sd = d.swing.swingDir, hs = d.swing.hingeStart, L = d.swing.leafMm;
      let hx, hy, ox, oy, ax, ay;
      if (d.axis === 'x') { hx = hs ? d.alongStart : d.alongEnd; hy = sd > 0 ? d.wallFaces.y1 : d.wallFaces.y0; ox = hx; oy = hy + sd * L; ax = hx + (hs ? L : -L); ay = hy; }
      else { hy = hs ? d.alongStart : d.alongEnd; hx = sd > 0 ? d.wallFaces.x1 : d.wallFaces.x0; ox = hx + sd * L; oy = hy; ax = hx; ay = hy + (hs ? L : -L); }
      parts.push(`<line x1="${px(hx)}" y1="${py(hy)}" x2="${px(ox)}" y2="${py(oy)}" stroke="#d11" stroke-width="1.2"/>`);
      parts.push(`<path d="M ${px(ox)} ${py(oy)} A ${L / S} ${L / S} 0 0 ${arcSweep(hx, hy, ox, oy, ax, ay)} ${px(ax)} ${py(ay)}" fill="none" stroke="#d11" stroke-width="0.7" stroke-dasharray="3,2"/>`);
      void z;
    }
    const lx = px(d.center[0]), ly = py(d.center[1]);
    parts.push(`<text x="${lx}" y="${ly - 6}" font-size="9" font-weight="bold" fill="#d11" text-anchor="middle"${d.axis === 'y' ? ` transform="rotate(-90 ${lx} ${ly})"` : ''}>${esc(d.id.replace(' (part of O14b)', ''))} ${d.width}</text>`);
  }
  // open passages
  for (const p of FL.openPassages) {
    const l = p.line; const col = p.kind === 'missing_wall' ? '#e07000' : '#d11';
    if (l.x !== undefined) parts.push(`<line x1="${px(l.x)}" y1="${py(l.y0)}" x2="${px(l.x)}" y2="${py(l.y1)}" stroke="${col}" stroke-width="1.5" stroke-dasharray="7,4"/>`);
    else parts.push(`<line x1="${px(l.x0)}" y1="${py(l.y)}" x2="${px(l.x1)}" y2="${py(l.y)}" stroke="${col}" stroke-width="1.5" stroke-dasharray="7,4"/>`);
  }
  // room labels
  for (const r of FL.rooms) {
    const big = r.rects[0]; const cx = px((big.x0 + big.x1) / 2), cy = py((big.y0 + big.y1) / 2);
    const nm = r.name.replace(/\s*\(.*\)$/, '');
    const sub = r.kind === 'void' ? 'VOID (no floor)' : `${r.bbox.w}×${r.bbox.d} · ${r.areaM2} m² · h ${r.clearHeightMin === r.clearHeightMax ? r.clearHeightMin : r.clearHeightMin + '–' + r.clearHeightMax}`;
    const lift = r.id === '0.13' ? -40 : r.id === '0.11' ? 55 : r.id === '1.01' ? -40 : 0;
    const narrow = r.bbox.w < 2700;
    parts.push(`<text x="${cx}" y="${cy - 4 + lift}" font-size="${narrow ? 10 : 12}" font-weight="bold" text-anchor="middle" fill="#7a2e00">${esc(nm)}</text>`);
    if (narrow && r.kind !== 'void') {
      parts.push(`<text x="${cx}" y="${cy + 9 + lift}" font-size="8.5" text-anchor="middle" fill="#7a2e00">${esc(`${r.bbox.w}×${r.bbox.d}`)}</text>`);
      parts.push(`<text x="${cx}" y="${cy + 19 + lift}" font-size="8.5" text-anchor="middle" fill="#7a2e00">${esc(`${r.areaM2} m² · h ${r.clearHeightMin}`)}</text>`);
    } else parts.push(`<text x="${cx}" y="${cy + 10 + lift}" font-size="9.5" text-anchor="middle" fill="#7a2e00">${esc(sub)}</text>`);
  }
  // legend
  const lgx = 80, lgy = H_PX - 46;
  parts.push(`<g font-size="10" fill="#222"><rect x="${lgx}" y="${lgy}" width="14" height="8" fill="#262626"/><text x="${lgx + 18}" y="${lgy + 8}">walls</text>
<rect x="${lgx + 70}" y="${lgy}" width="14" height="8" fill="#cfe3ff" stroke="#1e6fd9"/><text x="${lgx + 88}" y="${lgy + 8}">window (sill/head above finished floor, mm)</text>
<rect x="${lgx + 330}" y="${lgy}" width="14" height="8" fill="#fff" stroke="#d11"/><text x="${lgx + 348}" y="${lgy + 8}">door (id width) + swing</text>
<line x1="${lgx + 500}" y1="${lgy + 4}" x2="${lgx + 520}" y2="${lgy + 4}" stroke="#d11" stroke-dasharray="7,4" stroke-width="1.5"/><text x="${lgx + 524}" y="${lgy + 8}">open passage (no wall)</text>
<line x1="${lgx + 660}" y1="${lgy + 4}" x2="${lgx + 680}" y2="${lgy + 4}" stroke="#e07000" stroke-dasharray="7,4" stroke-width="1.5"/><text x="${lgx + 684}" y="${lgy + 8}">missing wall</text>
<rect x="${lgx + 770}" y="${lgy}" width="14" height="8" fill="#c4c4c4" stroke="#555"/><text x="${lgx + 788}" y="${lgy + 8}">furniture (dashed = wall-hung/worktop)</text>
<rect x="${lgx}" y="${lgy + 16}" width="14" height="8" fill="url(#hatch)" stroke="#c9a227"/><text x="${lgx + 18}" y="${lgy + 24}">void / floor opening (upper)</text>
<rect x="${lgx + 200}" y="${lgy + 16}" width="14" height="8" fill="url(#hatchB)" stroke="#7aa6d6"/><text x="${lgx + 218}" y="${lgy + 24}">double-height zone (ceiling z=6300)</text>
<rect x="${lgx + 450}" y="${lgy + 16}" width="14" height="8" fill="#e9e1d3" stroke="#8a7a5c"/><text x="${lgx + 468}" y="${lgy + 24}">stairs</text></g>`);
  parts.push('</svg>');
  return parts.join('\n');
}
function arcSweep(hx, hy, ox, oy, ax, ay) {
  // SVG coords: x flipped. Compute cross product in screen space to pick sweep flag.
  const v1 = [px(ox) - px(hx), py(oy) - py(hy)], v2 = [px(ax) - px(hx), py(ay) - py(hy)];
  const cross = v1[0] * v2[1] - v1[1] * v2[0];
  return cross > 0 ? 1 : 0;
}
const fileFor = { basement: `plan_basement${PV_SUFFIX}.svg`, ground: `plan_ground${PV_SUFFIX}.svg`, upper: `plan_upper${PV_SUFFIX}.svg` };
for (const fk of Object.keys(FLOORS)) fs.writeFileSync(path.join(OUT_DIR, fileFor[fk]), renderFloor(fk));

// console report
for (const fk of Object.keys(FLOORS)) {
  const FL = out.floors[fk];
  console.log(`\n== ${fk}: ${FL.rooms.length} rooms, ${FL.walls.length} walls, ${FL.doors.length} doors, ${FL.openPassages.length} open passages, ${FL.windows.length} windows, ${FL.furniture.length} furniture`);
  for (const r of FL.rooms) console.log(`  ${r.id.padEnd(10)} ${r.kind.padEnd(8)} x ${r.bbox.x0}..${r.bbox.x1} y ${r.bbox.y0}..${r.bbox.y1} (${r.bbox.w}x${r.bbox.d}) ${r.areaM2}m2 rects=${r.rects.length} h=${r.clearHeightMin}-${r.clearHeightMax}${r.doubleHeight ? ' DOUBLE' : ''}${r.roomDefinitionMatches ? '' : ' [def differs]'}`);
}
console.log('\nWarnings:\n  ' + (warnings.join('\n  ') || 'none'));
console.log('\nWrote', OUT_DIR);
