/**
 * duct-builder.js
 * Builds ventilation (recuperation) ductwork piece by piece from a device stub or any other open duct end.
 *
 * Part 1, geometry (no DOM, also usable from Node): finds open ends, mates fittings to an end, inserts parts into an
 * existing duct, reports clashes, and moves everything connected to a device together with it.
 * Part 2, `createPanel(deps)`: the "Build ducts" panel in the planner's left column.
 *
 * An "end" is { pipeId, pt, dir, dn, system, profile, widthMm, heightMm, label, ... }; `dir` points out of the open end.
 */
(function (root, factory) {
    if (typeof module === 'object' && typeof module.exports === 'object') {
        module.exports = factory(require('./pipe-store.js'));
    } else {
        root.DuctBuilder = factory(root.PipeStore);
    }
}(typeof self !== 'undefined' ? self : this, function (PipeStore) {
    'use strict';

    const JOIN_TOL_MM = 6;
    const root = () => (typeof self !== 'undefined' ? self : globalThis); // FlexDucts loads after this file
    const WALL_GAP_MM = 40;
    const ARROWS = { up: '⬆ Up', down: '⬇ Down', north: 'North', south: 'South', west: 'West', east: 'East' };
    // Inline parts that can also be turned upright (pipe-store: mountAxis)
    const TURNABLE = new Set(['reducer', 'recup_damper', 'recup_wye_y', 'recup_split_90', 'recup_slot_diffuser', 'recup_manifold_flat', 'tee_90', 'wye_45', 'recup_oval_round']);
    const SPLITS = new Set(['recup_split_90', 'recup_wye_y', 'tee_90', 'wye_45']);
    const DIRECTIONS = {
        up: [0, 0, 1], down: [0, 0, -1], north: [0, -1, 0], south: [0, 1, 0], west: [1, 0, 0], east: [-1, 0, 0]
    };

    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const along = (p, d, l) => [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const ceilingAbove = (z) => (z < PipeStore.CONCRETE_Z_BOT ? PipeStore.CONCRETE_Z_BOT : PipeStore.UPPER_CEILING_Z);
    /** Centre height of a level duct hung under the ceiling above `z`. */
    const underCeilingZ = (z, dn, insulated) => ceilingAbove(z) - WALL_GAP_MM - dn / 2 - (insulated ? 22 : 0);
    const isVert = (d) => Math.abs(d[2]) > 0.9;
    const isFlat = (d) => Math.abs(d[2]) < 0.05;
    const isDuct = (sys) => PipeStore.getTradeForSystem(sys) === 'recuperation';
    const isRound = (end) => !end.profile || end.profile === 'round';

    function normDeg(a) { return ((a % 360) + 360) % 360; }

    function directionName(dir) {
        const hit = Object.keys(DIRECTIONS).find(k => dot(DIRECTIONS[k], dir) > 0.97);
        return hit || (dir[2] > 0.1 ? 'sloping up' : (dir[2] < -0.1 ? 'sloping down' : `${Math.round(normDeg(Math.atan2(dir[1], dir[0]) * 180 / Math.PI))}°`));
    }

    function sizeLabel(end) {
        return isRound(end) ? `Ø${end.dn}` : (end.profile === 'rect' ? `${end.widthMm}×${end.heightMm}` : `${end.heightMm}×${end.widthMm}`);
    }

    function pipeFallbackSystem(pipe) {
        return pipe.system === 'recuperation' ? 'recup_supply' : (pipe.system === 'water_bundle' ? 'cold_water' : pipe.system);
    }

    // -----------------------------------------------------------------------------------------------------------
    // Open ends and connections
    // -----------------------------------------------------------------------------------------------------------
    function allEnds(pipes) {
        const ends = [];
        (pipes || []).forEach(pipe => {
            const fallback = pipeFallbackSystem(pipe);
            (pipe.fittings || []).forEach(fit => {
                const fitSys = fit.system || fallback;
                if (!isDuct(fitSys)) return;
                const geom = PipeStore.computeFittingWorldGeom(fit);
                const spec = PipeStore.getFittingSpec(fit.type);
                ((geom && geom.ports) || []).forEach(port => {
                    const sys = port.system || fitSys;
                    if (!isDuct(sys)) return;
                    ends.push({
                        key: `${pipe.id}|${fit.id}|${port.id}`, pipeId: pipe.id, ownerId: fit.id, fittingId: fit.id, fittingType: fit.type,
                        portId: port.id, pt: port.pt.slice(), dir: port.dir.slice(), dn: port.dn || fit.diameterMm, system: sys,
                        profile: port.profile || 'round', widthMm: port.widthMm || null, heightMm: port.heightMm || null,
                        widthDeg: normDeg((Number(fit.yawDeg) || 0) + 90) % 180, // the wide side of flat parts lies along their own Y axis
                        isDevicePort: fit.type === 'recup_unit',
                        label: fit.type === 'recup_unit' ? port.id : `${spec.shortName || spec.name} ${port.id.replace(/_/g, ' ')}`
                    });
                });
            });
            (pipe.segments || []).forEach(seg => {
                const sys = seg.system || fallback;
                if (!isDuct(sys)) return;
                const len = dist(seg.p1, seg.p2) || 1;
                const d = sub(seg.p2, seg.p1).map(v => v / len);
                let back = d.map(v => -v), ahead = d;
                if (seg.flexPath) {
                    const f = seg.flexPath, n = f.length, unit = (a, b) => { const l = dist(a, b) || 1; return sub(a, b).map(v => v / l); };
                    back = unit(f[0], f[1]);
                    ahead = unit(f[n - 1], f[n - 2]);
                }
                [['p1', seg.p1, back], ['p2', seg.p2, ahead]].forEach(([endKey, pt, dir]) => {
                    ends.push({
                        key: `${pipe.id}|${seg.id}|${endKey}`, pipeId: pipe.id, ownerId: seg.id, segId: seg.id, portId: endKey,
                        pt: pt.slice(), dir: dir.map(v => (Object.is(v, -0) ? 0 : v)), dn: seg.diameterMm, system: sys,
                        profile: seg.profile || 'round', widthMm: seg.widthMm || null, heightMm: seg.heightMm || null,
                        widthDeg: normDeg(Number(seg.profileAngleDeg) || 0) % 180, label: 'Duct end'
                    });
                });
            });
        });
        return ends;
    }

    function touches(a, b) {
        return a !== b && !(a.pipeId === b.pipeId && a.ownerId === b.ownerId) && dist(a.pt, b.pt) <= JOIN_TOL_MM;
    }

    function openEnds(pipes) {
        const ends = allEnds(pipes);
        return ends.filter(e => !ends.some(o => touches(e, o)));
    }

    /** Keys (`pipeId|partId`) of every part reachable from the given part through joined ends, itself included. */
    function connectedParts(pipes, pipeId, partId) {
        const ends = allEnds(pipes);
        const keyOf = (e) => `${e.pipeId}|${e.ownerId}`;
        const start = `${pipeId}|${partId}`;
        const seen = new Set([start]);
        const queue = [start];
        // A flexible duct gives way, so it does not carry along what hangs on its other end
        const flexible = new Set((pipes || []).flatMap(p => (p.segments || []).filter(g => g.flexPath).map(g => `${p.id}|${g.id}`)));
        while (queue.length > 0) {
            const cur = queue.pop();
            ends.filter(e => keyOf(e) === cur).forEach(e => {
                ends.forEach(o => {
                    if (touches(e, o) && !seen.has(keyOf(o))) {
                        seen.add(keyOf(o));
                        if (!flexible.has(keyOf(o))) queue.push(keyOf(o));
                    }
                });
            });
        }
        return seen;
    }

    /** Shift (and turn about the device's vertical axis) a device together with everything connected to it. */
    function moveWithDucts(pipes, pipeId, fittingId, move) {
        const parts = connectedParts(pipes, pipeId, fittingId);
        const owner = pipes.find(p => p.id === pipeId);
        const dev = owner && (owner.fittings || []).find(f => f.id === fittingId);
        if (!dev) return null;
        const a = (Number(move.dyaw) || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), o = dev.pos;
        const xf = (p) => {
            const x = p[0] - o[0], y = p[1] - o[1];
            return [
                Math.round(o[0] + x * c - y * s + (move.dx || 0)),
                Math.round(o[1] + x * s + y * c + (move.dy || 0)),
                Math.round(p[2] + (move.dz || 0))
            ];
        };
        const moving = allEnds(pipes).filter(e => parts.has(`${e.pipeId}|${e.ownerId}`));
        const bendEnds = (p, g) => {
            // Move only the ends that sit on a moving part, each with its first corner
            const path = g.flexPath.map(v => v.slice()), last = path.length - 1;
            const held = (pt) => moving.some(e => !(e.pipeId === p.id && e.ownerId === g.id) && dist(e.pt, pt) <= JOIN_TOL_MM);
            const shift = (i) => { const q = xf(path[i]); path[i] = [q[0], q[1], q[2], path[i][3]]; };
            if (held(g.p1)) { shift(0); if (last > 2) shift(1); }
            if (held(g.p2)) { shift(last); if (last > 2) shift(last - 1); }
            return { ...g, flexPath: path, p1: path[0].slice(0, 3), p2: path[last].slice(0, 3) };
        };
        return pipes.map(p => ({
            ...p,
            segments: (p.segments || []).map(g => (!parts.has(`${p.id}|${g.id}`) ? g : (g.flexPath ? bendEnds(p, g) : { ...g, p1: xf(g.p1), p2: xf(g.p2), ...(g.profileAngleDeg === undefined ? {} : { profileAngleDeg: normDeg(g.profileAngleDeg + (Number(move.dyaw) || 0)) }) }))),
            fittings: (p.fittings || []).map(f => (parts.has(`${p.id}|${f.id}`)
                ? { ...f, pos: xf(f.pos), yawDeg: normDeg((Number(f.yawDeg) || 0) + (Number(move.dyaw) || 0)) }
                : f))
        }));
    }

    // -----------------------------------------------------------------------------------------------------------
    // Mating a fitting to an open end
    // -----------------------------------------------------------------------------------------------------------
    function optionsFor(end, type, opts) {
        const o = Object.assign({}, opts);
        if (type === 'recup_manifold') {
            o.inletStyle = isVert(end.dir) ? 'top' : 'end';
        } else if (type === 'recup_anemostat_2' || type === 'recup_anemostat_3') {
            if (!o.mount) o.mount = 'ceiling';
        } else if (type === 'recup_anemostat_1' || type === 'recup_wall_diffuser') {
            o.branchDn = end.dn === 90 ? 90 : 75;
        } else if (type === 'recup_flat_elbow_90' || type === 'recup_flat_elbow_v' || type === 'recup_oval_round') {
            if (!isRound(end)) {
                o.profile = end.profile;
                o.widthMm = end.widthMm;
                o.heightMm = end.heightMm;
            }
        }
        return o;
    }

    function worldDir(d, yawDeg) {
        const r = yawDeg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        return [d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]];
    }

    function portSizeMatches(end, port) {
        if (isRound(end) !== (!port.profile || port.profile === 'round')) return false;
        return isRound(end) ? Math.abs((port.dn || 0) - end.dn) < 1 : port.profile === end.profile && port.widthMm === end.widthMm && port.heightMm === end.heightMm;
    }

    /**
     * Every way `type` fits onto `end`. Each result: { fitting, inPortId, outlets: [{ id, pt, dir, dn }] }.
     * On an upright end the fitting can turn freely: `opts.yawDeg` sets the angle (default 0).
     */
    function mateCandidates(end, type, opts) {
        const base = optionsFor(end, type, opts);
        const secondary = Number(base.secondaryDiameterMm) || end.dn;
        const flips = typeof base.flip === 'boolean' ? [base.flip] : [false, true];
        const axes = TURNABLE.has(type) && isVert(end.dir) ? ['up', 'down'] : [null];
        const out = [];
        axes.forEach(axis => flips.forEach(flip => {
            const o = Object.assign({}, base, { flip });
            if (axis) o.mountAxis = axis; else delete o.mountAxis;
            const primary = (!isRound(end) && Number(base.roundDn)) || end.dn; // adapter back to another round size
            delete o.roundDn;
            const local = PipeStore.computeFittingLocalGeom(type, primary, secondary, flip, o);
            local.ports.forEach(port => {
                if (port.system && port.system !== end.system) return;
                if (!portSizeMatches(end, port)) return;
                let yaw;
                if (isVert(end.dir)) {
                    if (dot(port.dir, end.dir) > -0.98) return;
                    yaw = Number(base.yawDeg) || 0;
                    // The wide side of an upright flat duct is fixed: parts have to line up with it
                    if (!isRound(end) && Number.isFinite(end.widthDeg)) {
                        if (base.yawDeg === undefined) yaw = end.widthDeg - 90;
                        const off = normDeg(yaw + 90 - end.widthDeg) % 180;
                        if (off > 1 && off < 179) return;
                    }
                } else {
                    if (!isFlat(end.dir) || !isFlat(port.dir)) return;
                    yaw = (Math.atan2(-end.dir[1], -end.dir[0]) - Math.atan2(port.dir[1], port.dir[0])) * 180 / Math.PI;
                }
                yaw = Math.round(normDeg(yaw) * 10) / 10;
                const lp = worldDir(port.pt, yaw);
                const fitting = Object.assign({}, o, {
                    type, system: end.system, diameterMm: primary, secondaryDiameterMm: secondary, yawDeg: yaw, flip,
                    pos: [0, 1, 2].map(k => Math.round(end.pt[k] - lp[k]))
                });
                const geom = PipeStore.computeFittingWorldGeom(fitting);
                out.push({
                    fitting, inPortId: port.id,
                    outlets: geom.ports.filter(p => p.id !== port.id).map(p => ({ id: p.id, pt: p.pt, dir: p.dir, dn: p.dn, profile: p.profile, widthMm: p.widthMm, heightMm: p.heightMm }))
                });
            });
        }));
        return out;
    }

    /** Bend from `end` towards `target` (unit vector). Returns a mate result or null when no single bend does it. */
    function bend(end, target, angleDeg) {
        const angle = Number(angleDeg) || 90;
        const cosA = dot(end.dir, target);
        if (Math.abs(cosA - Math.cos(angle * Math.PI / 180)) > 0.02) return null;
        const types = !isRound(end)
            ? ['recup_flat_elbow_90', 'recup_flat_elbow_v']
            : (angle === 90 ? ['elbow_90', 'elbow_90_up', 'elbow_90_down'] : ['elbow_45']);
        for (const type of types) {
            for (const cand of mateCandidates(end, type, {})) {
                let c = cand;
                if (isVert(end.dir)) {
                    const o = cand.outlets[0];
                    if (!o || !isFlat(o.dir) || !isFlat(target)) continue;
                    const turn = cand.fitting.yawDeg + (Math.atan2(target[1], target[0]) - Math.atan2(o.dir[1], o.dir[0])) * 180 / Math.PI;
                    c = mateCandidates(end, type, { yawDeg: turn, flip: cand.fitting.flip }).find(m => m.inPortId === cand.inPortId);
                }
                if (c && c.outlets[0] && dot(c.outlets[0].dir, target) > 0.999) return c;
            }
        }
        return null;
    }

    /** Straight + 90° split on `end` with the side branch (Ø `branchDn`) pointing to `target`. Mate result or null. */
    function split(end, target, branchDn) {
        if (!isRound(end) || Math.abs(dot(end.dir, target)) > 0.02) return null;
        const opts = { secondaryDiameterMm: branchDn || end.dn };
        if (isVert(target)) opts.branchAxis = target[2] > 0 ? 'up' : 'down';
        const branchOf = (m) => m.outlets.find(o => o.id === 'branch');
        for (const cand of mateCandidates(end, 'recup_split_90', opts)) {
            let m = cand;
            if (!branchOf(m)) continue; // joined by its branch
            if (isVert(end.dir)) {
                const d = branchOf(m).dir;
                const yawDeg = (Math.atan2(target[1], target[0]) - Math.atan2(d[1], d[0])) * 180 / Math.PI;
                m = mateCandidates(end, 'recup_split_90', Object.assign({}, opts, { yawDeg, flip: cand.fitting.flip }))
                    .find(c => c.inPortId === cand.inPortId && c.fitting.mountAxis === cand.fitting.mountAxis);
            }
            if (m && dot(branchOf(m).dir, target) > 0.999) return m;
        }
        return null;
    }

    /** Slot diffuser on `end`, joined by inlet 1–4. `yawDeg` turns it on an upright end. Mate result or null. */
    function slotDiffuser(end, inlet, yawDeg) {
        return mateCandidates(end, 'recup_slot_diffuser', { flip: false, yawDeg: yawDeg || 0 }).find(m => m.inPortId === `in_${inlet}`) || null;
    }

    /** 45° left / right of the current direction (level ducts only). */
    function turned(end, deg) {
        const v = worldDir(end.dir, deg);
        return v.map(x => Math.round(x * 1e6) / 1e6);
    }

    /** Distance along the end's axis that a 90° bend takes up before the duct runs in the new direction. */
    function bendLeg(end) {
        const probe = Object.keys(DIRECTIONS).map(k => DIRECTIONS[k]).find(d => Math.abs(dot(d, end.dir)) < 0.02);
        const m = probe && bend(end, probe, 90);
        return m ? dot(sub(m.outlets[0].pt, end.pt), end.dir) : end.dn;
    }

    /** Best way to put a non-bend part on the end (keeps the flow going the same way when it can). */
    function mate(end, type, opts) {
        const list = mateCandidates(end, type, opts);
        if (list.length === 0) return null;
        const offset = Number(opts && opts.portOffset) || 0;
        const score = (m) => Math.max(-1, ...m.outlets.map(o => dot(o.dir, end.dir)));
        const inletFirst = (m) => (/^(inlet|trunk_in|duct|bottom)/.test(m.inPortId) ? 0 : 1);
        const sorted = list.slice().sort((a, b) => (score(b) - score(a)) || (inletFirst(a) - inletFirst(b)) || (Number(a.fitting.flip) - Number(b.fitting.flip)));
        return sorted[offset % sorted.length];
    }

    /** The outlet to continue from: straight on if there is one, otherwise the first. */
    function mainOutlet(m, end) {
        return m.outlets.slice().sort((a, b) => dot(b.dir, end.dir) - dot(a.dir, end.dir))[0] || null;
    }

    /**
     * Replace the middle of a straight duct by an inline part. Returns { segments, fitting } or { error }.
     * With `opts.toward` the part is a split branching that way; in an upright duct it goes just under the ceiling if the duct gets there.
     */
    function insertInline(seg, type, opts, ids) {
        if (seg.flexPath) return { error: 'Parts can only go into straight ducts, not into flexible ones' };
        const len = dist(seg.p1, seg.p2);
        const dir = sub(seg.p2, seg.p1).map(v => v / (len || 1));
        if (!isVert(dir) && !isFlat(dir)) return { error: 'Parts can only go into level or upright ducts' };
        const end = {
            pt: seg.p1.slice(), dir, dn: seg.diameterMm, system: seg.system, profile: seg.profile || 'round',
            widthMm: seg.widthMm, heightMm: seg.heightMm
        };
        const place = (e) => (opts && opts.toward ? split(e, opts.toward, opts.secondaryDiameterMm) : mate(e, type, opts));
        const probe = place(end);
        const outlet = probe && mainOutlet(probe, end);
        if (!outlet || dot(outlet.dir, dir) < 0.999 || !portSizeMatches(end, outlet)) return { error: 'This part does not fit a duct of this size' };
        const need = dot(sub(outlet.pt, end.pt), dir);
        if (len < need + 20) return { error: `The duct is ${Math.round(len)} mm long, this part needs ${Math.ceil(need + 20)} mm` };
        let lead = (len - need) / 2;
        if (opts && opts.toward && isVert(dir)) {
            const zc = underCeilingZ(Math.min(seg.p1[2], seg.p2[2]), Number(opts.secondaryDiameterMm) || seg.diameterMm, seg.insulated);
            const wanted = (zc - seg.p1[2]) * dir[2] - need / 2;
            if (wanted >= 20 && wanted + need <= len - 20) lead = wanted;
        }
        const at = Object.assign({}, end, { pt: along(seg.p1, dir, lead).map(Math.round) });
        const m = place(at);
        const exit = mainOutlet(m, at);
        return {
            fitting: Object.assign({ id: ids.fitting }, m.fitting),
            segments: [
                Object.assign({}, seg, { p2: at.pt.slice() }),
                Object.assign({}, seg, { id: ids.segment, p1: exit.pt.map(Math.round) })
            ]
        };
    }

    // -----------------------------------------------------------------------------------------------------------
    // Clash check (round bodies along centre lines, plus device cabinets)
    // -----------------------------------------------------------------------------------------------------------
    function segDist(p1, q1, p2, q2) {
        const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
        const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), cl = (x) => Math.max(0, Math.min(1, x));
        let s, t;
        if (a < 1e-6 && e < 1e-6) return dist(p1, p2);
        if (a < 1e-6) { s = 0; t = cl(f / e); } else {
            const c = dot(d1, r);
            if (e < 1e-6) { t = 0; s = cl(-c / a); } else {
                const b = dot(d1, d2), den = a * e - b * b;
                s = den > 1e-6 ? cl((b * f - c * e) / den) : 0;
                t = (b * s + f) / e;
                if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); }
            }
        }
        return dist(along(p1, d1, s), along(p2, d2, t));
    }

    /** Do two straight round pieces overlap? Their ends are flat, so pieces one after another on a line never do. */
    function overlap(p1, q1, r1, p2, q2, r2) {
        const l1 = dist(p1, q1), l2 = dist(p2, q2), reach = r1 + r2 - 2;
        if (l1 < 1e-3 || l2 < 1e-3) return segDist(p1, q1, p2, q2) < reach;
        const u = sub(q1, p1).map(v => v / l1), w = sub(q2, p2).map(v => v / l2);
        if (Math.abs(dot(u, w)) > 0.99) {
            const a = dot(sub(p2, p1), u), b = dot(sub(q2, p1), u);
            const from = Math.max(0, Math.min(a, b)), to = Math.min(l1, Math.max(a, b));
            if (to - from < 2) return false;
            // Distance at both ends of the stretch where they run next to each other
            return [from, to].some(t => dist(along(p1, u, t), along(p2, w, (t - a) * dot(u, w))) < reach);
        }
        const t1 = Math.min(r1, l1 / 2), t2 = Math.min(r2, l2 / 2);
        return segDist(along(p1, u, t1), along(q1, u, -t1), along(p2, w, t2), along(q2, w, -t2)) < reach;
    }

    /** A flat or rectangular duct as round pieces side by side across its wide side. */
    function flatLines(g) {
        const iso = g.insulated ? 44 : 0, w = (g.widthMm || g.diameterMm) + iso, h = (g.heightMm || g.diameterMm) + iso;
        const thin = Math.min(w, h), wide = Math.max(w, h), len = dist(g.p1, g.p2) || 1, d = sub(g.p2, g.p1).map(v => v / len);
        const a = (Number(g.profileAngleDeg) || 0) * Math.PI / 180, flat = Math.hypot(d[0], d[1]) || 1;
        let side = isVert(d) ? [Math.cos(a), Math.sin(a), 0] : [-d[1] / flat, d[0] / flat, 0];
        if (h > w) side = isVert(d) ? [-Math.sin(a), Math.cos(a), 0] : [0, 0, 1];
        const n = Math.ceil(wide / thin), step = n > 1 ? (wide - thin) / (n - 1) : 0;
        return Array.from({ length: n }, (_, i) => {
            const o = -(wide - thin) / 2 + i * step;
            return { pts: [along(g.p1, side, o), along(g.p2, side, o)], r: thin / 2 };
        });
    }

    function bodiesOf(pipes) {
        const list = [];
        (pipes || []).forEach(pipe => {
            (pipe.segments || []).forEach(g => list.push({
                key: `${pipe.id}|${g.id}`, name: g.label || g.id, lines: g.profile && g.profile !== 'round' ? flatLines(g) : [{ pts: g.flexPath ? PipeStore.flexCurve(g) : [g.p1, g.p2], r: g.diameterMm / 2 + (g.insulated ? 22 : 0) + (Number(g.laggingMm) || 0) }]
            }));
            (pipe.fittings || []).forEach(f => {
                const geom = PipeStore.computeFittingWorldGeom(f);
                if (!geom) return;
                list.push({
                    key: `${pipe.id}|${f.id}`, name: PipeStore.getFittingSpec(f.type).name,
                    lines: geom.branches.filter(b => !(b.isEquipDetail && /^recup_anemostat_/.test(f.type))).map(b => ({ pts: b.pts, r: (b.profile && b.profile !== 'round' ? Math.min(b.heightMm, b.widthMm) : b.dn) / 2 })),
                    boxes: geom.boxes.filter(b => b.isMainBody).map(b => ({ b: b.localBox, pos: f.pos, yaw: (Number(f.yawDeg) || 0) * Math.PI / 180 }))
                });
            });
        });
        return list;
    }

    /** Does a round piece run into the cabinet or box of a device? */
    function hitsBox(line, box) {
        const c = Math.cos(box.yaw), s = Math.sin(box.yaw), reach = line.r - 2;
        for (let i = 0; i + 1 < line.pts.length; i++) {
            const p = line.pts[i], q = line.pts[i + 1], len = dist(p, q);
            const trim = Math.min(line.r, len / 2), n = Math.max(1, Math.ceil((len - 2 * trim) / 15));
            for (let k = 0; k <= n; k++) {
                const t = len < 1 ? 0 : (trim + (len - 2 * trim) * k / n) / len;
                const d = [0, 1, 2].map(j => p[j] + (q[j] - p[j]) * t - box.pos[j]);
                const l = [d[0] * c + d[1] * s, d[1] * c - d[0] * s, d[2]];
                const gap = [[box.b.x0, box.b.x1], [box.b.y0, box.b.y1], [box.b.z0, box.b.z1]].map(([lo, hi], j) => Math.max(lo - l[j], 0, l[j] - hi));
                if (Math.hypot(gap[0], gap[1], gap[2]) < reach) return true;
            }
        }
        return false;
    }

    /** Names of parts that overlap the given part, except the ones it is joined to. */
    function clashes(pipes, pipeId, partId) {
        const key = `${pipeId}|${partId}`;
        const bodies = bodiesOf(pipes);
        const me = bodies.find(b => b.key === key);
        if (!me) return [];
        const ends = allEnds(pipes);
        const joined = new Set();
        ends.filter(e => `${e.pipeId}|${e.ownerId}` === key).forEach(e => ends.forEach(o => { if (touches(e, o)) joined.add(`${o.pipeId}|${o.ownerId}`); }));
        const boxHit = (a, b) => (a.boxes || []).some(x => b.lines.some(l => hitsBox(l, x)));
        return bodies.filter(b => b !== me && !joined.has(b.key) && (boxHit(me, b) || boxHit(b, me) || me.lines.some(l1 => b.lines.some(l2 => {
            for (let i = 0; i + 1 < l1.pts.length; i++) {
                for (let k = 0; k + 1 < l2.pts.length; k++) {
                    if (overlap(l1.pts[i], l1.pts[i + 1], l1.r, l2.pts[k], l2.pts[k + 1], l2.r)) return true;
                }
            }
            return false;
        })))).map(b => b.name);
    }

    // -----------------------------------------------------------------------------------------------------------
    // Planner panel
    // -----------------------------------------------------------------------------------------------------------
    function createPanel(deps) {
        const { state, createEl, showToast, nextUid, selectFitting, selectSegment, setActiveSystem, setToolMode, pickEquipment, getWallsForZ, getSlabForZ, render2DPlan, render3D } = deps;
        const history = []; // parts added here, newest last: { pipeId, segIds, fitIds, end }
        const ui = { length: 500, reduceTo: null, splitDn: null, splitAtCeiling: true, slotYaw: 0, slotThroughWall: false, flexPick: new Map(), flexNote: '', rectW: 200, rectH: 100, rectYaw: 0, roundDn: null, flexTurn: true };
        const panel = createEl('div', 'sub-config-box cyan');
        panel.id = 'duct-builder-panel';

        const systemSpec = (sys) => PipeStore.getSystemSpec(sys);

        function currentEnd() {
            const end = state.ductEnd;
            if (!end) return null;
            const fresh = openEnds(PipeStore.getAll()).find(e => e.key === end.key);
            state.ductEnd = fresh || null;
            return state.ductEnd;
        }

        function setEnd(end) {
            state.ductEnd = end || null;
            if (end) {
                ui.reduceTo = null;
                if (state.activeSystem !== end.system) {
                    // Outside-air ducts sweat without insulation; the checkbox can still override this
                    state.activeInsulated = end.system === 'recup_intake' || end.system === 'recup_exhaust';
                    setActiveSystem(end.system, end.dn);
                }
            }
            refresh();
            render2DPlan();
            render3D();
        }

        /** After an undo or a delete, forget parts that are gone and step back to the end they were built on. */
        function dropRemovedParts(pipes) {
            const exists = (h) => pipes.some(p => p.id === h.pipeId && (
                (p.segments || []).some(g => h.segIds.includes(g.id)) || (p.fittings || []).some(f => h.fitIds.includes(f.id))));
            while (history.length > 0 && !exists(history[history.length - 1])) {
                const gone = history.pop();
                state.ductWarning = '';
                if (!currentEnd()) state.ductEnd = openEnds(pipes).find(e => e.key === gone.end.key) || null;
            }
        }

        function endAt(pipeId, partId, portId) {
            return openEnds(PipeStore.getAll()).find(e => e.pipeId === pipeId && e.ownerId === partId && e.portId === portId) || null;
        }

        /** Nearest wall straight ahead of a level end: distance to its near and far face. */
        function wallAhead(end) {
            if (!isFlat(end.dir)) return null;
            const hits = [];
            getWallsForZ(end.pt[2]).forEach(w => {
                const lo = [Math.min(w.x1, w.x2), Math.min(w.y1, w.y2)], hi = [Math.max(w.x1, w.x2), Math.max(w.y1, w.y2)];
                let t0 = -Infinity, t1 = Infinity;
                for (let k = 0; k < 2; k++) {
                    if (Math.abs(end.dir[k]) < 1e-6) {
                        if (end.pt[k] < lo[k] || end.pt[k] > hi[k]) return;
                    } else {
                        const a = (lo[k] - end.pt[k]) / end.dir[k], b = (hi[k] - end.pt[k]) / end.dir[k];
                        t0 = Math.max(t0, Math.min(a, b));
                        t1 = Math.min(t1, Math.max(a, b));
                    }
                }
                if (t1 > t0 && t0 > -5) hits.push({ near: t0, far: t1 });
            });
            hits.sort((a, b) => a.near - b.near);
            if (hits.length === 0) return null;
            const wall = { near: hits[0].near, far: hits[0].far };
            hits.forEach(h => { if (h.near <= wall.far + 5) wall.far = Math.max(wall.far, h.far); });
            return wall;
        }

        /** Straight length that leaves room for a 90° bend running along the ceiling, floor slab or wall ahead. */
        function lengthToSurface(end) {
            const r = (isRound(end) ? end.dn : (isVert(end.dir) ? end.heightMm : end.widthMm)) / 2 + (state.activeInsulated ? 22 : 0);
            let free = null, name = '';
            if (end.dir[2] > 0.9) {
                free = ceilingAbove(end.pt[2]) - end.pt[2];
                name = 'ceiling';
            } else if (isFlat(end.dir)) {
                const w = wallAhead(end);
                if (w) { free = w.near; name = 'wall'; }
            }
            if (free === null) return null;
            return { name, free: Math.round(free), length: Math.floor(free - WALL_GAP_MM - r - bendLeg(end)) };
        }

        function ductProps(end) {
            const p = { profile: end.profile || 'round' };
            if (!isRound(end)) {
                p.widthMm = end.widthMm;
                p.heightMm = end.heightMm;
                p.ductType = end.profile;
                if (isVert(end.dir)) p.profileAngleDeg = Math.round(end.widthDeg || 0);
            } else {
                p.ductType = end.dn <= 90 ? 'peflex' : 'spiro';
            }
            if (state.activeInsulated) p.insulated = true;
            return p;
        }

        function warnings(pipeId, partIds) {
            const pipes = PipeStore.getAll();
            const msgs = [];
            const hit = new Set();
            partIds.forEach(id => clashes(pipes, pipeId, id).forEach(n => hit.add(n)));
            if (hit.size > 0) msgs.push(`overlaps ${Array.from(hit).slice(0, 2).join(' and ')}`);
            const body = bodiesOf(pipes).filter(b => partIds.some(id => b.key === `${pipeId}|${id}`));
            // A bend, silencer or box cannot sit inside a wall; straight ducts and outside grilles do pass through,
            // and a slot diffuser box is meant to be built in
            const pipe = PipeStore.getById(pipeId);
            const inWall = (pipe.fittings || []).filter(f => partIds.includes(f.id) && f.type !== 'recup_wall_grille' && f.type !== 'recup_slot_diffuser').some(f => {
                const geom = PipeStore.computeFittingWorldGeom(f);
                return getWallsForZ(f.pos[2]).some(w => geom.branches.map(b => b.pts).concat(geom.boxes.filter(b => b.isMainBody).map(b => b.poly2D.concat([b.poly2D[0]]))).some(pts => pts.some((p, i) => {
                    const q = pts[i + 1] || p;
                    return [0, 0.25, 0.5, 0.75, 1].some(t => {
                        const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t;
                        return x > Math.min(w.x1, w.x2) && x < Math.max(w.x1, w.x2) && y > Math.min(w.y1, w.y2) && y < Math.max(w.y1, w.y2);
                    });
                })));
            });
            if (inWall) msgs.push('runs into a wall');
            const upInWall = pipe.segments.filter(g => partIds.includes(g.id) && Math.min(g.p1[2], g.p2[2]) < PipeStore.CONCRETE_Z_BOT && Math.max(g.p1[2], g.p2[2]) > PipeStore.CONCRETE_Z_TOP).some(g => {
                const r = g.diameterMm / 2 - 2;
                return getWallsForZ(PipeStore.CONCRETE_Z_TOP + 200).some(w => {
                    const x = Math.max(Math.min(w.x1, w.x2), Math.min(Math.max(w.x1, w.x2), g.p1[0]));
                    const y = Math.max(Math.min(w.y1, w.y2), Math.min(Math.max(w.y1, w.y2), g.p1[1]));
                    return Math.hypot(x - g.p1[0], y - g.p1[1]) < r;
                });
            });
            if (upInWall) msgs.push('comes up in a wall on the upper floor');
            const start = state.ductEndBefore;
            if (start) {
                const soffit = ceilingAbove(start.pt[2]);
                const flatTop = Math.max(...body.map(b => Math.max(...b.lines.map(l => {
                    const v = l.pts[l.pts.length - 1][2] - l.pts[0][2];
                    const upright = Math.hypot(l.pts[l.pts.length - 1][0] - l.pts[0][0], l.pts[l.pts.length - 1][1] - l.pts[0][1]) < 5 && Math.abs(v) > 5;
                    return Math.max(...l.pts.map(p => p[2])) + (upright ? 0 : l.r);
                }))));
                const isPlainDuct = partIds.length === 1 && PipeStore.getById(pipeId).segments.some(g => g.id === partIds[0]);
                if (flatTop > soffit + 1 && !(isPlainDuct && isVert(start.dir))) msgs.push(`goes ${Math.round(flatTop - soffit)} mm into the ceiling`);
            }
            return msgs;
        }

        /** Store parts, remember them for "Remove last", and move on to the next open end. */
        function commit(end, parts, nextOf, what) {
            state.ductEndBefore = end;
            const segIds = [], fitIds = [];
            let ok = true;
            PipeStore.beginBatch();
            try {
                parts.forEach(part => {
                    if (part.p1) {
                        const s = PipeStore.addSegment(end.pipeId, part);
                        if (s) segIds.push(s.id); else ok = false;
                    } else {
                        const f = PipeStore.addFitting(end.pipeId, part);
                        if (f) fitIds.push(f.fitting.id); else ok = false;
                    }
                });
            } finally {
                PipeStore.endBatch();
            }
            if (!ok) {
                showToast('This part could not be added');
                return false;
            }
            history.push({ pipeId: end.pipeId, segIds, fitIds, end });
            state.activeChain = null;
            const next = nextOf ? endAt(end.pipeId, nextOf.partId, nextOf.portId) : null;
            state.ductEnd = next;
            ui.reduceTo = null;
            const last = parts[parts.length - 1];
            if (last.p1) selectSegment(end.pipeId, last.id); else selectFitting(end.pipeId, last.id);
            const warn = warnings(end.pipeId, segIds.concat(fitIds));
            state.ductWarning = warn.length > 0 ? `${what} ${warn.join(' and ')}` : '';
            showToast(state.ductWarning ? `⚠️ ${state.ductWarning}` : `Added ${what}`);
            refresh();
            render2DPlan();
            render3D();
            return true;
        }

        function throughSlab(z1, z2) {
            return Math.min(z1, z2) < PipeStore.CONCRETE_Z_TOP && Math.max(z1, z2) > PipeStore.CONCRETE_Z_BOT;
        }

        function straightPart(end, length) {
            return Object.assign({
                id: nextUid('SEG'), system: end.system, p1: end.pt.map(Math.round), p2: along(end.pt, end.dir, length).map(Math.round),
                diameterMm: end.dn,
                kind: !isVert(end.dir) ? 'branch' : (throughSlab(end.pt[2], end.pt[2] + end.dir[2] * length) ? 'floor_penetration' : 'riser'),
                label: `${systemSpec(end.system).code} ${sizeLabel(end)} duct`
            }, ductProps(end));
        }

        function addStraight(length) {
            const end = currentEnd();
            const l = Math.round(Number(length));
            if (!end || !Number.isFinite(l) || l < 20 || l > 15000) {
                showToast('Enter a duct length between 20 and 15,000 mm');
                return false;
            }
            const seg = straightPart(end, l);
            return commit(end, [seg], { partId: seg.id, portId: 'p2' }, `${l} mm of ${sizeLabel(end)} duct`);
        }

        function addMated(end, m, what) {
            const id = nextUid('FIT');
            const outlet = mainOutlet(m, end);
            const label = `${PipeStore.getFittingSpec(m.fitting.type).name} ${sizeLabel(end)}`;
            return commit(end, [Object.assign({}, m.fitting, { id, label })], outlet ? { partId: id, portId: outlet.id } : null, what);
        }

        function addBend(target, angle, name) {
            const end = currentEnd();
            const m = end && bend(end, target, angle);
            if (!m) {
                showToast('A bend in that direction does not fit here');
                return false;
            }
            return addMated(end, m, `${angle}° bend ${name}`);
        }

        function addPart(type, opts, what) {
            const end = currentEnd();
            const m = end && mate(end, type, opts);
            if (!m) {
                showToast(`${what} does not fit on this ${end ? sizeLabel(end) : ''} end`);
                return false;
            }
            return addMated(end, m, what);
        }

        function addToFlat(widthMm, heightMm, yawDeg) {
            const end = currentEnd(), w = Math.round(Number(widthMm)), h = Math.round(Number(heightMm));
            if (!(w >= 60 && w <= 400 && h >= 40 && h <= 220)) {
                showToast('Use a width of 60 to 400 mm and a height of 40 to 220 mm');
                return false;
            }
            const opts = { profile: 'rect', widthMm: w, heightMm: h };
            if (end && isVert(end.dir)) opts.yawDeg = yawDeg || 0;
            const m = end && isRound(end) && mate(end, 'recup_oval_round', opts);
            if (!m) {
                showToast('The adapter needs a level or upright round duct end');
                return false;
            }
            const id = nextUid('FIT');
            return commit(end, [Object.assign({}, m.fitting, { id, label: `Adapter Ø${end.dn} to ${w}×${h}` })], { partId: id, portId: mainOutlet(m, end).id }, `adapter to ${w}×${h}`);
        }

        /**
         * Copy of `pipes` with the rectangular run that ends at `end` set to another size, or null when a part of it
         * would no longer meet its neighbour.
         */
        function resizeFlat(pipes, end, w, h) {
            const keyOf = (e) => `${e.pipeId}|${e.ownerId}`;
            const ends = allEnds(pipes), run = new Set([keyOf(end)]), queue = [keyOf(end)];
            while (queue.length > 0) {
                const cur = queue.pop();
                ends.filter(e => keyOf(e) === cur && !isRound(e)).forEach(e => ends.forEach(o => {
                    if (!isRound(o) && touches(e, o) && !run.has(keyOf(o))) { run.add(keyOf(o)); queue.push(keyOf(o)); }
                }));
            }
            const size = { widthMm: w, heightMm: h };
            const next = pipes.map(p => ({
                ...p,
                segments: (p.segments || []).map(g => (run.has(`${p.id}|${g.id}`) ? { ...g, ...size } : g)),
                fittings: (p.fittings || []).map(f => (run.has(`${p.id}|${f.id}`) ? { ...f, ...size } : f))
            }));
            const after = new Map(allEnds(next).map(e => [e.key, e]));
            const kept = ends.every(e => !run.has(keyOf(e)) || ends.every(o => !touches(e, o) || dist(after.get(e.key).pt, after.get(o.key).pt) <= JOIN_TOL_MM));
            return kept ? next : null;
        }

        /** Flat box 8×Ø75 with a 200×90 inlet; brings its own adapter on a round end. */
        function addFlatBox() {
            let end = currentEnd();
            const type = 'recup_manifold_flat', W = 200, H = 90;
            if (!end) return false;
            const named = (m) => Object.assign({}, m.fitting, { id: nextUid('FIT'), label: 'Flat box 8×Ø75, inlet 200×90' });
            if (isRound(end)) {
                const opts = { profile: 'rect', widthMm: W, heightMm: H };
                if (isVert(end.dir)) opts.yawDeg = ui.rectYaw;
                const a = mate(end, 'recup_oval_round', opts);
                const o = a && mainOutlet(a, end);
                const m = o && mate(Object.assign({}, end, o, { system: end.system, widthDeg: normDeg(a.fitting.yawDeg + 90) % 180 }), type, {});
                if (!m) {
                    showToast('The flat box needs a level or upright duct end');
                    return false;
                }
                return commit(end, [Object.assign({}, a.fitting, { id: nextUid('FIT'), label: `Adapter Ø${end.dn} to ${W}×${H}` }), named(m)], null, 'adapter and flat box 8×75');
            }
            if (end.profile === 'rect' && end.widthMm === W && end.heightMm === H) {
                const m = mate(end, type, {});
                return m ? commit(end, [named(m)], null, 'flat box 8×75') : false;
            }
            const was = sizeLabel(end);
            const next = end.profile === 'rect' ? resizeFlat(PipeStore.getAll(), end, W, H) : null;
            if (!next) {
                showToast(`The box has a 200×90 inlet and this duct is ${was}. Change back to round first, then add the box.`);
                return false;
            }
            PipeStore.beginBatch();
            try {
                PipeStore.saveAll(next);
                end = openEnds(PipeStore.getAll()).find(e => e.key === end.key);
                const m = end && mate(end, type, {});
                return m ? commit(end, [named(m)], null, `flat box 8×75; the duct is now ${W}×${H} instead of ${was}`) : false;
            } finally {
                PipeStore.endBatch();
            }
        }

        function addToRound(dn) {
            const end = currentEnd();
            const m = end && !isRound(end) && mate(end, 'recup_oval_round', { roundDn: Number(dn) });
            if (!m) {
                showToast('The adapter does not fit here');
                return false;
            }
            const id = nextUid('FIT');
            return commit(end, [Object.assign({}, m.fitting, { id, label: `Adapter ${sizeLabel(end)} to Ø${dn}` })], { partId: id, portId: mainOutlet(m, end).id }, `adapter to Ø${dn}`);
        }

        function shapeSection(end) {
            const box = createEl('div');
            box.id = 'duct-shape-section';
            const area = (mm2) => `${Math.round(mm2 / 100)} cm²`;
            const level = isFlat(end.dir), upright = isVert(end.dir);
            if (isRound(end)) {
                box.appendChild(createEl('div', 'meta-tag', 'CHANGE TO RECTANGULAR: WIDTH × HEIGHT (MM)'));
                const inputs = [['rectW', 'Width in mm', 60, 400], ['rectH', 'Height in mm', 40, 220]].map(([key, name, min, max]) => {
                    const inp = createEl('input', 'form-input mono');
                    inp.type = 'number';
                    inp.min = String(min);
                    inp.max = String(max);
                    inp.value = String(ui[key]);
                    inp.setAttribute('aria-label', name);
                    inp.addEventListener('keydown', ev => ev.stopPropagation());
                    inp.addEventListener('input', () => { ui[key] = Number(inp.value); hint(); });
                    return inp;
                });
                box.appendChild(row('btn-grid-3', inputs.concat([
                    button('➕ Adapter', 'Adds a round-to-rectangular adapter; the next parts are rectangular', () => addToFlat(ui.rectW, ui.rectH, ui.rectYaw), 'emerald', !level && !upright)
                ])));
                box.appendChild(row('btn-grid-4', [[200, 90], [200, 100], [250, 150], [300, 150]].map(([w, h]) =>
                    button(`${w}×${h}`, '', () => { ui.rectW = w; ui.rectH = h; refresh(); }, ui.rectW === w && ui.rectH === h ? 'active' : ''))));
                if (upright) {
                    box.appendChild(row('btn-grid-2', [[0, 'Wide side N–S'], [90, 'Wide side E–W']].map(([deg, txt]) =>
                        button(txt, '', () => { ui.rectYaw = deg; refresh(); }, ui.rectYaw === deg ? 'active' : ''))));
                }
                const note = createEl('div', 'small-hint');
                const hint = () => {
                    const a = Math.PI * end.dn * end.dn / 4, b = ui.rectW * ui.rectH;
                    note.textContent = `Ø${end.dn} has ${area(a)}, ${ui.rectW}×${ui.rectH} has ${area(b)}${b < a * 0.9 ? ': narrower, the air runs faster' : ''}.`;
                };
                hint();
                box.appendChild(note);
            } else {
                const sizes = (systemSpec(end.system).diameters || []);
                const same = Math.sqrt(4 * end.widthMm * end.heightMm / Math.PI);
                const pick = sizes.includes(ui.roundDn) ? ui.roundDn : sizes.slice().sort((a, b) => Math.abs(a - same) - Math.abs(b - same))[0];
                box.appendChild(createEl('div', 'meta-tag', 'CHANGE BACK TO ROUND'));
                const sel = createEl('select', 'form-select');
                sel.setAttribute('aria-label', 'Round duct size');
                sizes.forEach(d => {
                    const o = createEl('option', '', `Ø${d}`);
                    o.value = String(d);
                    o.selected = d === pick;
                    sel.appendChild(o);
                });
                sel.addEventListener('change', () => { ui.roundDn = Number(sel.value); });
                box.appendChild(row('btn-grid-2', [sel, button('➕ Adapter', 'Adds a rectangular-to-round adapter', () => addToRound(Number(sel.value)), 'emerald')]));
                box.appendChild(createEl('div', 'small-hint', 'Splits, silencers, dampers and boxes need a round duct: change back first.'));
            }
            const rightSize = end.widthMm === 200 && end.heightMm === 90;
            box.appendChild(createEl('div', 'meta-tag', 'FLAT BOX 8×75, INLET 200×90 (ROZDZIELACZ PŁASKI)'));
            box.appendChild(button('➕ Flat box 8×75', isRound(end) ? 'Adds the adapter and the box' : 'Adds the box', addFlatBox, 'emerald', !level && !upright));
            if (isRound(end)) box.appendChild(createEl('div', 'small-hint', `Comes with an adapter from Ø${end.dn} to 200×90.`));
            else if (!rightSize) box.appendChild(createEl('div', 'small-hint', `This duct is ${sizeLabel(end)}; adding the box changes it to 200×90.`));
            Array.from(box.children).forEach(c => { c.style.marginTop = '4px'; });
            return box;
        }

        /** Split towards `target`, and how much straight duct has to come first when the branch should run under the ceiling. */
        function planSplit(end, target, branchDn, underCeiling) {
            const m = split(end, target, branchDn);
            if (!m) return null;
            if (!underCeiling || end.dir[2] < 0.9) return { m, lead: 0 };
            const lead = Math.round(underCeilingZ(end.pt[2], branchDn, state.activeInsulated) - m.fitting.pos[2]);
            if (lead < 0) return null;
            return { m, lead: lead < 20 ? 0 : lead };
        }

        function addSplit(target, name, branchDn, underCeiling) {
            const end = currentEnd();
            const plan = end && planSplit(end, target, branchDn, underCeiling);
            if (!plan) {
                showToast('A split in that direction does not fit here');
                return false;
            }
            const what = `split with a Ø${branchDn} branch ${name}`;
            const id = nextUid('FIT');
            const label = `Split Ø${end.dn} + 90° Ø${branchDn}`;
            if (plan.lead === 0) {
                return commit(end, [Object.assign({}, plan.m.fitting, { id, label })], { partId: id, portId: mainOutlet(plan.m, end).id }, what);
            }
            const seg = straightPart(end, plan.lead);
            const m = split(Object.assign({}, end, { pt: seg.p2.slice() }), target, branchDn);
            return commit(end, [seg, Object.assign({}, m.fitting, { id, label })], { partId: id, portId: mainOutlet(m, end).id }, `${plan.lead} mm of duct and a ${what}`);
        }

        /** Length from an upward end below the upper floor to the top of the concrete slab, or 0. */
        function lengthToUpperFloor(end) {
            const l = Math.round(PipeStore.CONCRETE_Z_TOP - end.pt[2]);
            return end.dir[2] > 0.9 && end.pt[2] > 0 && l >= 20 ? l : 0;
        }

        /** Duct length that puts the front of a slot diffuser on the far face of the wall ahead, or null. */
        function slotLead(end, m) {
            const wall = wallAhead(end);
            if (!wall) return null;
            const lead = Math.round(wall.far - dot(sub(m.fitting.pos, end.pt), end.dir));
            return lead >= 20 || lead === 0 ? lead : null;
        }

        function addSlotDiffuser(inlet, yawDeg, throughWall) {
            const end = currentEnd();
            let m = end && slotDiffuser(end, inlet, yawDeg);
            if (!m) {
                showToast('The slot diffuser needs a Ø75 duct end');
                return false;
            }
            const lead = throughWall ? slotLead(end, m) : 0;
            if (lead === null) {
                showToast('There is no wall ahead with enough room for the box');
                return false;
            }
            const parts = [];
            if (lead > 0) {
                const seg = straightPart(end, lead);
                parts.push(seg);
                m = slotDiffuser(Object.assign({}, end, { pt: seg.p2.slice() }), inlet, yawDeg);
            }
            parts.push(Object.assign({}, m.fitting, { id: nextUid('FIT'), label: 'Slot diffuser 4×Ø75' }));
            return commit(end, parts, null, `${lead > 0 ? `${lead} mm of duct and a ` : ''}slot diffuser, 3 inlets still open`);
        }

        function addGrille() {
            const end = currentEnd();
            if (!end) return false;
            const probe = mate(end, 'recup_wall_grille', {});
            if (!probe) {
                showToast('An outside grille needs a level duct of at least Ø125');
                return false;
            }
            const wall = wallAhead(end);
            const sleeve = dot(sub(probe.fitting.pos, end.pt), end.dir);
            const lead = wall ? Math.round(wall.far - sleeve) : 0;
            if (!wall || lead < 20) return addMated(end, probe, 'outside grille');
            const seg = straightPart(end, lead);
            const m = mate(Object.assign({}, end, { pt: seg.p2.slice() }), 'recup_wall_grille', {});
            const id = nextUid('FIT');
            return commit(end, [seg, Object.assign({}, m.fitting, { id, label: `Outside grille ${sizeLabel(end)}` })], null, `${lead} mm of duct and a grille on the far side of the wall`);
        }

        function removeLast() {
            const last = history.pop();
            if (!last) return;
            PipeStore.beginBatch();
            try {
                last.segIds.forEach(id => PipeStore.deleteSegment(last.pipeId, id));
                last.fitIds.forEach(id => PipeStore.deleteFitting(last.pipeId, id));
            } finally {
                PipeStore.endBatch();
            }
            state.ductWarning = '';
            state.ductEnd = openEnds(PipeStore.getAll()).find(e => e.key === last.end.key) || null;
            refresh();
            render2DPlan();
            render3D();
            showToast('Removed the last part');
        }

        function insertIntoDuct(pipeId, segId, type, opts, what) {
            const pipe = PipeStore.getById(pipeId);
            const seg = pipe && pipe.segments.find(g => g.id === segId);
            if (!seg) return false;
            const res = insertInline(seg, type, opts, { fitting: nextUid('FIT'), segment: nextUid('SEG') });
            if (res.error) {
                showToast(res.error);
                return false;
            }
            PipeStore.updatePipe(pipeId, {
                segments: pipe.segments.flatMap(g => (g.id === segId ? res.segments : [g])),
                fittings: (pipe.fittings || []).concat([Object.assign(res.fitting, { label: `${PipeStore.getFittingSpec(type).name} Ø${seg.diameterMm}` })])
            });
            selectFitting(pipeId, res.fitting.id);
            state.ductEndBefore = null;
            const warn = warnings(pipeId, [res.fitting.id]);
            state.ductWarning = warn.length > 0 ? `${what} ${warn.join(' and ')}` : '';
            if (type === 'recup_split_90') {
                const branch = endAt(pipeId, res.fitting.id, 'branch');
                if (branch) setEnd(branch);
            }
            refresh();
            showToast(state.ductWarning ? `⚠️ ${state.ductWarning}` : `Inserted ${what} into the duct`);
            return true;
        }

        /** Route tool: from an upright end towards a clicked point, with a real bend instead of a sharp corner. */
        function routeFromUprightEnd(chain, x, y) {
            const end = openEnds(PipeStore.getAll()).find(e => dist(e.pt, chain.pt) <= JOIN_TOL_MM && isVert(e.dir));
            if (!end || !isRound(end)) return null;
            const dx = x - end.pt[0], dy = y - end.pt[1], run = Math.hypot(dx, dy);
            if (run < 1) return null;
            const m = bend(end, [dx / run, dy / run, 0], 90);
            if (!m) return null;
            const out = m.outlets[0];
            const rest = run - Math.hypot(out.pt[0] - end.pt[0], out.pt[1] - end.pt[1]);
            const id = nextUid('FIT');
            const parts = [Object.assign({}, m.fitting, { id, label: `90° bend ${sizeLabel(end)}` })];
            let next = { partId: id, portId: out.id };
            if (rest >= 20) {
                const seg = straightPart(Object.assign({}, end, { pt: out.pt, dir: out.dir }), rest);
                parts.push(seg);
                next = { partId: seg.id, portId: 'p2' };
            }
            return commit(end, parts, next, '90° bend and duct') ? state.ductEnd : null;
        }

        // ---- rendering ----------------------------------------------------------------------------------------
        function button(label, title, onClick, cls, disabled) {
            const b = createEl('button', `ctrl-btn${cls ? ` ${cls}` : ''}`, label);
            b.type = 'button';
            if (title) b.title = title;
            b.disabled = !!disabled;
            if (disabled) b.style.opacity = '0.4';
            b.addEventListener('click', onClick);
            return b;
        }

        function row(cls, children) {
            const g = createEl('div', cls);
            children.forEach(c => g.appendChild(c));
            return g;
        }

        /** Flexible Ø75/Ø90 ducts from a distribution box to diffusers, all at once. */
        function connectDiffusers(manifoldId, diffuserIds) {
            const pipes = PipeStore.getAll();
            const box = pipes.flatMap(p => p.fittings || []).find(f => f.id === manifoldId);
            const z = box ? box.pos[2] : 0;
            const res = root().FlexDucts.plan(pipes, manifoldId, diffuserIds, { walls: getWallsForZ(z), slab: getSlabForZ(z), turn: ui.flexTurn });
            if (res.error) {
                showToast(res.error);
                return false;
            }
            const segs = res.segments.map(g => Object.assign({ id: nextUid('SEG') }, g));
            const before = pipes.map(p => ({
                ...p,
                segments: (p.segments || []).filter(g => !res.remove.has(`${p.id}|${g.id}`)).concat(p.id === res.pipeId ? segs : []),
                fittings: (p.fittings || []).filter(f => !res.remove.has(`${p.id}|${f.id}`)).map(f => (f.id in res.turn ? { ...f, yawDeg: res.turn[f.id] } : f))
            })).filter(p => p.segments.length + p.fittings.length > 0);
            PipeStore.saveAll(before);
            state.activeChain = null;
            state.ductEnd = null;
            state.ductEndBefore = null;
            const now = PipeStore.getAll(), hit = new Set();
            segs.forEach(g => clashes(now, res.pipeId, g.id).forEach(n => hit.add(n)));
            const msgs = [];
            if (hit.size > 0) msgs.push(`overlap ${Array.from(hit).slice(0, 2).join(' and ')}`);
            if (res.minBendMm < root().FlexDucts.MIN_BEND - 1) msgs.push(`have a bend of only ${res.minBendMm} mm radius`);
            const z0 = segs[0].p1[2], r = segs[0].diameterMm / 2;
            if (z0 - r < PipeStore.CONCRETE_Z_TOP - 1 && z0 + r > PipeStore.CONCRETE_Z_BOT + 1) msgs.push(`run inside the concrete slab (z ${Math.round(z0)}), check the height of the manifold`);
            state.ductWarning = msgs.length > 0 ? `The flexible ducts ${msgs.join(' and ')}` : '';
            ui.flexNote = `${segs.length} flexible ducts, ${(res.lengthMm / 1000).toFixed(1)} m in total, tightest bend ${res.minBendMm} mm${res.walls.length > 0 ? `. They cross ${res.walls.length} wall${res.walls.length > 1 ? 's' : ''} outside a doorway` : ''}`;
            selectSegment(res.pipeId, segs[0].id);
            showToast(state.ductWarning ? `⚠️ ${state.ductWarning}` : ui.flexNote);
            refresh();
            render2DPlan();
            render3D();
            return true;
        }

        function flexSection(pipes) {
            const list = root().FlexDucts.options(pipes);
            if (list.length === 0) return null;
            const box = createEl('div');
            box.id = 'flex-ducts-section';
            box.appendChild(createEl('div', 'meta-tag', 'FLEXIBLE DUCTS: MANIFOLD TO DIFFUSERS'));
            list.forEach(m => {
                const name = `${m.fit.type === 'recup_manifold' ? `Manifold ${m.outlets}×Ø${m.dn}` : PipeStore.getFittingSpec(m.fit.type).name} (${systemSpec(m.fit.system).code})`;
                if (m.diffusers.length === 0) {
                    box.appendChild(createEl('div', 'small-hint', `${name}: no Ø${m.dn} anemostat or diffuser with the same air stream on this floor yet.`));
                    return;
                }
                box.appendChild(createEl('div', 'small-hint', name));
                let free = m.outlets;
                const boxes = m.diffusers.map(d => {
                    const key = `${m.fit.id}|${d.fit.id}`;
                    const fits = d.inlets <= free;
                    if (fits) free -= d.inlets;
                    const lbl = createEl('label', 'checkbox-row'), left = createEl('span', 'checkbox-left'), cb = createEl('input');
                    cb.type = 'checkbox';
                    cb.checked = ui.flexPick.has(key) ? ui.flexPick.get(key) : fits;
                    cb.addEventListener('change', () => { ui.flexPick.set(key, cb.checked); refresh(); });
                    left.appendChild(cb);
                    left.appendChild(createEl('span', '', `${PipeStore.getFittingSpec(d.fit.type).name}, ${(d.away / 1000).toFixed(1)} m away, z ${Math.round(d.z)}`));
                    lbl.appendChild(left);
                    box.appendChild(lbl);
                    return { d, cb };
                });
                const picked = boxes.filter(b => b.cb.checked).map(b => b.d);
                if (picked.some(d => d.fit.mount)) {
                    const lbl = createEl('label', 'checkbox-row'), left = createEl('span', 'checkbox-left'), cb = createEl('input');
                    cb.type = 'checkbox';
                    cb.checked = ui.flexTurn;
                    cb.addEventListener('change', () => { ui.flexTurn = cb.checked; });
                    left.appendChild(cb);
                    left.appendChild(createEl('span', '', 'Turn anemostats to face the ducts'));
                    lbl.appendChild(left);
                    box.appendChild(lbl);
                }
                const need = picked.reduce((s, d) => s + d.inlets, 0);
                box.appendChild(button(need > m.outlets ? `${need} ducts needed, ${m.outlets} outlets` : `Connect ${need}×Ø${m.dn}`,
                    'Lays all ducts at once and replaces the ones already drawn between them. Undo brings those back.',
                    () => connectDiffusers(m.fit.id, picked.map(d => d.fit.id)), 'emerald', need === 0 || need > m.outlets));
            });
            if (ui.flexNote) box.appendChild(createEl('div', 'small-hint', ui.flexNote));
            Array.from(box.children).forEach(c => { c.style.marginTop = '4px'; });
            return box;
        }

        /** Ceiling anemostats: place them in the plan, then connect them under "Flexible ducts". */
        function anemostatSection(end) {
            const box = createEl('div');
            box.id = 'anemostat-section';
            const mount = state.anemostatMount || 'ceiling';
            box.appendChild(createEl('div', 'meta-tag', 'CEILING ANEMOSTAT Ø125'));
            box.appendChild(row('btn-grid-2', [['ceiling', 'Under the ceiling'], ['floor', 'On the slab, for the room below']].map(([m, txt]) =>
                button(txt, m === 'floor' ? 'The box lies in the upper floor, the anemostat shows in the ceiling below' : 'Box and anemostat under the ceiling of this floor, 100 mm in total',
                    () => { state.anemostatMount = m; refresh(); }, mount === m ? 'active' : ''))));
            box.appendChild(row('btn-grid-2', [2, 3].map(n =>
                button(`Place ${n}×75`, 'Then click in the plan; click again for more', () => pickEquipment(`recup_anemostat_${n}`), 'emerald'))));
            if (end && isRound(end) && end.dn === 75 && isFlat(end.dir)) {
                box.appendChild(row('btn-grid-2', [2, 3].map(n =>
                    button(`${n}×75 on this duct`, 'Joins its first inlet to the picked duct end', () => addPart(`recup_anemostat_${n}`, { mount }, `anemostat ${n}×75`)))));
            }
            box.appendChild(createEl('div', 'small-hint', 'Place them in the plan, then press "Connect" under Flexible ducts.'));
            Array.from(box.children).forEach(c => { c.style.marginTop = '4px'; });
            return box;
        }

        /** Always shown, so the part can be found before a duct end is picked. */
        function slotSection(end) {
            const box = createEl('div');
            box.id = 'slot-diffuser-section';
            box.appendChild(createEl('div', 'meta-tag', 'SLOT DIFFUSER 4×75 (NAWIEWNIK SZCZELINOWY)'));
            const fits = end && isRound(end) && end.dn === 75 && (isFlat(end.dir) || isVert(end.dir));
            if (!fits) {
                box.appendChild(createEl('div', 'small-hint', end
                    ? `It takes Ø75 ducts and this end is ${sizeLabel(end)}. Add a manifold with Ø75 outlets first, or place it on a wall.`
                    : 'Pick the end of a Ø75 duct to put it there, or place it on a wall.'));
            } else {
                const upright = isVert(end.dir);
                const yaw = upright ? ui.slotYaw : 0;
                const first = slotDiffuser(end, 1, yaw);
                const canWall = !upright && first && slotLead(end, first) !== null;
                box.appendChild(createEl('div', 'small-hint', 'Put it on this duct. Which of its four inlets?'));
                box.appendChild(row('btn-grid-4', [1, 2, 3, 4].map(n => {
                    const m = slotDiffuser(end, n, yaw);
                    const off = m && sub(m.fitting.pos, end.pt), side = off && sub(off, end.dir.map(v => v * dot(off, end.dir)));
                    return button(String(n), side ? `Box ${Math.round(Math.hypot(side[0], side[1]))} mm off centre to ${directionName(side.map(v => v / (Math.hypot(side[0], side[1]) || 1)))}` : '',
                        () => addSlotDiffuser(n, yaw, canWall && ui.slotThroughWall), 'emerald', !m);
                })));
                if (upright) {
                    box.appendChild(row('btn-grid-2', [[0, 'Long side N–S'], [90, 'Long side E–W']].map(([deg, txt]) =>
                        button(txt, '', () => { ui.slotYaw = deg; refresh(); }, ui.slotYaw === deg ? 'active' : ''))));
                } else if (canWall) {
                    const lbl = createEl('label', 'checkbox-row');
                    const left = createEl('span', 'checkbox-left');
                    const cb = createEl('input');
                    cb.type = 'checkbox';
                    cb.checked = ui.slotThroughWall;
                    cb.addEventListener('change', () => { ui.slotThroughWall = cb.checked; });
                    left.appendChild(cb);
                    left.appendChild(createEl('span', '', 'Front on the far side of the wall ahead'));
                    lbl.appendChild(left);
                    box.appendChild(lbl);
                }
            }
            box.appendChild(button('Place on a wall', 'Then click a wall in the plan', () => pickEquipment('recup_slot_diffuser')));
            Array.from(box.children).forEach(c => { c.style.marginTop = '4px'; });
            return box;
        }

        function refresh() {
            panel.replaceChildren();
            const visible = state.activeTrade === 'recuperation';
            panel.classList.toggle('trade-hidden', !visible);
            if (!visible) return;
            const pipes = PipeStore.getAll();
            dropRemovedParts(pipes);
            const ends = openEnds(pipes);
            const end = currentEnd();
            panel.appendChild(createEl('div', 'meta-tag', 'BUILD DUCTS: PICK A STUB, THEN ADD PARTS'));

            const units = pipes.flatMap(p => (p.fittings || []).filter(f => f.type === 'recup_unit').map(f => ({ pipe: p, fit: f })));
            if (units.length === 0) {
                panel.appendChild(createEl('div', 'small-hint', 'Place a recuperator first, or click the end of any duct.'));
            }
            units.forEach(({ pipe, fit }) => {
                const model = PipeStore.getRecuperatorModel(fit.deviceModelId);
                panel.appendChild(createEl('div', 'small-hint', model ? model.name : 'Recuperator'));
                const ports = allEnds([pipe]).filter(e => e.fittingId === fit.id);
                panel.appendChild(row('btn-grid-3', ports.map(p => {
                    const free = ends.find(e => e.key === p.key);
                    const isCur = end && end.key === p.key;
                    return button(`${free ? '' : '✓ '}${p.label} Ø${p.dn}`, free ? `Start a duct on ${p.label}` : `${p.label} already has a duct`,
                        () => { setToolMode('select'); setEnd(free); }, `sys-${p.system}${isCur ? ' active' : ''}`, !free);
                })));
            });

            const others = ends.filter(e => !e.isDevicePort);
            if (others.length > 0) {
                const sel = createEl('select', 'form-select');
                sel.setAttribute('aria-label', 'Continue from another open end');
                const first = createEl('option', '', `Other open ends (${others.length})…`);
                first.value = '';
                sel.appendChild(first);
                others.forEach(e => {
                    const o = createEl('option', '', `${systemSpec(e.system).code} ${sizeLabel(e)} ${directionName(e.dir)}: ${e.label}, z ${Math.round(e.pt[2])}`);
                    o.value = e.key;
                    if (end && end.key === e.key) o.selected = true;
                    sel.appendChild(o);
                });
                sel.addEventListener('change', () => setEnd(others.find(e => e.key === sel.value) || null));
                panel.appendChild(sel);
            }
            const flex = flexSection(pipes);
            if (flex) panel.appendChild(flex);
            const splitEnds = others.filter(e => SPLITS.has(e.fittingType));
            if (splitEnds.length > 0) {
                panel.appendChild(createEl('div', 'meta-tag', 'OPEN ENDS OF SPLITS'));
                panel.appendChild(row('btn-grid-3', splitEnds.map(e => {
                    const way = directionName(e.dir);
                    return button(`${systemSpec(e.system).code} ${ARROWS[way] || compass(e.dir) || way} ${sizeLabel(e)}`, `Continue from here, z ${Math.round(e.pt[2])} mm`,
                        () => setEnd(e), `sys-${e.system}${end && end.key === e.key ? ' active' : ''}`);
                })));
            }
            if (state.ductWarning) {
                const w = createEl('div', 'clearance-box warn', `⚠️ ${state.ductWarning}`);
                panel.appendChild(w);
            }
            if (!end) {
                panel.appendChild(createEl('div', 'small-hint', 'No end selected.'));
                panel.appendChild(anemostatSection(null));
                panel.appendChild(slotSection(null));
                if (history.length > 0) panel.appendChild(button('↶ Remove last part', '', removeLast, 'danger'));
                return;
            }

            const surf = lengthToSurface(end);
            const info = `${systemSpec(end.system).code} ${sizeLabel(end)}, pointing ${directionName(end.dir)}, z ${Math.round(end.pt[2])} mm${surf ? `. ${surf.free} mm to the ${surf.name}` : ''}`;
            panel.appendChild(createEl('div', 'clearance-box ok', info));

            // Straight duct
            const len = createEl('input', 'form-input mono');
            len.type = 'number';
            len.min = '20';
            len.max = '15000';
            len.value = String(ui.length);
            len.setAttribute('aria-label', 'Duct length in mm');
            len.addEventListener('change', () => { ui.length = Math.round(Number(len.value)) || 500; });
            len.addEventListener('keydown', ev => {
                ev.stopPropagation();
                if (ev.key === 'Enter') { ui.length = Math.round(Number(len.value)) || 500; addStraight(ui.length); }
            });
            panel.appendChild(createEl('div', 'meta-tag', 'STRAIGHT DUCT (MM)'));
            panel.appendChild(row('btn-grid-3', [
                len,
                button('➕ Add', 'Add a straight duct of this length', () => { ui.length = Math.round(Number(len.value)) || 500; addStraight(ui.length); }, 'emerald'),
                button(surf ? `To ${surf.name}${surf.length >= 20 ? ` ${surf.length}` : ''}` : 'To wall',
                    surf ? `Stops so that a 90° bend fits just before the ${surf.name}` : 'No wall or ceiling ahead',
                    () => addStraight(surf.length), '', !surf || surf.length < 20)
            ]));

            const upLen = lengthToUpperFloor(end);
            if (upLen > 0) {
                panel.appendChild(button(`⬆ Through the slab to the upper floor (${upLen})`, 'Straight up, ends level with the concrete upstairs, z 3160 mm', () => addStraight(upLen)));
            }

            panel.appendChild(shapeSection(end));
            panel.appendChild(anemostatSection(end));
            panel.appendChild(slotSection(end));

            // Split: one duct straight on, one at 90°
            if (isRound(end)) {
                panel.appendChild(createEl('div', 'meta-tag', 'SPLIT: STRAIGHT ON + 90° BRANCH TO'));
                const sizes = (systemSpec(end.system).diameters || []).filter(d => d <= end.dn);
                const branchDn = sizes.includes(ui.splitDn) ? ui.splitDn : end.dn;
                const up = end.dir[2] > 0.9;
                const ways = isVert(end.dir) ? ['north', 'south', 'west', 'east'].map(k => DIRECTIONS[k]) : (isFlat(end.dir) ? [turned(end, 90), turned(end, -90), DIRECTIONS.up, DIRECTIONS.down] : []);
                panel.appendChild(row('btn-grid-2', ways.map(t => {
                    const way = directionName(t), name = ARROWS[way] ? way : (compass(t) || way);
                    const plan = planSplit(end, t, branchDn, up && ui.splitAtCeiling);
                    return button(ARROWS[way] || name, plan && plan.lead > 0 ? `Adds ${plan.lead} mm of duct first` : `Branch to ${name}`,
                        () => addSplit(t, name, branchDn, up && ui.splitAtCeiling), '', !plan);
                })));
                const sel = createEl('select', 'form-select');
                sel.setAttribute('aria-label', 'Size of the side branch');
                sizes.forEach(d => {
                    const o = createEl('option', '', `Branch Ø${d}`);
                    o.value = String(d);
                    o.selected = d === branchDn;
                    sel.appendChild(o);
                });
                sel.addEventListener('change', () => { ui.splitDn = Number(sel.value); refresh(); });
                panel.appendChild(sel);
                if (up) {
                    const lbl = createEl('label', 'checkbox-row');
                    const left = createEl('span', 'checkbox-left');
                    const cb = createEl('input');
                    cb.type = 'checkbox';
                    cb.checked = ui.splitAtCeiling;
                    cb.addEventListener('change', () => { ui.splitAtCeiling = cb.checked; refresh(); });
                    left.appendChild(cb);
                    left.appendChild(createEl('span', '', 'Branch runs just under the ceiling'));
                    lbl.appendChild(left);
                    panel.appendChild(lbl);
                }
            }

            // Bends
            panel.appendChild(createEl('div', 'meta-tag', 'BEND 90°'));
            panel.appendChild(row('btn-grid-3', Object.keys(DIRECTIONS).map(k =>
                button(ARROWS[k], `Turn ${k}`, () => addBend(DIRECTIONS[k], 90, k), '', !bend(end, DIRECTIONS[k], 90)))));
            if (isFlat(end.dir) && isRound(end)) {
                panel.appendChild(row('btn-grid-2', [[45, 'one way'], [-45, 'the other way']].map(([deg, txt]) => {
                    const t = turned(end, deg);
                    return button(`45° to ${compass(t) || directionName(t)}`, `Turn 45° ${txt}`, () => addBend(t, 45, `to ${compass(t) || directionName(t)}`), '', !bend(end, t, 45));
                })));
            }

            // Parts
            panel.appendChild(createEl('div', 'meta-tag', 'PARTS'));
            const silType = isVert(end.dir) ? 'recup_silencer_v' : 'recup_silencer_h';
            const round = isRound(end);
            const parts = [
                button('🔇 Silencer 600', 'Acoustic silencer, 600 mm body', () => addPart(silType, { silencerLengthMm: 600 }, '600 mm silencer'), '', !round),
                button('🔇 Silencer 900', 'Acoustic silencer, 900 mm body', () => addPart(silType, { silencerLengthMm: 900 }, '900 mm silencer'), '', !round),
                button('Damper', 'Balancing or shut-off damper', () => addPart('recup_damper', {}, 'damper'), '', !round),
                button('Y-splitter', 'Splits into two ducts', () => addPart('recup_wye_y', {}, 'Y-splitter'), '', !round),
                button(`Manifold ${state.manifoldBranchCount || 8}×Ø${state.manifoldBranchDn || 75}`, 'Distribution box; outlet count and size are set under Equipment',
                    () => addPart('recup_manifold', { branchCount: state.manifoldBranchCount || 8, branchDn: state.manifoldBranchDn || 75, boxRows: state.manifoldBoxRows || 1 }, 'manifold'), '', !round || end.dn < 125),
                button('Outside grille', 'Runs through the wall ahead and ends with a grille outside', addGrille, '', !round || end.dn < 125 || !isFlat(end.dir)),
                button('Ceiling diffuser', 'Needs a level Ø75 or Ø90 duct', () => addPart('recup_anemostat_1', {}, 'ceiling diffuser'), '', !round || end.dn > 90 || !isFlat(end.dir)),
                button('Wall diffuser', 'Needs a level Ø75 or Ø90 duct', () => addPart('recup_wall_diffuser', {}, 'wall diffuser'), '', !round || end.dn > 90 || !isFlat(end.dir))
            ];
            panel.appendChild(row('btn-grid-3', parts));

            // Change of size
            if (round) {
                const sizes = (systemSpec(end.system).diameters || []).filter(d => d !== end.dn);
                const sel = createEl('select', 'form-select');
                sel.setAttribute('aria-label', 'New duct size');
                const pick = sizes.includes(ui.reduceTo) ? ui.reduceTo : (sizes.filter(d => d < end.dn).pop() || sizes[0]);
                ui.reduceTo = pick;
                sizes.forEach(d => {
                    const o = createEl('option', '', `Ø${d}`);
                    o.value = String(d);
                    o.selected = d === pick;
                    sel.appendChild(o);
                });
                sel.addEventListener('change', () => { ui.reduceTo = Number(sel.value); });
                panel.appendChild(row('btn-grid-2', [
                    sel,
                    button('Change size', 'Adds a reducer from the current size to the chosen one', () => {
                        const to = Number(sel.value);
                        addPart('reducer', { secondaryDiameterMm: to }, `reducer Ø${end.dn} to Ø${to}`);
                    })
                ]));
            }
            panel.appendChild(row('btn-grid-2', [
                button('↶ Remove last part', '', removeLast, 'danger', history.length === 0),
                button('✓ Done', 'Stop building here', () => { state.ductWarning = ''; setEnd(null); })
            ]));
        }

        function compass(v) {
            const ns = v[1] < -0.3 ? 'N' : (v[1] > 0.3 ? 'S' : ''), we = v[0] > 0.3 ? 'W' : (v[0] < -0.3 ? 'E' : '');
            return ns + we;
        }

        return { panel, refresh, setEnd, endAt, insertIntoDuct, routeFromUprightEnd, addStraight, addBend, addPart, addSplit, addSlotDiffuser, connectDiffusers, addToFlat, addToRound, addFlatBox, addGrille, removeLast };
    }

    return {
        DIRECTIONS, TURNABLE, allEnds, openEnds, connectedParts, moveWithDucts, mate, mateCandidates, mainOutlet, bend, bendLeg, split, slotDiffuser, turned,
        insertInline, clashes, bodiesOf, directionName, createPanel
    };
}));
