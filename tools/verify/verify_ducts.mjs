// verify_ducts.mjs: checks the ventilation duct builder (js/duct-builder.js) on a Komfovent R900V in 0.03 Kotłownia.
// Runs in memory only. Usage: node tools/verify/verify_ducts.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadModel, REPO } from '../geometry/load_model.mjs';

const { ctx } = loadModel();
['duct-builder.js', 'flex-ducts.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(REPO, 'js', f), 'utf8'), ctx, { filename: f }));
const PS = ctx.PipeStore, DB = ctx.DuctBuilder;
const house = JSON.parse(JSON.stringify(PS.getAll())); // water and sewage of the default setup

let failed = 0, passed = 0;
const check = (name, ok, extra = '') => {
    if (ok) passed++; else { failed++; console.log(`FAIL ${name} ${extra}`); }
};
const D = DB.DIRECTIONS;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const near = (a, b, t = 0.01) => Math.abs(a - b) <= t;

const el = () => ({
    style: {}, classList: { add() {}, toggle() {} }, children: [], appendChild(c) { return c; }, replaceChildren() {},
    setAttribute() {}, addEventListener() {}
});
const toasts = [];
let uid = 0, walls = [];

/** Fresh store with one recuperator, and a builder panel working on it. */
function setup(yawDeg = 0) {
    PS.saveAll([]);
    PS.clearHistory();
    const model = PS.getRecuperatorModel('komfovent_domekt_r900v');
    const added = PS.addFitting(null, {
        id: 'HRV', type: 'recup_unit', system: 'recup_supply', deviceModelId: model.id, unitWidthMm: model.widthMm, unitDepthMm: model.depthMm,
        unitHeightMm: model.heightMm, unitPortLayout: model.unitPortLayout, diameterMm: model.primarySpigotDn, pos: [13700, 3700, 1400], yawDeg
    }, { roomId: 'gf_0.03', roomName: '0.03', floor: 'ground' });
    const state = { activeTrade: 'recuperation', activeSystem: 'recup_supply', ductEnd: null, activeInsulated: false };
    const nop = () => {};
    const b = DB.createPanel({
        state, createEl: el, showToast: t => toasts.push(t), nextUid: p => `${p}_${++uid}`, selectFitting: nop, selectSegment: nop,
        setActiveSystem: s => { state.activeSystem = s; }, setToolMode: nop, getWallsForZ: () => walls, render2DPlan: nop, render3D: nop
    });
    return { b, state, pipeId: added.pipeId };
}

/** Every pair of touching ends must face each other, match in size and carry the same air stream. */
function joints(label) {
    const ends = DB.allEnds(PS.getAll());
    let n = 0;
    ends.forEach((a, i) => ends.slice(i + 1).forEach(c => {
        if (a.ownerId === c.ownerId || dist(a.pt, c.pt) > 6) return;
        n++;
        check(`${label}: joint faces`, dot(a.dir, c.dir) < -0.999, `${a.label} / ${c.label} ${dot(a.dir, c.dir)}`);
        const size = (e) => (e.profile === 'round' ? `Ø${e.dn}` : `${e.profile} ${e.widthMm}×${e.heightMm}${Math.abs(e.dir[2]) > 0.9 ? ` turned ${Math.round(e.widthDeg) % 180}°` : ''}`);
        check(`${label}: joint size`, size(a) === size(c), `${a.label} ${size(a)} / ${c.label} ${size(c)}`);
        check(`${label}: joint stream`, a.system === c.system, `${a.system} / ${c.system}`);
    }));
    return n;
}
const partCount = () => PS.getAll().reduce((n, p) => n + p.segments.length + (p.fittings || []).length, 0);

// 1. Every stub is an open end
{
    const { b, pipeId } = setup();
    const ends = DB.openEnds(PS.getAll());
    check('five stubs', ends.length === 5, String(ends.length));
    check('stubs point up', ends.every(e => e.dir[2] > 0.99));
    ends.forEach(e => check(`stub ${e.portId} can be picked`, !!b.endAt(pipeId, 'HRV', e.portId)));
}

// 2. Every part mounts on every stub, both ways up and sideways
const PORTS = Array.from(DB.openEnds((setup(), PS.getAll()))).map(e => e.portId);
const PARTS = [
    ['recup_silencer_v', { silencerLengthMm: 600 }], ['recup_silencer_v', { silencerLengthMm: 900 }], ['recup_damper', {}], ['tee_90', {}],
    ['recup_wye_y', {}], ['recup_manifold', { branchCount: 8, branchDn: 75 }], ['reducer', { secondaryDiameterMm: 160 }]
];
[0, 90, 215].forEach(yaw => PORTS.forEach(port => {
    PARTS.forEach(([type, opts]) => {
        const { b, state, pipeId } = setup(yaw);
        b.setEnd(b.endAt(pipeId, 'HRV', port));
        const name = `${type} on ${port} at ${yaw}°`;
        check(`${name} mounts`, b.addPart(type, opts, type) === true, toasts.at(-1));
        check(`${name} one joint`, joints(name) === 1);
        check(`${name} leaves an end`, !!state.ductEnd);
        if (type === 'reducer') check(`${name} changes size`, state.ductEnd.dn === 160, String(state.ductEnd && state.ductEnd.dn));
        const upright = PS.getAll().flatMap(p => p.fittings).find(f => f.type === type);
        if (DB.TURNABLE.has(type)) check(`${name} is stored upright`, /^(up|down)$/.test(upright.mountAxis || ''));
    });
    ['north', 'south', 'west', 'east'].forEach(way => {
        const { b, state, pipeId } = setup(yaw);
        b.setEnd(b.endAt(pipeId, 'HRV', port));
        b.addStraight(300);
        const name = `bend ${way} on ${port} at ${yaw}°`;
        check(`${name} mounts`, b.addBend(D[way], 90, way) === true);
        check(`${name} direction`, dot(state.ductEnd.dir, D[way]) > 0.999);
        // Level parts, then up and down again
        ['recup_silencer_h', 'recup_damper', 'tee_90', 'recup_wye_y'].forEach(t => {
            const before = state.ductEnd;
            check(`${name} + ${t}`, b.addPart(t, { silencerLengthMm: 600 }, t) === true, toasts.at(-1));
            if (t !== 'recup_wye_y') check(`${name} + ${t} runs straight on`, dot(state.ductEnd.dir, before.dir) > 0.999);
        });
        check(`${name} joints`, joints(name) === 6, String(joints(name)));
    });
}));

// 3. A down-pointing end takes the same parts
PARTS.forEach(([type, opts]) => {
    const { b, state, pipeId } = setup();
    b.setEnd(b.endAt(pipeId, 'HRV', 'ETA'));
    b.addStraight(400);
    b.addBend(D.east, 90, 'east');
    b.addStraight(600);
    check('bend down', b.addBend(D.down, 90, 'down') === true && state.ductEnd.dir[2] < -0.99);
    check(`${type} on a down end`, b.addPart(type, opts, type) === true, toasts.at(-1));
    joints(`${type} down`);
});

// 4. A complete supply run to diffusers, 45° bends, outside grille
{
    walls = [{ x1: 10000, y1: 2700, x2: 15000, y2: 3100 }, { x1: 10000, y1: 2500, x2: 15000, y2: 2700 }];
    const { b, state, pipeId } = setup();
    b.setEnd(b.endAt(pipeId, 'HRV', 'SUP'));
    check('silencer', b.addPart('recup_silencer_v', { silencerLengthMm: 600 }, 'silencer'));
    check('bend', b.addBend(D.east, 90, 'east'));
    check('straight', b.addStraight(700));
    check('45°', b.addBend(DB.turned(state.ductEnd, 45), 45, '45'));
    check('45° back', b.addBend(DB.turned(state.ductEnd, -45), 45, '-45'));
    check('back on course', dot(state.ductEnd.dir, D.east) > 0.999);
    check('manifold', b.addPart('recup_manifold', { branchCount: 8, branchDn: 75 }, 'manifold'));
    check('manifold outlet Ø75', state.ductEnd.dn === 75);
    b.addStraight(1500);
    check('diffuser', b.addPart('recup_anemostat_1', {}, 'diffuser'), toasts.at(-1));
    check('run joints', joints('supply run') === 8, String(joints('supply run')));

    b.setEnd(b.endAt(pipeId, 'HRV', 'EHA'));
    check('exhaust is insulated', state.activeInsulated === true);
    b.addStraight(200);
    b.addBend(D.north, 90, 'north');
    const y0 = state.ductEnd.pt[1];
    check('grille', b.addGrille());
    const g = PS.getAll().flatMap(p => p.fittings).find(f => f.type === 'recup_wall_grille');
    check('grille sits on the outside face', g && near(g.pos[1], 2500, 3), g && `${y0} → ${g.pos[1]}`);
    joints('exhaust run');
    walls = [];

    // Saving and loading keeps upright parts upright
    const again = JSON.parse(JSON.stringify(PS.getAll()));
    PS.saveAll(again);
    joints('after reload');
}

// 5. Remove last and undo step back one part at a time
{
    const { b, state, pipeId } = setup();
    const stub = b.endAt(pipeId, 'HRV', 'ODA');
    b.setEnd(stub);
    b.addPart('recup_silencer_v', { silencerLengthMm: 900 }, 'silencer');
    const second = state.ductEnd.key;
    b.addStraight(400);
    b.removeLast();
    check('remove last returns to the previous end', state.ductEnd && state.ductEnd.key === second);
    check('remove last removes one part', partCount() === 2, String(partCount()));
    b.addStraight(400);
    check('undo works', PS.undo() === true && partCount() === 2);
    b.refresh();
    check('undo returns to the previous end', state.ductEnd && state.ductEnd.key === second);
    PS.undo(); // the second removal of history is the "remove last" step itself
    b.refresh();
}

// 6. Silencer inserted into an existing duct keeps both ends where they were
[['up', D.up], ['east', D.east], ['north', D.north]].forEach(([name, dir]) => {
    ['damper', 'silencer', 'tee'].forEach(what => {
        const { b, pipeId } = setup();
        const p1 = [12000, 5000, 800], p2 = [0, 1, 2].map(k => p1[k] + dir[k] * 1800);
        const seg = PS.addSegment(pipeId, { id: 'S', system: 'recup_supply', p1, p2, diameterMm: 200, kind: 'branch' });
        const type = { damper: 'recup_damper', silencer: name === 'up' ? 'recup_silencer_v' : 'recup_silencer_h', tee: 'tee_90' }[what];
        check(`insert ${what} ${name}`, b.insertIntoDuct(pipeId, seg.id, type, { silencerLengthMm: 600 }, what) === true, toasts.at(-1));
        const segs = PS.getAll().flatMap(p => p.segments);
        check(`insert ${what} ${name} splits the duct`, segs.length === 2);
        check(`insert ${what} ${name} keeps ends`, segs.some(s => dist(s.p1, p1) < 1) && segs.some(s => dist(s.p2, p2) < 1));
        check(`insert ${what} ${name} joints`, joints(`insert ${what} ${name}`) === 2);
        check('insert into a short duct is refused', b.insertIntoDuct(pipeId, segs[0].id, type.replace(/recup_damper|tee_90/, 'recup_silencer_h'), { silencerLengthMm: 900 }, 'x') === false);
    });
});

// 7. Moving and turning the device keeps every joint
{
    const { b, pipeId } = setup();
    const other = PS.addSegment(pipeId, { id: 'LOOSE', system: 'recup_extract', p1: [9000, 9000, 2500], p2: [9000, 9900, 2500], diameterMm: 125, kind: 'branch' });
    ['SUP', 'ETA'].forEach(port => {
        b.setEnd(b.endAt(pipeId, 'HRV', port));
        b.addPart('recup_silencer_v', { silencerLengthMm: 600 }, 's');
        b.addBend(D.east, 90, 'east');
        b.addStraight(1000);
    });
    const before = joints('before move');
    let pipes = DB.moveWithDucts(PS.getAll(), pipeId, 'HRV', { dx: 137, dy: -61, dz: 40 });
    PS.saveAll(pipes);
    check('move keeps joints', joints('moved') === before && before === 6, `${before}`);
    for (let i = 0; i < 8; i++) PS.saveAll(DB.moveWithDucts(PS.getAll(), pipeId, 'HRV', { dyaw: 45 }));
    check('turning 8 × 45° keeps joints', joints('turned') === before);
    PS.saveAll(DB.moveWithDucts(PS.getAll(), pipeId, 'HRV', { dyaw: 15 }));
    check('turning 15° keeps joints', joints('turned 15') === before);
    const loose = PS.getAll().flatMap(p => p.segments).find(s => s.id === other.id);
    check('unconnected ducts stay', dist(loose.p1, [9000, 9000, 2500]) < 1);
}

// 8. Overlaps are reported, clear parts are not
{
    const { b, state, pipeId } = setup();
    const ends = DB.openEnds(PS.getAll()).filter(e => e.dn === 250);
    let pair = null;
    ends.forEach((a, i) => ends.slice(i + 1).forEach(c => { if (!pair || dist(a.pt, c.pt) < dist(pair[0].pt, pair[1].pt)) pair = [a, c]; }));
    b.setEnd(b.endAt(pipeId, 'HRV', pair[0].portId));
    b.addPart('recup_silencer_v', { silencerLengthMm: 600 }, 'silencer');
    check('a single silencer is clear', state.ductWarning === '', state.ductWarning);
    b.setEnd(b.endAt(pipeId, 'HRV', pair[1].portId));
    b.addPart('recup_silencer_v', { silencerLengthMm: 600 }, 'silencer');
    console.log(`closest Ø250 stubs ${pair[0].portId}–${pair[1].portId}: ${Math.round(dist(pair[0].pt, pair[1].pt))} mm; two silencers: ${state.ductWarning || 'no overlap'}`);
    check('two neighbouring silencers overlap', /overlaps/.test(state.ductWarning));
    // Short parts stacked on one stub are neighbours, not overlaps; a duct crossing another one is
    const s = setup();
    s.b.setEnd(s.b.endAt(s.pipeId, 'HRV', 'SUP'));
    ['recup_damper', 'recup_damper', 'tee_90'].forEach(t => {
        s.b.addPart(t, {}, t);
        check(`stacked ${t} is clear`, s.state.ductWarning === '', s.state.ductWarning);
    });
    const t = DB.openEnds(PS.getAll()).find(e => e.portId === 'ETA').pt;
    PS.addSegment(s.pipeId, { id: 'X', system: 'recup_extract', p1: [t[0] - 900, t[1], t[2] + 300], p2: [t[0] + 900, t[1], t[2] + 300], diameterMm: 200, kind: 'branch' });
    s.b.setEnd(s.b.endAt(s.pipeId, 'HRV', 'ETA'));
    s.b.addStraight(600);
    check('a crossing duct is reported', /overlaps/.test(s.state.ductWarning), s.state.ductWarning);
}

// 9. Route tool: sideways off an upright stub gives a real bend
{
    const { b, state, pipeId } = setup();
    const stub = b.endAt(pipeId, 'HRV', 'ETA');
    b.setEnd(stub);
    const end = b.routeFromUprightEnd({ pipeId, pt: stub.pt }, stub.pt[0] - 1500, stub.pt[1]);
    check('route gives bend and duct', !!end && joints('route') === 2);
    check('route ends at the click', end && near(end.pt[0], stub.pt[0] - 1500, 1.5) && near(end.pt[1], stub.pt[1], 1.5));
    check('chain cleared by the builder', state.activeChain === null);
}

// 10. Straight + 90° split
{
    const split = () => PS.getAll().flatMap(p => p.fittings).find(f => f.type === 'recup_split_90');
    // Riser off the device: one duct on to the upper floor, one under the ground-floor ceiling
    PORTS.filter(p => p !== 'ETB').forEach(port => ['north', 'south', 'west', 'east'].forEach(way => [250, 160].forEach(dn => {
        [false, true].forEach(insulated => {
            const { b, state, pipeId } = setup();
            b.setEnd(b.endAt(pipeId, 'HRV', port));
            state.activeInsulated = insulated;
            const name = `split ${port} ${way} Ø${dn}${insulated ? ' insulated' : ''}`;
            check(`${name} mounts`, b.addSplit(D[way], way, dn, true) === true, toasts.at(-1));
            check(`${name} goes on straight up`, state.ductEnd.dir[2] > 0.99 && state.ductEnd.dn === 250);
            const branch = b.endAt(pipeId, split().id, 'branch');
            check(`${name} branch`, branch && dot(branch.dir, D[way]) > 0.999 && branch.dn === dn);
            check(`${name} hangs 40 mm under the ceiling`, near(branch.pt[2] + dn / 2 + (insulated ? 22 : 0), 2920, 1), String(branch.pt[2]));
            check(`${name} does not stick into the slab`, state.ductEnd.pt[2] <= 2960, String(state.ductEnd.pt[2]));
            check(`${name} riser to the upper floor`, b.addStraight(3160 - state.ductEnd.pt[2]) && near(state.ductEnd.pt[2], 3160));
            b.setEnd(b.endAt(pipeId, split().id, 'branch'));
            check(`${name} branch goes on`, b.addStraight(800) && near(state.ductEnd.pt[2], branch.pt[2]));
            check(`${name} joints`, joints(name) === 4, String(joints(name)));
            const pens = PS.getAllCompiled3D().flatMap(p => p.penetrations || []);
            check(`${name} one slab opening`, pens.length === 1, String(pens.length));
            PS.saveAll(JSON.parse(JSON.stringify(PS.getAll())));
            check(`${name} joints after reload`, joints(name) === 4);
        });
    })));
    // Level duct: branch to both sides, up and down; kept after saving
    [D.north, D.south, D.up, D.down].forEach(t => {
        const { b, state, pipeId } = setup();
        b.setEnd(b.endAt(pipeId, 'HRV', 'ETA'));
        b.addStraight(300);
        b.addBend(D.east, 90, 'east');
        const way = DB.directionName(t);
        check(`level split ${way}`, b.addSplit(t, way, 125, false) === true, toasts.at(-1));
        check(`level split ${way} runs on`, dot(state.ductEnd.dir, D.east) > 0.999);
        PS.saveAll(JSON.parse(JSON.stringify(PS.getAll())));
        const br = b.endAt(pipeId, split().id, 'branch');
        check(`level split ${way} branch`, br && dot(br.dir, t) > 0.999 && br.dn === 125);
        joints(`level split ${way}`);
        check('no split along the duct itself', DB.split(state.ductEnd, D.east, 125) === null);
    });
    // Into a duct that already goes through the slab, drawn upwards or downwards
    [[1000, 3330], [3330, 1000]].forEach(([z1, z2]) => {
        const { b, state, pipeId } = setup();
        PS.addSegment(pipeId, { id: 'S', system: 'recup_supply', p1: [12500, 5000, z1], p2: [12500, 5000, z2], diameterMm: 250, kind: 'riser' });
        check('insert split', b.insertIntoDuct(pipeId, 'S', 'recup_split_90', { toward: D.south }, 'split') === true, toasts.at(-1));
        check('inserted split is under the ceiling', near(split().pos[2], 2795, 1), String(split().pos[2]));
        check('inserted split is the next end', state.ductEnd && state.ductEnd.portId === 'branch' && dot(state.ductEnd.dir, D.south) > 0.999);
        check('inserted split joints', joints('insert split') === 2);
    });
    // Too close to the ceiling, and a riser that comes up in a wall
    const { b, state, pipeId } = setup();
    b.setEnd(b.endAt(pipeId, 'HRV', 'SUP'));
    b.addStraight(850);
    check('no room under the ceiling is refused', b.addSplit(D.east, 'east', 250, true) === false);
    b.removeLast();
    walls = [{ x1: 10000, y1: state.ductEnd.pt[1] + 100, x2: 15000, y2: state.ductEnd.pt[1] + 200 }];
    b.addStraight(3330 - state.ductEnd.pt[2]);
    check('riser in an upstairs wall is reported', /in a wall on the upper floor/.test(state.ductWarning), state.ductWarning);
    walls = [];
}

// 11. Distribution box: flat on a vertical duct, and saved ducts lowered to the concrete
{
    const box = () => PS.getAll().flatMap(p => p.fittings).find(f => f.type === 'recup_manifold');
    const zRange = (f) => { const b = PS.computeFittingWorldGeom(f).boxes; return [Math.min(...b.map(x => x.zMin)), Math.max(...b.map(x => x.zMax))]; };
    const on = (dn, opts, end) => {
        const { b, state, pipeId } = setup();
        PS.addSegment(pipeId, { id: 'R', system: 'recup_supply', p1: [13913, 5850, 2000], p2: [13913, 5850, 3160], diameterMm: dn, kind: 'floor_penetration' });
        b.setEnd(b.endAt(pipeId, 'R', end || 'p2'));
        check(`box on Ø${dn}`, b.addPart('recup_manifold', opts, 'box') === true, toasts.at(-1));
        return { b, state, pipeId };
    };
    [125, 160, 200, 250].forEach(dn => {
        const { state } = on(dn, { branchCount: 8, branchDn: 75 });
        check(`8×Ø75 box on Ø${dn} is 80 mm high, on the concrete`, zRange(box()).join() === '3160,3240', zRange(box()).join());
        check('box joined', joints('flat box') === 1);
        check('outlets are centred in the box', near(state.ductEnd.pt[2], 3200));
    });
    on(250, { branchCount: 8, branchDn: 75 }, 'p1');
    check('box under a vertical duct hangs on it', zRange(box()).join() === '1920,2000', zRange(box()).join());
    on(250, { branchCount: 8, branchDn: 90 });
    check('8×Ø90 box is 95 mm high', near(zRange(box())[1] - zRange(box())[0], 95, 1));

    // A water pipe through the box is reported, one beside it is not
    const addWater = (p1, p2) => PS.saveAll(PS.getAll().concat([{
        id: 'WATER', name: 'Water', system: 'cold_water', roomId: '1.03', floor: 'first', fittings: [],
        segments: [{ id: 'W', system: 'cold_water', p1, p2, diameterMm: 16, kind: 'branch' }]
    }]));
    [[13760, true], [13700, false]].forEach(([x, hit]) => {
        const { b, state, pipeId } = setup();
        PS.addSegment(pipeId, { id: 'R', system: 'recup_supply', p1: [13913, 5850, 2000], p2: [13913, 5850, 3160], diameterMm: 250, kind: 'floor_penetration' });
        addWater([x, 5000, 3190], [x, 7000, 3190]);
        b.setEnd(b.endAt(pipeId, 'R', 'p2'));
        b.addPart('recup_manifold', { branchCount: 8, branchDn: 75 }, 'box');
        check(`pipe at x ${x} ${hit ? 'overlaps' : 'clears'} the box`, /overlaps/.test(state.ductWarning) === hit, state.ductWarning);
    });

    // Saved before this change: riser to 3330, tall box 76 mm above it, Ø75 duct, 45° bend, duct, bend up, riser to the ceiling
    const old = on(250, { branchCount: 8, branchDn: 75 });
    old.b.addStraight(600);
    old.b.addBend(DB.turned(old.state.ductEnd, 45), 45, '45');
    old.b.addStraight(400);
    old.b.addBend(D.up, 90, 'up');
    old.b.addStraight(6000 - old.state.ductEnd.pt[2]);
    const good = JSON.parse(JSON.stringify(PS.getAll()));
    const upTo = old.state.ductEnd.pt.slice();
    const was = JSON.parse(JSON.stringify(good));
    const fitIds = [];
    was.forEach(p => {
        p.segments.forEach(g => {
            if (g.id === 'R') { g.p2[2] = 3330; return; }
            const riser = Math.hypot(g.p1[0] - g.p2[0], g.p1[1] - g.p2[1]) < 1;
            g.p1[2] += 343;
            if (!riser) g.p2[2] += 343;
        });
        p.fittings.forEach(f => { if (f.type !== 'recup_unit') { f.pos[2] += 343; fitIds.push(f.id); } });
    });
    const fixed = PS.lowerDuctsToConcrete(was);
    check('old ducts are corrected', !!fixed && fitIds.length === 3);
    check('corrected ducts equal newly built ones', JSON.stringify(fixed) === JSON.stringify(good));
    PS.saveAll(fixed);
    check('corrected joints', joints('corrected') === joints('good') && joints('corrected') === 6, String(joints('corrected')));
    check('riser to the ceiling keeps its top', DB.openEnds(PS.getAll()).some(e => dist(e.pt, upTo) < 1));
    check('input is not changed', was[0].segments.find(g => g.id === 'R').p2[2] === 3330);
    const plain = setup();
    PS.addSegment(plain.pipeId, { id: 'A', system: 'recup_supply', p1: [12500, 5000, 2000], p2: [12500, 5000, 3200], diameterMm: 160, kind: 'floor_penetration' });
    addWater([12500, 5500, 2000], [12500, 5500, 3330]);
    check('water pipe is there', PS.getAll().some(p => p.segments.some(g => g.id === 'W' && Math.max(g.p1[2], g.p2[2]) === 3330)));
    check('other heights, water and sewage are left alone', PS.lowerDuctsToConcrete(PS.getAll()) === null);
}

// 12. Slot diffuser: box and diffuser as one part
{
    const slot = () => PS.getAll().flatMap(p => p.fittings).find(f => f.type === 'recup_slot_diffuser');
    const start = (p1, p2, yaw) => {
        const r = setup(yaw);
        PS.addSegment(r.pipeId, { id: 'F', system: 'recup_supply', p1, p2, diameterMm: 75, kind: 'branch' });
        r.b.setEnd(r.b.endAt(r.pipeId, 'F', 'p2'));
        return r;
    };
    const C = [9000, 9000, 4500];
    Object.keys(D).forEach(way => [1, 2, 3, 4].forEach(n => [0, 90].forEach(yaw => {
        const { b, state } = start(C.map((v, k) => v - D[way][k] * 500), C);
        const name = `slot diffuser ${way} inlet ${n} turned ${yaw}°`;
        check(`${name} mounts`, b.addSlotDiffuser(n, yaw, false) === true, toasts.at(-1));
        check(`${name} joint`, joints(name) === 1);
        PS.saveAll(JSON.parse(JSON.stringify(PS.getAll())));
        check(`${name} joint after reload`, joints(name) === 1);
        const free = DB.openEnds(PS.getAll()).filter(e => e.ownerId === slot().id);
        check(`${name} leaves three inlets, all facing back`, free.length === 3 && free.every(e => e.dn === 75 && dot(e.dir, D[way]) < -0.999));
        check(`${name} no false warning`, state.ductWarning === '', state.ductWarning);
        const body = PS.computeFittingWorldGeom(slot()).boxes.find(x => x.isMainBody).localBox;
        const size = [body.x1 - body.x0, body.y1 - body.y0, body.z1 - body.z0].sort((p, q) => p - q);
        check(`${name} is 90 × 145 × 500`, size.join() === '90,145,500', size.join());
        check(`${name} front is 190 mm ahead`, near(dot(slot().pos.map((v, k) => v - C[k]), D[way]), 190, 1));
    })));
    // Through a wall: the front ends up on the far face
    walls = [{ x1: 8000, y1: 8000, x2: 10000, y2: 8250 }];
    const w = start([9000, 9500, 4500], [9000, 9000, 4500]);
    check('slot diffuser through a wall', w.b.addSlotDiffuser(1, 0, true) === true && near(slot().pos[1], 8000, 1), toasts.at(-1));
    check('no wall warning for a built-in box', w.state.ductWarning === '', w.state.ductWarning);
    check('through-wall joints', joints('slot wall') === 2);
    walls = [];
    const big = setup();
    big.b.setEnd(big.b.endAt(big.pipeId, 'HRV', 'SUP'));
    check('slot diffuser is refused on Ø250', big.b.addSlotDiffuser(1, 0, false) === false);
}

// 13. Flexible Ø75 ducts from a manifold in 1.03 to slot diffusers in the wall above the living room
{
    const slice = ctx.WallService.getFloorPlanSlice('first', 1200);
    const houseWalls = slice.exteriorWalls.concat(slice.internalWalls), slab = ctx.WallService.getFloor3DById('FLOOR_UPPER_INSULATION').footprint2D;
    const box = { id: 'MAN', type: 'recup_manifold', system: 'recup_supply', diameterMm: 250, branchCount: 8, branchDn: 75, inletStyle: 'top', boxRows: 1, flip: true, yawDeg: 90, pos: [13828, 5850, 3200] };
    const slot = (id, y, z) => ({ id, type: 'recup_slot_diffuser', system: 'recup_supply', diameterMm: 75, yawDeg: 180, pos: [6314, y, z] });
    const scene = (fits, drawn) => {
        PS.saveAll(house.concat([{ id: 'RUN', name: 'Supply', system: 'recuperation', roomId: '1.03', floor: 'first', fittings: [box].concat(fits), segments: drawn || [] }]));
        PS.clearHistory();
        const state = { activeTrade: 'recuperation', activeSystem: 'recup_supply', ductEnd: null };
        const nop = () => {};
        return { state, b: DB.createPanel({
            state, createEl: el, showToast: t => toasts.push(t), nextUid: p => `${p}_${++uid}`, selectFitting: nop, selectSegment: nop, setActiveSystem: nop, setToolMode: nop,
            getWallsForZ: () => houseWalls, getSlabForZ: () => slab, render2DPlan: nop, render3D: nop
        }) };
    };
    const ducts = () => PS.getAll().flatMap(p => p.segments).filter(g => g.flexPath);
    const inSolidWall = (g) => PS.flexCurve(g).some(p => p[2] < 3330 && ctx.FlexDucts.solidWalls(houseWalls).some(w => p[0] > w.x0 && p[0] < w.x1 && p[1] > w.y0 && p[1] < w.y1));
    check('house pipes are in the scene', house.length >= 3);
    [5850, 4200, 3400, 3200].forEach(z => {
        const outs = PS.computeFittingWorldGeom(box).ports.filter(p => /^out_/.test(p.id));
        // Two ducts drawn by hand earlier: one complete, one only started
        const hand = [
            { id: 'H1', system: 'recup_supply', p1: outs[0].pt, p2: [outs[0].pt[0], 8000, 3200], diameterMm: 75, kind: 'branch' },
            { id: 'H2', system: 'recup_supply', p1: [outs[0].pt[0], 8000, 3200], p2: [7000, 8000, 3200], diameterMm: 75, kind: 'branch' },
            { id: 'H3', system: 'recup_supply', p1: outs[3].pt, p2: [outs[3].pt[0], 7500, 3200], diameterMm: 75, kind: 'branch' }
        ];
        const { b, state } = scene([slot('SD1', 7460, z), slot('SD2', 9980, z)], hand);
        const name = `flexible ducts to z ${z}`;
        check(`${name} are laid`, b.connectDiffusers('MAN', ['SD1', 'SD2']) === true, toasts.at(-1));
        check(`${name}: eight, hand-drawn ones replaced`, ducts().length === 8 && !PS.getAll().some(p => p.segments.some(g => /^H\d/.test(g.id))));
        check(`${name}: every connection used`, DB.openEnds(PS.getAll()).filter(e => e.dn === 75).length === 0);
        check(`${name}: 16 joints`, joints(name) === 16, String(joints(name)));
        check(`${name}: no overlap`, state.ductWarning === '', state.ductWarning);
        check(`${name}: bends of 150 mm or more`, ducts().every(g => PS.flexInfo(g).minBendMm >= 149), ducts().map(g => Math.round(PS.flexInfo(g).minBendMm)).join());
        check(`${name}: through the doorways`, !ducts().some(inSolidWall));
        check(`${name}: inside the floor until the diffuser`, ducts().every(g => PS.flexCurve(g).every(p => p[0] < 7300 || (p[2] - 37.5 >= 3160 && p[2] + 37.5 <= 3240))));
        check(`${name}: other pipes untouched`, house.every(h => JSON.stringify(PS.getById(h.id)) === JSON.stringify(h)));
        const text = JSON.stringify(PS.getAll());
        PS.saveAll(JSON.parse(text));
        check(`${name}: same after reload`, JSON.stringify(PS.getAll()) === text);
        const len = PS.getAllCompiled3D().flatMap(p => p.segments).filter(g => g.flexPath).every(g => Math.abs(g.totalLenMm - PS.flexInfo(g).lengthMm) < 2);
        check(`${name}: real length in the material list`, len);
        check(`${name}: a second press gives the same`, b.connectDiffusers('MAN', ['SD1', 'SD2']) && ducts().length === 8 && joints(name) === 16);
        PS.undo();
        PS.undo();
        PS.undo();
        check(`${name}: undo brings the drawn ducts back`, PS.getAll().some(p => p.segments.some(g => g.id === 'H1')) && ducts().length === 0);
        check(`${name}: parts are not put into flexible ducts`, !!DB.insertInline({ p1: [0, 0, 0], p2: [2000, 0, 0], diameterMm: 75, flexPath: [[0, 0, 0, 0]] }, 'recup_damper', {}, {}).error);
    });
    // One diffuser: four outlets stay free. Three diffusers: refused
    const one = scene([slot('SD1', 7460, 5850), slot('SD2', 9980, 5850), slot('SD3', 8700, 5850)]);
    check('one diffuser', one.b.connectDiffusers('MAN', ['SD2']) && ducts().length === 4 && DB.openEnds(PS.getAll()).filter(e => e.fittingId === 'MAN' && e.dn === 75).length === 4);
    check('too many diffusers are refused', one.b.connectDiffusers('MAN', ['SD1', 'SD2', 'SD3']) === false && /12 ducts/.test(toasts.at(-1)));
    // Moving the box: ducts give way, diffusers stay in their wall
    const moved = scene([slot('SD1', 7460, 5850), slot('SD2', 9980, 5850)]);
    moved.b.connectDiffusers('MAN', ['SD1', 'SD2']);
    PS.saveAll(DB.moveWithDucts(PS.getAll(), 'RUN', 'MAN', { dx: 60, dy: -80 }));
    check('moving keeps all joints', joints('moved box') === 16, String(joints('moved box')));
    check('diffusers stay', PS.getById('RUN').fittings.find(f => f.id === 'SD1').pos.join() === '6314,7460,5850');
    // Diffuser in a ceiling-type position: inlets facing the floor ducts from above
    const flat = scene([Object.assign(slot('SD1', 7600, 3700), { pos: [9000, 7700, 3700], mountAxis: 'up', yawDeg: 0 })]);
    check('inlets on the underside', flat.b.connectDiffusers('MAN', ['SD1']) === true && joints('underside') === 8, `${joints('underside')} ${toasts.at(-1)}`);
    const bad = PS.addSegment('RUN', { id: 'BAD', system: 'recup_supply', p1: [0, 0, 0], p2: [900, 0, 0], diameterMm: 75, flexPath: [[0, 0], 'x', null] });
    check('a broken path is dropped', bad && !bad.flexPath);
}

// 14. Rectangular ducts
{
    const start = (way, dn) => {
        const r = setup();
        const C = [9000, 5600, 2000];
        PS.addSegment(r.pipeId, { id: 'R', system: 'recup_supply', p1: C.map((v, k) => v - D[way][k] * 400), p2: C, diameterMm: dn, kind: 'branch' });
        r.b.setEnd(r.b.endAt(r.pipeId, 'R', 'p2'));
        return r;
    };
    Object.keys(D).forEach(way => [125, 160, 200, 250].forEach(dn => [[200, 100], [300, 150]].forEach(([w, h]) => [0, 90].forEach(yaw => {
        const { b, state } = start(way, dn);
        const name = `Ø${dn} to ${w}×${h} ${way} turned ${yaw}°`;
        check(`${name} adapter`, b.addToFlat(w, h, yaw) === true, toasts.at(-1));
        check(`${name} end`, state.ductEnd && state.ductEnd.profile === 'rect' && state.ductEnd.widthMm === w && state.ductEnd.heightMm === h && dot(state.ductEnd.dir, D[way]) > 0.999);
        check(`${name} straight`, b.addStraight(600) === true && state.ductEnd.profile === 'rect');
        const ways = Object.keys(D).filter(k => DB.bend(state.ductEnd, D[k], 90));
        const upright = way === 'up' || way === 'down';
        check(`${name} bends`, ways.length === (upright ? 2 : 4), ways.join());
        if (upright) check(`${name} bends across the wide side`, ways.every(k => (yaw === 0) === (Math.abs(D[k][0]) > 0.5)), ways.join());
        check(`${name} bend`, b.addBend(D[ways[0]], 90, ways[0]) === true);
        b.addStraight(500);
        check(`${name} back to round`, b.addToRound(160) === true && state.ductEnd.profile === 'round' && state.ductEnd.dn === 160, toasts.at(-1));
        b.addStraight(300);
        check(`${name} round parts fit again`, b.addPart('recup_damper', {}, 'damper') === true);
        check(`${name} no false warning`, state.ductWarning === '', state.ductWarning);
        check(`${name} joints`, joints(name) === 7, String(joints(name)));
        PS.saveAll(JSON.parse(JSON.stringify(PS.getAll())));
        check(`${name} joints after reload`, joints(name) === 7);
    }))));
    // Turning the device turns upright flat ducts too
    const { b, state, pipeId } = setup();
    b.setEnd(b.endAt(pipeId, 'HRV', 'SUP'));
    b.addToFlat(200, 100, 90);
    b.addStraight(400);
    b.addBend(D.north, 90, 'north');
    PS.saveAll(DB.moveWithDucts(PS.getAll(), pipeId, 'HRV', { dyaw: 90 }));
    check('turned flat ducts stay joined', joints('turned flat') === 3, String(joints('turned flat')));
    // A 100 mm high duct passes 100 mm above a pipe, a 150 mm offset to the side still hits
    [[2000 + 50 + 25 + 15, false], [2000 + 50 + 10, true]].forEach(([z, hit]) => {
        const r = start('west', 160);
        PS.addSegment(r.pipeId, { id: 'P', system: 'recup_extract', p1: [9600, 5670, z], p2: [9600, 5400, z], diameterMm: 50, kind: 'branch' });
        const dn = PS.getAll().flatMap(p => p.segments).find(g => g.id === 'P').diameterMm;
        PS.updateSegment(r.pipeId, 'P', { p1: [9600, 5670, z + (dn - 50) / 2], p2: [9600, 5400, z + (dn - 50) / 2] });
        r.b.addToFlat(200, 100, 0);
        r.b.addStraight(800);
        check(`flat duct under a pipe at ${z}: ${hit ? 'hit' : 'clear'}`, /overlaps/.test(r.state.ductWarning) === hit, r.state.ductWarning);
    });
    const bad = start('west', 160);
    check('odd sizes are refused', bad.b.addToFlat('abc', 100) === false && bad.b.addToFlat(900, 100) === false);
    bad.b.addToFlat(200, 100);
    check('round parts are refused on a flat end', bad.b.addPart('recup_damper', {}, 'damper') === false);
}

// 15. Flat box 8×75 with a 200×90 inlet
{
    const flatBox = () => PS.getAll().flatMap(p => p.fittings).find(f => f.type === 'recup_manifold_flat');
    const start = (way, dn) => {
        const r = setup();
        const C = [9000, 5600, 2000];
        PS.addSegment(r.pipeId, { id: 'R', system: 'recup_supply', p1: C.map((v, k) => v - D[way][k] * 400), p2: C, diameterMm: dn, kind: 'branch' });
        r.b.setEnd(r.b.endAt(r.pipeId, 'R', 'p2'));
        return r;
    };
    Object.keys(D).forEach(way => [125, 160, 200, 250].forEach(dn => {
        const a = start(way, dn);
        const name = `flat box on Ø${dn} ${way}`;
        check(`${name} with adapter`, a.b.addFlatBox() === true, toasts.at(-1));
        check(`${name} joints`, joints(name) === 2, String(joints(name)));
        check(`${name} is clear`, a.state.ductWarning === '', a.state.ductWarning);
        const outs = PS.computeFittingWorldGeom(flatBox()).ports.filter(p => /^out_/.test(p.id));
        const ahead = outs.filter(p => dot(p.dir, D[way]) > 0.99).length, side = outs.filter(p => Math.abs(dot(p.dir, D[way])) < 0.01).length;
        check(`${name}: four outlets ahead, four to the sides`, outs.length === 8 && ahead === 4 && side === 4);
        const body = PS.computeFittingWorldGeom(flatBox()).boxes;
        check(`${name} is 349 × 181 × 93`, near(body[0].localBox.z1 - body[0].localBox.z0 + (way === 'up' || way === 'down' ? 0 : 3), way === 'up' || way === 'down' ? 181 : 93));
        // On a 200×100 duct the run is changed to 200×90, in one undo step
        const b = start(way, dn);
        b.b.addToFlat(200, 100, 0);
        b.b.addStraight(500);
        const before = JSON.stringify(PS.getAll());
        check(`${name} after 200×100 duct`, b.b.addFlatBox() === true, toasts.at(-1));
        check(`${name} after duct: joints`, joints(name) === 3, String(joints(name)));
        check(`${name}: duct is 200×90 now`, PS.getAll().flatMap(p => p.segments).filter(g => g.profile === 'rect').every(g => g.widthMm === 200 && g.heightMm === 90));
        PS.undo();
        check(`${name}: one undo`, JSON.stringify(PS.getAll()) === before);
    }));
    // A bend upwards depends on the duct height, so that run cannot simply be resized
    const c = start('west', 160);
    c.b.addToFlat(200, 100, 0);
    c.b.addBend(D.up, 90, 'up');
    c.b.addStraight(300);
    const text = JSON.stringify(PS.getAll());
    check('resizing that would open a joint is refused', c.b.addFlatBox() === false && JSON.stringify(PS.getAll()) === text);

    // Flexible ducts from all three sides
    const slice = ctx.WallService.getFloorPlanSlice('first', 1200);
    const houseWalls = slice.exteriorWalls.concat(slice.internalWalls), slab = ctx.WallService.getFloor3DById('FLOOR_UPPER_INSULATION').footprint2D;
    const nop = () => {};
    const lay = (pos, yawDeg, slots, ids) => {
        PS.saveAll(house.concat([{
            id: 'RUN', name: 'Supply', system: 'recuperation', roomId: '1.03', floor: 'first', segments: [],
            fittings: [{ id: 'BOX', type: 'recup_manifold_flat', system: 'recup_supply', diameterMm: 160, yawDeg, pos }].concat(slots.map(([id, x, y, z, yaw]) => ({ id, type: 'recup_slot_diffuser', system: 'recup_supply', diameterMm: 75, yawDeg: yaw, pos: [x, y, z] })))
        }]));
        const state = { activeTrade: 'recuperation', activeSystem: 'recup_supply', ductEnd: null };
        const b = DB.createPanel({
            state, createEl: el, showToast: t => toasts.push(t), nextUid: p => `${p}_${++uid}`, selectFitting: nop, selectSegment: nop, setActiveSystem: nop, setToolMode: nop,
            getWallsForZ: () => houseWalls, getSlabForZ: () => slab, render2DPlan: nop, render3D: nop
        });
        return { ok: b.connectDiffusers('BOX', ids || slots.map(v => v[0])), state };
    };
    const two = [['SD1', 6314, 7460, 5850, 180], ['SD2', 6314, 9980, 5850, 180]];
    [['hall, facing the diffusers', [12500, 7700, 3207], 180], ['bedroom', [9300, 8600, 3207], 180], ['bathroom, facing the door', [13725, 5850, 3207], 90]].forEach(([where, pos, yaw]) => {
        const r = lay(pos, yaw, two), ducts = PS.getAll().flatMap(p => p.segments).filter(g => g.flexPath);
        check(`flat box in the ${where}: eight ducts`, r.ok && ducts.length === 8, toasts.at(-1));
        check(`flat box in the ${where}: joints`, joints(where) === 16, String(joints(where)));
        check(`flat box in the ${where}: no overlap, bends from 150 mm`, r.state.ductWarning === '', r.state.ductWarning);
    });
    const four = lay([9300, 8600, 3207], 180, two, ['SD1']), used = PS.getAll().flatMap(p => p.segments).filter(g => g.flexPath).map(g => g.label.slice(-1)).sort().join('');
    check('one diffuser uses the front outlets', four.ok && used === '3456', used);
}

// 16. Anemostats 2×75 and 3×75 (PE-FLEX 2x75/125, 3x75/125) and their connection to a splitter
{
    const part = (n, mount, pos, yawDeg = 0, dropMm) => ({ id: `A${n}_${++uid}`, type: `recup_anemostat_${n}`, system: 'recup_supply', diameterMm: 75, mount, dropMm, yawDeg, pos });
    const geom = (f) => PS.computeFittingWorldGeom(f);
    [2, 3].forEach(n => {
        PS.saveAll([{ id: 'RUN', name: 'x', system: 'recuperation', roomId: '1.03', floor: 'first', segments: [], fittings: [part(n, 'ceiling', [9000, 9000, 6200]), part(n, 'floor', [9000, 7000, 2960])] }]);
        const [c, f] = PS.getAll()[0].fittings;
        check(`${n}×75 keeps its mounting`, c.mount === 'ceiling' && c.dropMm === 40 && f.mount === 'floor' && f.dropMm === 200);
        const gc = geom(c), gf = geom(f), ins = gc.ports;
        check(`${n}×75 has ${n} inlets Ø75`, ins.length === n && ins.every(p => p.dn === 75));
        // 88 mm high inlets: 191 or 271 mm over all, level with the top (ceiling) or the underside (floor) of the 60 mm body
        check(`${n}×75 inlets span ${n === 2 ? 191 : 271} mm`, near(Math.max(...ins.map(p => p.pt[1])) - Math.min(...ins.map(p => p.pt[1])) + 88, n === 2 ? 191 : 271, 0.5));
        const box = (g) => g.boxes.find(b => b.isMainBody);
        check(`${n}×75 under the ceiling: 100 mm in total`, box(gc).zMax === 6300 && box(gc).zMin === 6240 && near(ins[0].pt[2] + 44, 6300));
        check(`${n}×75 on the slab: 128 mm in total`, box(gf).zMin === 3160 && box(gf).zMax === 3220 && near(gf.ports[0].pt[2] - 44, 3160) && near(gf.ports[0].pt[2] + 44 - (3160 - 40), 128));
        const depth = gc.branches.flatMap(b => b.pts.map(p => p[0] + (b.dn === 200 ? 100 : 0)));
        check(`${n}×75 is 240 mm deep`, near(Math.max(...depth) - Math.min(...ins.map(p => p.pt[0])), 240, 0.5), `${Math.max(...depth)} ${ins[0].pt[0]}`);
    });
    // The earlier, taller 2× version in saved plans keeps its shape and joints
    PS.saveAll([{ id: 'RUN', name: 'x', system: 'recuperation', roomId: '1.03', floor: 'first', segments: [], fittings: [{ id: 'OLD', type: 'recup_anemostat_2', system: 'recup_supply', diameterMm: 75, branchDn: 75, yawDeg: 0, pos: [9000, 9000, 6050] }] }]);
    check('saved older anemostats are unchanged', geom(PS.getAll()[0].fittings[0]).ports[0].pt[2] === 6165);

    // On a duct end
    [2, 3].forEach(n => ['ceiling', 'floor'].forEach(mount => {
        const r = setup();
        PS.addSegment(r.pipeId, { id: 'R', system: 'recup_supply', p1: [9500, 5600, 2916], p2: [9000, 5600, 2916], diameterMm: 75, kind: 'branch' });
        r.b.setEnd(r.b.endAt(r.pipeId, 'R', 'p2'));
        check(`${n}×75 ${mount} on a duct`, r.b.addPart(`recup_anemostat_${n}`, { mount }, 'anemostat') === true && joints('anemostat') === 1, toasts.at(-1));
    }));

    const nop = () => {};
    const W = (fl) => { const q = ctx.WallService.getFloorPlanSlice(fl, 1200); return q.exteriorWalls.concat(q.internalWalls); };
    const upSlab = ctx.WallService.getFloor3DById('FLOOR_UPPER_INSULATION').footprint2D;
    const lay = (fl, box, parts) => {
        PS.saveAll(house.concat([{ id: 'RUN', name: 'Supply', system: 'recuperation', roomId: '1.03', floor: fl, segments: [], fittings: [box].concat(parts) }]));
        PS.clearHistory();
        const state = { activeTrade: 'recuperation', activeSystem: 'recup_supply', ductEnd: null };
        const b = DB.createPanel({
            state, createEl: el, showToast: t => toasts.push(t), nextUid: p => `${p}_${++uid}`, selectFitting: nop, selectSegment: nop, setActiveSystem: nop, setToolMode: nop,
            getWallsForZ: () => W(fl), getSlabForZ: () => (fl === 'first' ? upSlab : null), render2DPlan: nop, render3D: nop
        });
        const t0 = Date.now();
        return { ok: b.connectDiffusers(box.id, parts.map(p => p.id)), state, ms: Date.now() - t0 };
    };
    const flat = (pos, yawDeg) => ({ id: 'BOX', type: 'recup_manifold_flat', system: 'recup_supply', diameterMm: 160, yawDeg, pos });
    const row = (pos, yawDeg) => ({ id: 'BOX', type: 'recup_manifold', system: 'recup_supply', diameterMm: 250, branchCount: 8, branchDn: 75, inletStyle: 'top', boxRows: 1, flip: true, yawDeg, pos });
    const up = (n, x, y) => part(n, 'floor', [x, y, 2960]), down = (n, x, y) => part(n, 'ceiling', [x, y, 2860]);
    const scenes = {
        'four 2×75 around a flat box upstairs': ['first', flat([8500, 8600, 3207], 180), () => [up(2, 7300, 7600), up(2, 7300, 10300), up(2, 9600, 10400), up(2, 9800, 7700)]],
        'two 2×75 upstairs': ['first', flat([8500, 8600, 3207], 180), () => [up(2, 7200, 8000), up(2, 7200, 9800)]],
        'two 3×75 upstairs': ['first', flat([8500, 8600, 3207], 180), () => [up(3, 7200, 7800), up(3, 7300, 10200)]],
        '3×75, 3×75 and 2×75 upstairs': ['first', flat([8900, 8600, 3207], 180), () => [up(3, 7300, 7500), up(3, 7300, 9300), up(2, 8700, 10600)]],
        'through doors from the bathroom': ['first', row([13828, 5850, 3200], 90), () => [up(2, 9000, 8600), up(3, 7600, 9800)]],
        'under the ground-floor ceiling': ['ground', flat([8700, 7600, 2860], 180), () => [down(2, 7300, 6300), down(2, 7300, 9500), down(3, 9500, 9700)]]
    };
    Object.keys(scenes).forEach(name => {
        const [fl, box, make] = scenes[name], parts = make(), n = parts.reduce((t, p) => t + Number(p.type.slice(-1)), 0);
        const r = lay(fl, box, parts), ducts = PS.getAll().flatMap(p => p.segments).filter(g => g.flexPath);
        check(`${name}: ${n} ducts`, r.ok && ducts.length === n, toasts.at(-1));
        check(`${name}: joints`, joints(name) === n * 2, `${joints(name)} of ${n * 2}`);
        check(`${name}: no overlap, no tight bend`, r.state.ductWarning === '', r.state.ductWarning);
        check(`${name}: anemostats stay where they were put`, parts.every(p => PS.getById('RUN').fittings.find(f => f.id === p.id).pos.join() === p.pos.join()));
        check(`${name}: quick enough`, r.ms < 4000, `${r.ms} ms`);
        console.log(`${name}: ${r.ms} ms, ${toasts.at(-1)}`);
        PS.undo();
        check(`${name}: one undo`, !PS.getAll().some(p => p.segments.some(g => g.flexPath)));
    });
}

// 17. Refusals
{
    const { b, pipeId } = setup();
    b.setEnd(b.endAt(pipeId, 'HRV', 'SUP'));
    const n = partCount();
    check('diffuser does not fit Ø250', b.addPart('recup_anemostat_1', {}, 'diffuser') === false);
    check('bad length refused', b.addStraight('abc') === false && b.addStraight(-5) === false && b.addStraight(99999) === false);
    check('refusals add nothing', partCount() === n);
}

console.log(failed === 0 ? `ALL OK (${passed} checks)` : `${failed} FAILED, ${passed} passed`);
process.exit(failed === 0 ? 0 : 1);
