// Clearance / connectivity / slope / hydraulics check of the upper-floor water and sewage design.
// Usage: node tools/verify/verify_pipes.mjs
import { loadModel } from '../geometry/load_model.mjs';
const { ctx, errors } = loadModel();
if (errors.length) { console.log(errors); process.exit(1); }
const PS = ctx.PipeStore; let fail = 0;
const bad = (m) => { fail++; console.log('FAIL', m); };
const pipes = PS.getAll();
const raw = ctx.DEFAULT_PIPES_DATA || ctx.BUILDING_PIPES_DATA;
const segs = [];
for (const p of pipes) for (const s of p.segments) segs.push({ ...s, pipe: p.id, r: s.diameterMm / 2 + (s.laggingMm || 0) });
const nRaw = raw.defaultPipes.reduce((a, p) => a + p.segments.length, 0);
console.log('pipes', pipes.map(p => p.id).join(', '), '| segments', segs.length, 'of', nRaw, '| valves', pipes.reduce((a, p) => a + (p.fittings || []).length, 0));
// Fixed by the owner: the water riser and both sewage drops. Nothing else may go through the slab.
const FIXED = [['hot_water', 12154, 4283], ['recirculation', 12154, 4373], ['cold_water', 12154, 4463], ['sewage', 12958, 3267], ['sewage', 13996, 4344]];
const through = segs.filter(s => Math.min(s.p1[2], s.p2[2]) < 2960 && Math.max(s.p1[2], s.p2[2]) > 3160);
if (through.length !== FIXED.length) bad(`expected ${FIXED.length} pipes through the slab, found ${through.length}`);
for (const s of through) if (!FIXED.some(([k, x, y]) => k === s.system && [s.p1, s.p2].every(p => p[0] === x && p[1] === y))) bad(`${s.id} is not on a fixed position`);
for (const s of through) if (!segs.some(t => t !== s && t.system === s.system && [t.p1, t.p2].some(p => p.join() === s.p1.join()))) bad(`${s.id} is not connected upstairs`);
if (nRaw !== segs.length) bad('segments lost in normalisation');

// segment-segment distance
function dist(a, b) {
  const sub = (u, v) => u.map((x, i) => x - v[i]), dot = (u, v) => u.reduce((t, x, i) => t + x * v[i], 0);
  const d1 = sub(a.p2, a.p1), d2 = sub(b.p2, b.p1), r = sub(a.p1, b.p1);
  const A = dot(d1, d1), E = dot(d2, d2), F = dot(d2, r), C = dot(d1, r), B = dot(d1, d2), den = A * E - B * B;
  const cl = (x) => Math.max(0, Math.min(1, x));
  let s = den > 1e-6 ? cl((B * F - C * E) / den) : 0, t = (B * s + F) / E;
  if (t < 0) { t = 0; s = cl(-C / A); } else if (t > 1) { t = 1; s = cl((B - C) / A); }
  const c1 = a.p1.map((x, i) => x + d1[i] * s), c2 = b.p1.map((x, i) => x + d2[i] * t);
  return [Math.hypot(...sub(c1, c2)), c1.map(Math.round)];
}
// Drawn pieces: straight pipes, or the lifted centre line where a pipe passes over another one.
const drawn = [];
let cross = 0, highest = 0;
for (const p of pipes) for (const s of PS.compilePipe3D(p, pipes).segments) {
  const base = segs.find(g => g.pipe === p.id && g.id === s.id), line = s.crossoverCount ? s.centerline3D : [base.p1, base.p2];
  cross += s.crossoverCount || 0;
  if (Math.min(base.p1[2], base.p2[2]) < 3330 && Math.hypot(base.p1[0] - base.p2[0], base.p1[1] - base.p2[1]) > 1 && s.system !== 'sewage') highest = Math.max(highest, ...line.map(q => q[2] + base.r));
  for (let k = 0; k + 1 < line.length; k++) drawn.push({ ...base, p1: line[k], p2: line[k + 1] });
}
console.log('water crossings:', cross, '| highest water pipe in the floor (top of lagging):', highest.toFixed(1));
if (highest > 3240.6) bad(`a floor pipe rises above the insulation (${highest})`);
const tight = new Map(), clash = new Set();
for (let i = 0; i < drawn.length; i++) for (let j = i + 1; j < drawn.length; j++) {
  const a = drawn[i], b = drawn[j]; if (a.id === b.id || a.system === b.system) continue; const [d, at] = dist(a, b);
  if (a.system === b.system && d < 1) continue;            // joined
  const hc = new Set([a.system, b.system]);
  if (d < 1 && hc.has('hot_water') && hc.has('recirculation')) continue; // circulation tee
  const gap = d - a.r - b.r;
  const key = `${a.id} × ${b.id}`;
  if (gap < 1) { if (!clash.has(key)) { clash.add(key); bad(`clash ${key} gap ${gap.toFixed(1)} at ${at}`); } }
  else if (gap < 12) tight.set(key, Math.min(gap, tight.get(key) ?? 99));
}
console.log('tightest gaps between different pipes (mm):', [...tight].map(([k, g]) => `${k} ${g.toFixed(0)}`).join('; ') || 'none < 12');

// connectivity per net
const onSeg = (pt, s) => dist({ p1: pt, p2: [pt[0], pt[1], pt[2] + 0.001] }, s)[0] < 1;
function reach(sys, startId) {
  const pool = segs.filter(s => sys.includes(s.system)); const seen = new Set([pool.find(s => s.id === startId)]); const q = [...seen];
  while (q.length) { const c = q.pop(); for (const s of pool) if (!seen.has(s) && ([s.p1, s.p2].some(p => onSeg(p, c)) || [c.p1, c.p2].some(p => onSeg(p, s)))) { seen.add(s); q.push(s); } }
  return pool.filter(s => !seen.has(s));
}
for (const [sys, st] of [[['cold_water'], 'W_RISER_COLD'], [['hot_water'], 'W_RISER_HOT'], [['recirculation'], 'W_RISER_CIRC'], [['hot_water', 'recirculation'], 'W_RISER_HOT']]) {
  const u = reach(sys, st); if (u.length) bad(`${sys} not connected: ${u.map(s => s.id)}`); else console.log('connected net:', sys.join('+'));
}
// water in the floor stays inside the insulation 3160..3240
const isFlat = (s) => Math.hypot(s.p1[0] - s.p2[0], s.p1[1] - s.p2[1]) > 1;
for (const s of segs) if (s.system !== 'sewage' && isFlat(s) && Math.min(s.p1[2], s.p2[2]) < 3330) {
  const lo = Math.min(s.p1[2], s.p2[2]) - s.r, hi = Math.max(s.p1[2], s.p2[2]) + s.r;
  if (lo < 3159 || hi > 3240) bad(`floor pipe ${s.id} outside insulation ${lo}..${hi}`);
}
// sewage: every outlet reaches a drop, always falling 2 % (heights are stored in whole millimetres), WC in Ø110, never above the screed (3310)
const stack = segs.filter(s => s.pipe === 'PIPE_SEWAGE_STACK_B');
const dropB = segs.find(s => s.id === 'S_DROP_B');
if (stack.length !== 2 || stack.some(s => s.diameterMm !== 110 || [s.p1, s.p2].some(p => p[0] !== dropB.p2[0] || p[1] !== dropB.p2[1])) ||
  stack[0].p1[2] !== dropB.p2[2] || stack[1].p1[2] !== stack[0].p2[2] || stack[1].p2[2] > -420) bad('stack B is not a straight Ø110 pipe from drop B through the ground-floor slab');
else console.log(`stack B: straight Ø110 from ${stack[0].p1[2]} to ${stack[1].p2[2]}`);
const sew = segs.filter(s => s.system === 'sewage' && !stack.includes(s)), OUTLETS = { '1.02 WC': ['SA_WC', 110], '1.02 shower': ['SA_SH', 50], '1.02 basin': ['SA_BASIN', 50], '1.02 bath': ['SA_BATH', 50],
  '1.03 bath': ['SA_BATH103', 50], '1.03 WC': ['SB_WC', 110], '1.03 shower': ['SB_SH', 50], '1.03 basin': ['SB_BASIN', 50] };
for (const s of sew) {
  if (isFlat(s)) {
    const fall = s.p1[2] - s.p2[2], need = 0.02 * Math.hypot(s.p1[0] - s.p2[0], s.p1[1] - s.p2[1]);
    if (fall <= 0 || Math.abs(fall - need) > 1.05) bad(`${s.id} falls ${fall} mm, expected ${need.toFixed(1)}`);
    if (s.p2[2] - s.r < 3159) bad(`${s.id} cuts into the concrete`);
  }
  const top = Math.max(s.p1[2], s.p2[2]) + (isFlat(s) ? s.r : 0);
  if (top > 3310.05) bad(`${s.id} above the screed top: ${top}`);
}
for (const [name, [id, dn]] of Object.entries(OUTLETS)) {
  let cur = sew.find(s => s.id === `${id}_UP`), n = 0, L = 0; const z0 = sew.find(s => s.id === `${id}_1`).p1[2];
  if (cur.diameterMm !== dn) bad(`${name} is Ø${cur.diameterMm}`);
  while (cur && !/^S_DROP/.test(cur.id) && n++ < 20) {
    const end = cur.p2, dnIn = cur.diameterMm; if (isFlat(cur)) L += Math.hypot(cur.p1[0] - end[0], cur.p1[1] - end[1]);
    cur = sew.find(s => s !== cur && Math.hypot(s.p1[0] - end[0], s.p1[1] - end[1]) < 1 && Math.abs(s.p1[2] - end[2]) < 0.6 && (s.id.split('_').slice(0, 2).join() === cur.id.split('_').slice(0, 2).join() || s.diameterMm === 110));
    if (cur && cur.diameterMm < dnIn) bad(`${name}: pipe gets narrower downstream`);
  }
  if (!cur) bad(`${name} does not reach a drop`); else console.log(`drain ${name}: Ø${dn}, ${(L / 1000).toFixed(1)} m to ${cur.id.slice(-1)}, centre at outlet ${z0}, top of pipe ${(z0 + dn / 2 - 3310).toFixed(0)} mm vs screed top`);
}
// each water system passes the wall between the bathrooms (FW_3) exactly once
for (const k of ['hot_water', 'cold_water', 'recirculation']) {
  const n = segs.filter(s => s.system === k && Math.min(s.p1[0], s.p2[0]) < 13115 && Math.max(s.p1[0], s.p2[0]) > 13115).length;
  if (n !== 1) bad(`${k} passes the wall between the bathrooms ${n} times`);
}
// different drains must not touch except where they join
for (let i = 0; i < sew.length; i++) for (let k = i + 1; k < sew.length; k++) {
  const [a, b] = [sew[i], sew[k]], fam = (s) => s.id.split('_').slice(0, 2).join('_'); if (fam(a) === fam(b)) continue;
  const [d] = dist(a, b); if (d > 1 && d - a.r - b.r < 5 && ![a.p1, a.p2].some(p => [b.p1, b.p2].some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1))) bad(`drains ${a.id} × ${b.id} too close`);
}
// water must stay out of the shower trays
const keep = { 'shower 1.02': [12225, 13025, 5515, 6915], 'shower 1.03': [14605, 15405, 5735, 6935] };
for (const s of segs) if (s.system !== 'sewage' && Math.min(s.p1[2], s.p2[2]) < 3330 && Math.max(s.p1[2], s.p2[2]) > 3165) for (const [k, [x0, x1, y0, y1]] of Object.entries(keep))
  for (let t = 0; t <= 1; t += 0.01) { const x = s.p1[0] + (s.p2[0] - s.p1[0]) * t, y = s.p1[1] + (s.p2[1] - s.p1[1]) * t, z = s.p1[2] + (s.p2[2] - s.p1[2]) * t; if (z < 3330 && x > x0 - s.r && x < x1 + s.r && y > y0 - s.r && y < y1 + s.r) { bad(`${s.id} enters ${k}`); break; } }
// above-floor pipes must be hidden: pre-walls, wall build-ups (±10 mm plaster), FW_3 crossing, under vanities
const hide = [['pre-wall 1.02', 12875, 13057, 3170, 5434], ['shower panel 1.02', 13012, 13057, 5434, 6940], ['FW_5 build-up', 10685, 10762, 3190, 5890], ['1.03 bath wall', 13160, 13202, 3900, 4180],
  ['1.03 west build-up', 15373, 15437, 3170, 6940], ['1.03 WC pre-wall', 15275, 15437, 4842, 5682], ['bath mixer box', 10752, 10892, 3650, 3790]];
for (const s of segs.filter(s => s.system !== 'sewage')) for (let t = 0, rx = Math.abs(s.p1[0] - s.p2[0]) > 1 && s.p1[1] === s.p2[1] ? 0 : s.r; t <= 1.0001; t += 0.05) {
  const [x, y, z] = s.p1.map((v, i) => v + (s.p2[i] - v) * t); if (z < 3330.5) continue;
  if (!hide.some(([, x0, x1, y0, y1]) => x - rx >= x0 - 3 && x + rx <= x1 + 3 && y >= y0 && y <= y1 + 1)) {
    if (!hide.some(([, x0, x1, y0, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1 + 1) ) bad(`${s.id} exposed at ${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
    else bad(`${s.id} sticks out at ${Math.round(x)},${Math.round(y)},${Math.round(z)} r=${s.r}`); break; }
}
// niche recess 1.02: h 1100..1400
for (const s of segs) if (s.p1[0] > 12850 && s.p1[0] < 13056 && s.p1[1] < 5434 && Math.max(s.p1[2], s.p2[2]) + s.r > 3330 + 1080 - 3) bad(`${s.id} reaches niche`);
// quantities, dead legs
const L = (id) => segs.filter(s => s.id.replace(/_\d+$/, '') === id).reduce((a, s) => a + Math.hypot(...s.p1.map((v, i) => v - s.p2[i])), 0) / 1000;
const V = { 16: 0.113, 20: 0.201, 25: 0.296 }; // l/m, wall per catalog: 16x2, ~20x2, 25x2.8
const tot = {}; for (const s of segs) { const k = `${s.system} Ø${s.diameterMm} lag${s.laggingMm || 0}`; tot[k] = (tot[k] || 0) + Math.hypot(...s.p1.map((v, i) => v - s.p2[i])) / 1000; }
console.log(Object.fromEntries(Object.entries(tot).map(([k, v]) => [k, +v.toFixed(1)])));
// share of pipe length in the floor
const len = (s) => Math.hypot(...s.p1.map((v, i) => v - s.p2[i])) / 1000, flat = (s) => Math.hypot(s.p1[0] - s.p2[0], s.p1[1] - s.p2[1]) > 1;
for (const [name, list] of [['water', segs.filter(s => s.system !== 'sewage' && !/^W_RISER/.test(s.id))], ['sewage', sew.filter(s => !/^S_DROP/.test(s.id))]]) {
  const sum = (f) => list.filter(f).reduce((a, s) => a + len(s), 0).toFixed(1), low = (s) => Math.min(s.p1[2], s.p2[2]) < 3330;
  console.log(`${name}: floor ${sum(s => flat(s) && low(s))} m, up walls ${sum(s => !flat(s))} m, along walls ${sum(s => flat(s) && !low(s))} m |`, [16, 20, 25, 50, 110].map(d => [d, sum(s => s.diameterMm === d)]).filter(([, v]) => v > 0).map(([d, v]) => `Ø${d} ${v} m`).join(', '));
}
// hot pipe not kept warm (all Ø16) back to the riser or a circulating pipe
for (const [k, [m, q]] of Object.entries({ '1.02 bath': [L('ME_H') + L('A_H_BATH') + L('A_H_TUB'), .15], '1.02 basin': [L('ME_H') + L('A_H_B'), .07], '1.02 shower': [L('A_H_SH'), .15], '1.03 bath': [L('B_H_TUB'), .15], '1.03 basin': [.165, .07], '1.03 shower': [L('MS_H3') + L('B_H_SH'), .15] }))
  console.log(`dead leg ${k}: ${m.toFixed(1)} m, ${(m * V[16]).toFixed(2)} l, ${(m * V[16] / q).toFixed(1)} s`);
console.log('circulation loop m:', (L('MS_H') + L('MS_H2') + L('B_H_N') + .77 + L('B_R_VAN') + L('B_R_N') + L('MS_R')).toFixed(1));
const q = (sum) => 0.682 * sum ** 0.45 - 0.14, id = { 16: 12, 20: 16, 25: 19.4 };
for (const [k, sum, dn] of [['cold riser if Ø25', 1.0, 25], ['cold riser if Ø20', 1.0, 20], ['hot riser if Ø25', .74, 25], ['hot riser if Ø20', .74, 20], ['hot south', .52, 25], ['hot to 1.03', .37, 20], ['hot 1.03 shower', .15, 16], ['cold south', .78, 25], ['cold 1.03 S', .28, 20], ['cold east', .22, 20], ['hot east', .22, 16], ['hot 1.03 N', .22, 16]]) { const Q = Math.max(q(sum), 0.15); console.log(k, 'Σ', sum, 'peak l/s', Q.toFixed(2), 'v m/s', (Q / 1000 / (Math.PI * (id[dn] / 2000) ** 2)).toFixed(2)); }
console.log(fail ? `\n${fail} FAILURES` : '\nALL OK'); process.exit(fail ? 1 : 0);
