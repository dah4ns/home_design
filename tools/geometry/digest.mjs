#!/usr/bin/env node
// digest.mjs — prints a compact per-room digest from grzybowa/scratch/geometry_summary.json
// (used to author geometry_notes.md). Usage: node tools/geometry/digest.mjs [floorKey]
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './load_model.mjs';

const J = JSON.parse(fs.readFileSync(path.join(REPO, 'grzybowa', 'scratch', 'geometry_summary.json'), 'utf8'));
const only = process.argv[2];
const sideName = { N: 'N', S: 'S', E: 'E', W: 'W' };
for (const [fk, FL] of Object.entries(J.floors)) {
  if (only && only !== fk) continue;
  console.log(`\n######## ${fk} (floor z=${FL.floorZ})`);
  for (const r of FL.rooms) {
    console.log(`\n## ${r.id} ${r.name} [${r.kind}] bbox x ${r.bbox.x0}..${r.bbox.x1} y ${r.bbox.y0}..${r.bbox.y1} = ${r.bbox.w}x${r.bbox.d}, ${r.areaM2} m2`);
    if (r.rects.length > 1) console.log('   rects: ' + r.rects.map((q) => `x${q.x0}..${q.x1}/y${q.y0}..${q.y1}`).join(' + '));
    console.log('   ceiling: ' + r.ceilingZones.map((z) => `${z.clearHeight}(${z.slab}${z.note ? ',' + z.note : ''}) ${z.areaM2}m2 [${z.rects.map((q) => `x${q.x0}..${q.x1}/y${q.y0}..${q.y1}`).join(' ')}]`).join(' | '));
    if (r.voidZones && r.voidZones.length) console.log('   void (no floor): ' + r.voidZones.map((q) => `x${q.x0}..${q.x1}/y${q.y0}..${q.y1}`).join(' '));
    if (r.floorOpeningZones && r.floorOpeningZones.length) console.log('   floor opening: ' + r.floorOpeningZones.map((q) => `x${q.x0}..${q.x1}/y${q.y0}..${q.y1}`).join(' '));
    console.log(`   doors: ${(r.doors || []).join(', ')} | open: ${(r.openPassages || []).join(', ')} | windows: ${(r.windows || []).join(', ')} | furn: ${(r.furniture || []).length} | stairs: ${(r.stairs || []).join(',')}${r.windowsAboveFromUpperLevel ? ' | upper-level windows in void: ' + r.windowsAboveFromUpperLevel.join(',') : ''}`);
    if (r.roomDefinitionNote) console.log('   def: ' + r.roomDefinitionNote);
    for (const b of r.boundary || []) {
      const ax = b.axis === 'x' ? 'x' : 'y';
      let line = `   ${sideName[b.side]} @${b.axis === 'x' ? 'y' : 'x'}=${b.coord} ${ax} ${b.from}..${b.to} (${b.length}) ${b.type}:${b.target}`;
      if (b.items && b.items.length) line += ' | ' + b.items.map((it) => `${it.type}:${it.id}[${it.from}..${it.to}${it.sillAFF !== undefined ? ' sill' + it.sillAFF : ''}${it.zAFF ? ' z' + it.zAFF.join('-') : ''}]`).join(' ');
      if (b.freeFullHeight) line += ' || FREE: ' + (b.freeFullHeight.map((f) => `${f.from}..${f.to}(${f.length})`).join(' ') || '-');
      if (b.freeBelowWindowSill && b.freeBelowWindowSill.length) line += ' || below-sill: ' + b.freeBelowWindowSill.map((f) => `${f.from}..${f.to}(${f.length},<${f.maxHeightAFF})`).join(' ');
      console.log(line);
    }
  }
  console.log('\n-- doors');
  for (const d of FL.doors) console.log(`   ${d.id} ${d.kind} wall ${d.wallId} c(${d.center}) ${d.axis === 'x' ? 'x' : 'y'} ${d.alongStart}..${d.alongEnd} w${d.width} h${d.height} connects ${d.connects.join(' <-> ')} ${d.swing ? 'swing:' + JSON.stringify({ into: d.swing.opensInto, hinge: d.swing.hingeAt, zone: d.swing.clearZone }) : ''}`);
  console.log('-- open passages');
  for (const p of FL.openPassages) console.log(`   ${p.id} ${p.kind} ${JSON.stringify(p.line)} w${p.width} ${p.connects.join(' <-> ')} — ${p.note}`);
  console.log('-- windows');
  for (const w of FL.windows) console.log(`   ${w.id}${w.active ? '' : ' (INACTIVE)'} ${w.facade} ${w.extentText} sill ${w.sillAFF} head ${w.headAFF} AFF; rooms ${w.rooms.map((x) => `${x.room}[${x.from}..${x.to}]${x.alsoLightsGroundRoom ? '->GF ' + x.alsoLightsGroundRoom : ''}`).join(' ')} (data label: ${w.roomDataLabel})`);
  console.log('-- furniture');
  for (const f of FL.furniture) console.log(`   ${f.id} [${f.room}] x${f.bbox.x0}..${f.bbox.x1} y${f.bbox.y0}..${f.bbox.y1} z${f.zBottomAFF}..${f.zTopAFF} ${f.mount} ${f.movable ? 'MOVABLE' : ''} — ${f.name}`);
}
console.log('\nwarnings:', J.warnings);
