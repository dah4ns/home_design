/**
 * flex-ducts.js
 * Routes flexible PE-FLEX ducts from the outlets of a distribution box (manifold) to diffusers, one bundle per diffuser.
 *
 * Each bundle runs level at the height of the box outlets. It goes through door openings where it can, stays on the slab,
 * keeps clear of other pipes at the same height, and rises next to the diffuser when that sits higher or lower.
 * Every duct is one segment with a `flexPath` (corner points with bend radii, see PipeStore.flexCurve).
 *
 * Geometry only, no DOM.
 */
(function (root, factory) {
    if (typeof module === 'object' && typeof module.exports === 'object') {
        module.exports = factory(require('./pipe-store.js'), require('./duct-builder.js'));
    } else {
        root.FlexDucts = factory(root.PipeStore, root.DuctBuilder);
    }
}(typeof self !== 'undefined' ? self : this, function (PipeStore, DuctBuilder) {
    'use strict';

    const PITCH = 95;          // centre distance inside a bundle
    const MIN_BEND = 150;      // smallest bend radius of Ø75 PE-FLEX (centre line)
    const GAP = 30;            // clearance to walls, pipes and the slab edge
    const CELL = 50;           // routing grid
    const COST_WALL = 25, COST_PIPE = 60, COST_OFF_SLAB = 400;
    const BOXES = new Set(['recup_manifold', 'recup_manifold_flat']);
    const DIFFUSERS = new Set(['recup_slot_diffuser', 'recup_wall_diffuser', 'recup_anemostat_1', 'recup_anemostat_2', 'recup_anemostat_3']);

    const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const mean = (pts) => pts[0].map((_, k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);

    function rectDist(x, y, r) {
        return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
    }

    function segDist2(x, y, a, b) {
        const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        const t = l2 > 0 ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1) : 0;
        return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
    }

    function insidePoly(x, y, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const a = poly[i], b = poly[j];
            if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
        }
        return inside;
    }

    /** Wall rectangles without their door openings. */
    function solidWalls(walls) {
        const out = [];
        (walls || []).forEach(w => {
            const x0 = Math.min(w.x1, w.x2), x1 = Math.max(w.x1, w.x2), y0 = Math.min(w.y1, w.y2), y1 = Math.max(w.y1, w.y2);
            const alongX = x1 - x0 >= y1 - y0;
            let from = alongX ? x0 : y0;
            const end = alongX ? x1 : y1;
            const push = (a, b) => { if (b - a > 1) out.push(alongX ? { x0: a, x1: b, y0, y1, id: w.id } : { x0, x1, y0: a, y1: b, id: w.id }); };
            (w.openings || []).filter(o => /door/.test(o.kind || '') && o.active !== false)
                .map(o => [Math.min(o.start, o.end), Math.max(o.start, o.end)]).sort((a, b) => a[0] - b[0])
                .forEach(([a, b]) => { push(from, a); from = Math.max(from, b); });
            push(from, end);
        });
        return out;
    }

    function portsOf(fit) {
        return PipeStore.computeFittingWorldGeom(fit).ports;
    }

    function outletsOf(manifold) {
        return portsOf(manifold).filter(p => /^out_/.test(p.id));
    }

    /**
     * Outlets ready for routing, all facing the same way. Ducts from the sides of a box first turn to the front next to it.
     * Each: { id, pt, dir, dn, pre, side }, `pre` being the path from the real outlet up to `pt`.
     */
    function launch(manifold) {
        const outs = outletsOf(manifold);
        const inlet = portsOf(manifold).find(p => p.id === 'trunk_in');
        const mixed = outs.some(o => o.dir.some((v, k) => Math.abs(v - outs[0].dir[k]) > 0.01));
        const direct = (o) => ({ id: o.id, pt: o.pt, dir: o.dir, dn: o.dn, pre: [[...o.pt, 0]], side: false });
        if (!mixed) return outs.map(direct);
        const front = inlet.dir.map(v => -v), C = manifold.pos;
        const ahead = (p) => [0, 1, 2].reduce((sum, k) => sum + (p[k] - C[k]) * front[k], 0);
        const isFront = (o) => o.dir[0] * front[0] + o.dir[1] * front[1] + o.dir[2] * front[2] > 0.9;
        const far = Math.max(...outs.map(o => ahead(o.pt)));
        // The outlet nearest the front turns tightest, those behind it go round outside it
        const bendOf = (o) => MIN_BEND + PITCH * outs.filter(q => !isFront(q) && q.dir[0] * o.dir[0] + q.dir[1] * o.dir[1] + q.dir[2] * o.dir[2] > 0.9 && ahead(q.pt) > ahead(o.pt) + 1).length;
        const line = Math.max(far, ...outs.filter(o => !isFront(o)).map(o => ahead(o.pt) + bendOf(o))) + 10;
        return outs.map(o => {
            if (isFront(o)) return { id: o.id, pt: o.pt.map((v, k) => v + front[k] * (line - ahead(o.pt))), dir: front, dn: o.dn, pre: [[...o.pt, 0]], side: false };
            const r = bendOf(o), corner = o.pt.map((v, k) => v + o.dir[k] * r);
            return { id: o.id, pt: corner.map((v, k) => v + front[k] * (line - ahead(corner))), dir: front, dn: o.dn, pre: [[...o.pt, 0], [...corner, r]], side: true, direct: direct(o) };
        });
    }

    /** Distribution boxes and, for each, the diffusers on the same floor and air stream that its outlets fit. */
    function options(pipes) {
        const fits = pipes.flatMap(p => (p.fittings || []).map(f => ({ pipeId: p.id, fit: f })));
        const upstairs = (z) => z >= PipeStore.CONCRETE_Z_BOT;
        return fits.filter(o => BOXES.has(o.fit.type)).map(m => {
            const outs = outletsOf(m.fit);
            const list = fits.filter(o => DIFFUSERS.has(o.fit.type) && o.fit.system === m.fit.system).map(o => {
                const ins = portsOf(o.fit);
                return { pipeId: o.pipeId, fit: o.fit, inlets: ins.length, dn: ins[0].dn, z: ins[0].pt[2], away: Math.round(dist2(mean(ins.map(i => i.pt)), mean(outs.map(i => i.pt)))) };
            }).filter(d => d.dn === outs[0].dn && upstairs(d.z) === upstairs(outs[0].pt[2])).sort((a, b) => a.away - b.away);
            return { pipeId: m.pipeId, fit: m.fit, outlets: outs.length, dn: outs[0].dn, diffusers: list };
        });
    }

    /** Ducts and bends between the box and these diffusers, from an earlier run or drawn by hand: keys `pipeId|partId`. */
    function ductsBetween(pipes, manifoldId, diffuserIds, dn) {
        const ends = DuctBuilder.allEnds(pipes);
        const keyOf = (e) => `${e.pipeId}|${e.ownerId}`;
        const isDuct = new Set();
        pipes.forEach(p => {
            (p.segments || []).forEach(g => { if (g.diameterMm === dn) isDuct.add(`${p.id}|${g.id}`); });
            (p.fittings || []).forEach(f => { if (f.diameterMm === dn && /^(elbow|sweep|offset)/.test(f.type)) isDuct.add(`${p.id}|${f.id}`); });
        });
        const found = new Set();
        pipes.forEach(p => (p.segments || []).forEach(g => { if (g.flexFrom === manifoldId) found.add(`${p.id}|${g.id}`); }));
        const queue = ends.filter(e => (e.ownerId === manifoldId && /^out_/.test(e.portId)) || diffuserIds.includes(e.ownerId));
        while (queue.length > 0) {
            const e = queue.pop();
            ends.forEach(o => {
                if (keyOf(o) === keyOf(e) || found.has(keyOf(o)) || !isDuct.has(keyOf(o))) return;
                if (Math.hypot(o.pt[0] - e.pt[0], o.pt[1] - e.pt[1], o.pt[2] - e.pt[2]) > 30) return;
                found.add(keyOf(o));
                ends.filter(x => keyOf(x) === keyOf(o)).forEach(x => queue.push(x));
            });
        }
        return found;
    }

    /** Centre lines of everything that is in the way at height z0, as { a, b, r }. */
    function pipesAt(pipes, skip, z0, r0) {
        const out = [];
        DuctBuilder.bodiesOf(pipes).forEach(body => {
            if (skip.has(body.key)) return;
            body.lines.forEach(l => {
                for (let i = 0; i + 1 < l.pts.length; i++) {
                    const p = l.pts[i], q = l.pts[i + 1], dz = q[2] - p[2];
                    const upright = Math.hypot(q[0] - p[0], q[1] - p[1]) < 5;
                    const reach = upright ? r0 : r0 + l.r;
                    let t0 = 0, t1 = 1;
                    if (Math.abs(dz) < 1e-6) {
                        if (Math.abs(p[2] - z0) >= reach) continue;
                    } else {
                        const u = (z0 - reach - p[2]) / dz, v = (z0 + reach - p[2]) / dz;
                        t0 = Math.max(0, Math.min(u, v));
                        t1 = Math.min(1, Math.max(u, v));
                        if (t0 >= t1) continue;
                    }
                    const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
                    out.push({ a: at(t0), b: at(t1), r: l.r });
                }
            });
            (body.boxes || []).forEach(x => {
                if (z0 + r0 <= x.pos[2] + x.b.z0 || z0 - r0 >= x.pos[2] + x.b.z1) return;
                const c = Math.cos(x.yaw), s = Math.sin(x.yaw);
                const w = (lx, ly) => [x.pos[0] + lx * c - ly * s, x.pos[1] + lx * s + ly * c];
                const half = Math.min(x.b.x1 - x.b.x0, x.b.y1 - x.b.y0) / 2;
                const longX = x.b.x1 - x.b.x0 >= x.b.y1 - x.b.y0;
                const mx = (x.b.x0 + x.b.x1) / 2, my = (x.b.y0 + x.b.y1) / 2;
                out.push(longX
                    ? { a: w(x.b.x0 + half, my), b: w(x.b.x1 - half, my), r: half }
                    : { a: w(mx, x.b.y0 + half), b: w(mx, x.b.y1 - half), r: half });
            });
        });
        return out;
    }

    // -----------------------------------------------------------------------------------------------------------
    // Shortest route on a cost grid
    // -----------------------------------------------------------------------------------------------------------
    function makeGrid(points, slab) {
        const m = 1500;
        let x0 = Math.min(...points.map(p => p[0])) - m, x1 = Math.max(...points.map(p => p[0])) + m;
        let y0 = Math.min(...points.map(p => p[1])) - m, y1 = Math.max(...points.map(p => p[1])) + m;
        if (slab) {
            // Leave room for a way round inside the building
            x0 -= 1000; x1 += 1000; y0 -= 1000; y1 += 1000;
        }
        const nx = Math.ceil((x1 - x0) / CELL) + 1, ny = Math.ceil((y1 - y0) / CELL) + 1;
        return { x0, y0, nx, ny };
    }

    /** Mark every cell closer than `reach` to something; `near(x, y)` gives the distance. */
    function mark(grid, cost, box, reach, near, price) {
        const i0 = clamp(Math.floor((box[0] - reach - grid.x0) / CELL), 0, grid.nx - 1), i1 = clamp(Math.ceil((box[2] + reach - grid.x0) / CELL), 0, grid.nx - 1);
        const j0 = clamp(Math.floor((box[1] - reach - grid.y0) / CELL), 0, grid.ny - 1), j1 = clamp(Math.ceil((box[3] + reach - grid.y0) / CELL), 0, grid.ny - 1);
        for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
                const n = j * grid.nx + i;
                if (cost[n] < 1 + price && near(grid.x0 + i * CELL, grid.y0 + j * CELL) < reach) cost[n] = 1 + price;
            }
        }
    }

    function markPipes(grid, cost, half, obstacles) {
        obstacles.forEach(o => mark(grid, cost, [Math.min(o.a[0], o.b[0]), Math.min(o.a[1], o.b[1]), Math.max(o.a[0], o.b[0]), Math.max(o.a[1], o.b[1])],
            half + o.r, (x, y) => segDist2(x, y, o.a, o.b), COST_PIPE));
    }

    /** Price per mm of laying a bundle of this half width, without the other new bundles. */
    function baseCost(ctx, half) {
        if (ctx.cache.has(half)) return ctx.cache.get(half);
        const { grid, slab } = ctx, cost = new Float32Array(grid.nx * grid.ny).fill(1);
        ctx.walls.forEach(w => mark(grid, cost, [w.x0, w.y0, w.x1, w.y1], half, (x, y) => rectDist(x, y, w), COST_WALL));
        markPipes(grid, cost, half, ctx.obstacles);
        if (slab) {
            for (let j = 0; j < grid.ny; j++) {
                for (let i = 0; i < grid.nx; i++) if (!insidePoly(grid.x0 + i * CELL, grid.y0 + j * CELL, slab)) cost[j * grid.nx + i] = 1 + COST_OFF_SLAB;
            }
            slab.forEach((a, k) => {
                const b = slab[(k + 1) % slab.length];
                mark(grid, cost, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], half, (x, y) => segDist2(x, y, a, b), COST_OFF_SLAB);
            });
        }
        ctx.cache.set(half, cost);
        return cost;
    }

    function lineCost(grid, cost, a, b) {
        const len = dist2(a, b), n = Math.max(1, Math.ceil(len / (CELL / 2)));
        let sum = 0;
        for (let k = 0; k <= n; k++) {
            const i = clamp(Math.round((a[0] + (b[0] - a[0]) * k / n - grid.x0) / CELL), 0, grid.nx - 1);
            const j = clamp(Math.round((a[1] + (b[1] - a[1]) * k / n - grid.y0) / CELL), 0, grid.ny - 1);
            sum += cost[j * grid.nx + i];
        }
        return sum / (n + 1) * len;
    }

    /** Cells of the cheapest way from one point to another. */
    function gridRoute(grid, cost, from, to) {
        const { nx, ny } = grid;
        const cell = (p) => [clamp(Math.round((p[0] - grid.x0) / CELL), 0, nx - 1), clamp(Math.round((p[1] - grid.y0) / CELL), 0, ny - 1)];
        const [si, sj] = cell(from), [ti, tj] = cell(to);
        const start = sj * nx + si, goal = tj * nx + ti;
        const best = new Float64Array(nx * ny).fill(Infinity), prev = new Int32Array(nx * ny).fill(-1);
        const h = (n) => {
            const dx = Math.abs(n % nx - ti), dy = Math.abs(Math.floor(n / nx) - tj);
            return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * CELL;
        };
        const heap = [[h(start), start]];
        best[start] = 0;
        const push = (item) => {
            let i = heap.push(item) - 1;
            while (i > 0) {
                const p = (i - 1) >> 1;
                if (heap[p][0] <= heap[i][0]) break;
                [heap[p], heap[i]] = [heap[i], heap[p]];
                i = p;
            }
        };
        const pop = () => {
            const top = heap[0], last = heap.pop();
            if (heap.length > 0) {
                heap[0] = last;
                for (let i = 0; ;) {
                    const l = 2 * i + 1, r = l + 1;
                    let m = i;
                    if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
                    if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
                    if (m === i) break;
                    [heap[m], heap[i]] = [heap[i], heap[m]];
                    i = m;
                }
            }
            return top;
        };
        const done = new Uint8Array(nx * ny);
        while (heap.length > 0) {
            const n = pop()[1];
            if (done[n]) continue;
            done[n] = 1;
            if (n === goal) break;
            const i = n % nx, j = Math.floor(n / nx);
            for (let dj = -1; dj <= 1; dj++) {
                for (let di = -1; di <= 1; di++) {
                    const a = i + di, b = j + dj;
                    if ((!di && !dj) || a < 0 || b < 0 || a >= nx || b >= ny) continue;
                    const m = b * nx + a;
                    const g = best[n] + Math.hypot(di, dj) * CELL * (cost[n] + cost[m]) / 2;
                    if (g < best[m]) {
                        best[m] = g;
                        prev[m] = n;
                        push([g + h(m), m]);
                    }
                }
            }
        }
        const cells = [];
        for (let n = goal; n !== -1; n = prev[n]) cells.push([grid.x0 + (n % nx) * CELL, grid.y0 + Math.floor(n / nx) * CELL]);
        cells.reverse();
        cells[0] = from;
        cells[cells.length - 1] = to;
        return cells;
    }

    /** `ends`: directions in which the route has to leave and arrive; `bend`: bend radius of the bundle's outermost duct. */
    function route(grid, cost, from, to, ends, bend) {
        const cells = gridRoute(grid, cost, from, to);
        return pullTight(grid, cost, cells, ends, bend);
    }

    /** Straight pieces with few, gentle corners, each with enough room for its bend. */
    function pullTight(grid, cost, cells, ends, bend) {
        // Candidates: where the grid route changes direction, and a point every 250 mm
        const pts = [cells[0]];
        for (let i = 1; i < cells.length - 1; i++) {
            const a = cells[i - 1], b = cells[i], c = cells[i + 1];
            const straight = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < 1;
            if (!straight || dist2(pts[pts.length - 1], b) >= 250) pts.push(b);
        }
        pts.push(cells[cells.length - 1]);
        const n = pts.length;
        const edge = (i, j) => { const l = dist2(pts[i], pts[j]) || 1; return { l, d: [(pts[j][0] - pts[i][0]) / l, (pts[j][1] - pts[i][1]) / l], c: lineCost(grid, cost, pts[i], pts[j]) }; };
        const E = pts.map((_, i) => pts.map((__, j) => (j > i ? edge(i, j) : null)));
        const turn = (a, b) => Math.acos(clamp(a[0] * b[0] + a[1] * b[1], -1, 1));
        const need = (angle) => bend * Math.tan(Math.min(angle, 2.6) / 2);
        const price = (angle) => (angle < 0.02 ? 0 : 150 + 250 * angle + (angle > 1.75 ? 3000 : 0));
        const best = pts.map(() => new Array(n).fill(null)); // best[i][j]: route ending with piece i → j
        for (let j = 1; j < n; j++) {
            for (let i = 0; i < j; i++) {
                const e = E[i][j];
                if (i === 0) {
                    const a = turn(ends[0], e.d);
                    best[i][j] = { c: e.c + price(a), t: need(a), from: -1 };
                    continue;
                }
                let b = null;
                for (let h = 0; h < i; h++) {
                    const q = best[h][i], a = turn(E[h][i].d, e.d), t = need(a);
                    const c = q.c + e.c + price(a) + Math.max(0, q.t + t - E[h][i].l) * 40;
                    if (!b || c < b.c) b = { c, t, from: h };
                }
                best[i][j] = b;
            }
        }
        let last = null;
        for (let i = 0; i < n - 1; i++) {
            const q = best[i][n - 1], a = turn(E[i][n - 1].d, ends[1]);
            const c = q.c + price(a) + Math.max(0, q.t + need(a) - E[i][n - 1].l) * 40;
            if (!last || c < last.c) last = { c, i };
        }
        const out = [pts[n - 1]];
        for (let i = last.i, j = n - 1; i !== -1;) {
            out.push(pts[i]);
            const f = best[i][j].from;
            j = i;
            i = f;
        }
        return { pts: out.reverse(), cost: last.c };
    }

    // -----------------------------------------------------------------------------------------------------------
    // One bundle: outlets → diffuser inlets
    // -----------------------------------------------------------------------------------------------------------
    function endPlan(inlets, z0, from) {
        const bend = MIN_BEND + (inlets.length - 1) / 2 * PITCH;
        const E = mean(inlets.map(i => i.pt)), dir = inlets[0].dir, dz = E[2] - z0;
        if (Math.abs(dir[2]) > 0.9) {
            // Inlets on top of or below the box: come along the floor or ceiling, then turn into them
            if ((z0 - E[2]) * dir[2] < MIN_BEND) return null;
            let n = [1, 0];
            if (inlets.length > 1) {
                const a = inlets[0].pt, b = inlets[inlets.length - 1].pt, l = dist2(a, b);
                n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
            }
            if ((from[0] - E[0]) * n[0] + (from[1] - E[1]) * n[1] < 0) n = n.map(v => -v);
            return { back: n, lead: MIN_BEND + bend, tail: (p) => [[p[0], p[1], z0, MIN_BEND]] };
        }
        const back = [dir[0], dir[1]];
        const out = (p, d, z) => [p[0] + back[0] * d, p[1] + back[1] * d, z, MIN_BEND];
        if (Math.abs(dz) >= 2 * MIN_BEND) {
            return { back, lead: 2 * MIN_BEND + bend, riser: true, tail: (p) => [out(p, MIN_BEND, z0), out(p, MIN_BEND, p[2])] };
        }
        return { back, lead: bend + 60 + Math.abs(dz), tail: (p) => [out(p, 60, p[2])] };
    }

    function bundle(ctx, outs, inlets, extra) {
        const z0 = outs[0].pt[2], dS = outs[0].dir, S = mean(outs.map(o => o.pt));
        const end = endPlan(inlets, z0, S);
        if (!end) return null;
        const E = mean(inlets.map(i => i.pt));
        const n = outs.length, rd = outs[0].dn / 2, half = (n - 1) / 2 * PITCH + rd + GAP;
        const reach = (n - 1) / 2 * PITCH, bend = MIN_BEND + reach;
        const S1 = [S[0] + dS[0] * 250, S[1] + dS[1] * 250], E1 = [E[0] + end.back[0] * end.lead, E[1] + end.back[1] * end.lead];
        const cost = baseCost(ctx, half).slice();
        markPipes(ctx.grid, cost, half - 20, extra); // bundles may run as close to each other as the outlets do
        const found = route(ctx.grid, cost, S1, E1, [dS, end.back.map(v => -v)], bend + reach);
        const mid = [[S[0], S[1]]].concat(found.pts, [[E[0], E[1]]]);

        // Ducts keep their order from left to right, so they never cross
        const left = (d) => [-d[1], d[0]];
        const nS = left(dS), nE = left(end.back.map(v => -v));
        const order = (list, o, nrm) => list.map(p => ({ p, v: (p.pt[0] - o[0]) * nrm[0] + (p.pt[1] - o[1]) * nrm[1] })).sort((a, b) => a.v - b.v).map(q => q.p);
        const A = order(outs, S, nS), B = order(inlets, E, nE);
        const dirs = mid.slice(1).map((p, i) => { const l = dist2(mid[i], p) || 1; return [(p[0] - mid[i][0]) / l, (p[1] - mid[i][1]) / l]; });
        const ducts = A.map((a, i) => {
            const o = (i - (n - 1) / 2) * PITCH, b = B[i];
            const path = [...a.pre, [a.pt[0] + dS[0] * 60, a.pt[1] + dS[1] * 60, a.pt[2], MIN_BEND]];
            for (let k = 1; k < mid.length - 1; k++) {
                const n1 = left(dirs[k - 1]), n2 = left(dirs[k]);
                const f = o / Math.max(0.3, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
                const turn = dirs[k - 1][0] * dirs[k][1] - dirs[k - 1][1] * dirs[k][0];
                path.push([mid[k][0] + (n1[0] + n2[0]) * f, mid[k][1] + (n1[1] + n2[1]) * f, z0, bend - Math.sign(turn) * o]);
            }
            end.tail(b.pt).forEach(p => path.push(p));
            path.push([...b.pt, 0]);
            return { outlet: a.id, inlet: b.id, path: path.map(p => p.map(v => Math.round(v * 10) / 10)) };
        });
        // What the level part passes through
        const floorRun = ducts.map(d => PipeStore.flexCurve({ flexPath: d.path }).filter(p => Math.abs(p[2] - z0) < 1));
        const obstacles = floorRun.flatMap(c => c.slice(1).map((p, k) => ({ a: c[k], b: p, r: rd })))
            .concat(end.riser ? ducts.map(d => { const p = d.path[d.path.length - 3]; return { a: p, b: p, r: rd }; }) : []);
        const inWall = new Set();
        floorRun.forEach(c => c.forEach(p => ctx.walls.forEach(w => { if (rectDist(p[0], p[1], w) < 1) inWall.add(w.id); })));
        // What the finished ducts are like: bends under the limit, and ducts that touch each other or the bundles laid before
        const tight = Math.min(...ducts.map(d => PipeStore.flexInfo({ flexPath: d.path }).minBendMm));
        let faults = tight < MIN_BEND - 1 ? 3000 + 40 * (MIN_BEND - tight) : 0;
        const fine = floorRun.map(c => c.flatMap((p, k) => {
            if (k === 0) return [p];
            const m = Math.ceil(dist2(c[k - 1], p) / 40);
            return Array.from({ length: m }, (_, i) => c[k - 1].map((v, j) => v + (p[j] - v) * (i + 1) / m));
        }));
        const touching = fine.some((c, i) => c.some(p => extra.some(o => segDist2(p[0], p[1], o.a, o.b) < rd + o.r - 3)
            || floorRun.some((q, j) => j > i && q.some((v, k) => k > 0 && segDist2(p[0], p[1], q[k - 1], v) < 2 * rd - 3))));
        if (touching) faults += 6000;
        return { ducts, cost: found.cost + faults, faults, obstacles, walls: Array.from(inWall), riser: !!end.riser };
    }

    /**
     * Round anemostats can face any way: turn their inlets to where the ducts come from, in steps of 45°, and away from
     * walls. Returns { fittingId: yawDeg }.
     */
    function turnToBox(pipes, box, fits, walls, slab, z0) {
        const turn = {}, round = fits.filter(f => f.mount && /^recup_anemostat_/.test(f.type));
        if (round.length === 0) return turn;
        const from = mean(outletsOf(box).map(o => o.pt));
        const grid = makeGrid([from].concat(round.map(f => f.pos)), slab);
        const cost = baseCost({ grid, slab, walls, cache: new Map(), obstacles: pipesAt(pipes.map(p => ({ ...p, fittings: (p.fittings || []).filter(f => f.id !== box.id && !round.includes(f)) })), new Set(), z0, 37.5).filter(o => o.r > 0) }, 100);
        round.forEach(f => {
            const way = gridRoute(grid, cost, [from[0], from[1]], [f.pos[0], f.pos[1]]).reverse();
            const seen = way.find(p => dist2(p, f.pos) > 800) || way[way.length - 1];
            const bearing = Math.atan2(seen[1] - f.pos[1], seen[0] - f.pos[0]);
            let best = null;
            for (let k = 0; k < 8; k++) {
                const a = k * Math.PI / 4, d = [Math.cos(a), Math.sin(a)];
                let c = Math.abs(Math.atan2(Math.sin(a - bearing), Math.cos(a - bearing)));
                for (let l = -100; l <= 500; l += 50) {
                    const x = f.pos[0] + d[0] * l, y = f.pos[1] + d[1] * l;
                    if (walls.some(w => rectDist(x, y, w) < (l < 200 ? 130 : 110))) c += 0.6;
                }
                if (!best || c < best.c) best = { c, yaw: (k * 45 + 180) % 360 };
            }
            turn[f.id] = best.yaw;
        });
        return turn;
    }

    function permutations(list) {
        if (list.length < 2) return [list];
        return list.flatMap((x, i) => permutations(list.slice(0, i).concat(list.slice(i + 1))).map(r => [x].concat(r)));
    }

    /**
     * Plan the ducts. `env`: { walls, slab }, `slab` being the floor outline at the height of the box (or null).
     * Returns { segments, remove, lengthMm, minBendMm, walls, risers } or { error }.
     */
    function plan(allPipes, manifoldId, diffuserIds, env) {
        let pipes = allPipes;
        const opt = options(pipes).find(o => o.fit.id === manifoldId);
        if (!opt) return { error: 'The manifold is gone' };
        const chosen = opt.diffusers.filter(d => diffuserIds.includes(d.fit.id));
        const need = chosen.reduce((s, d) => s + d.inlets, 0);
        if (chosen.length === 0) return { error: 'Choose at least one diffuser' };
        if (chosen.length > 4) return { error: 'Connect up to four diffusers at a time' };
        if (need > opt.outlets) return { error: `These diffusers need ${need} ducts, the manifold has ${opt.outlets} outlets` };
        const remove = ductsBetween(pipes, manifoldId, chosen.map(d => d.fit.id), opt.dn);
        const outs = launch(opt.fit), dS = outs[0].dir, S = mean(outs.map(o => o.pt));
        if (Math.abs(dS[2]) > 0.1) return { error: 'The box stands upright. Put it on a level duct first.' };
        const across = (p) => -(p.pt[0] - S[0]) * dS[1] + (p.pt[1] - S[1]) * dS[0];
        outs.sort((a, b) => across(a) - across(b) || a.pt[2] - b.pt[2]);
        const z0 = outs[0].pt[2], rd = opt.dn / 2;
        const walls = solidWalls(env.walls);
        const turn = env.turn ? turnToBox(pipes, opt.fit, chosen.map(d => d.fit), walls, env.slab || null, z0) : {};
        if (Object.keys(turn).length > 0) pipes = pipes.map(p => ({ ...p, fittings: (p.fittings || []).map(f => (f.id in turn ? { ...f, yawDeg: turn[f.id] } : f)) }));
        const targets = chosen.map(d => ({ id: d.fit.id, inlets: portsOf(d.fit.id in turn ? { ...d.fit, yawDeg: turn[d.fit.id] } : d.fit) }));
        const ctx = {
            walls, slab: env.slab || null, cache: new Map(),
            grid: makeGrid(outs.map(o => o.pt).concat(targets.flatMap(t => t.inlets.map(i => i.pt))), env.slab),
            obstacles: pipesAt(pipes, remove, z0, rd)
        };
        // Which outlets go to which diffuser: rank all orderly distributions by a rough estimate, then lay the best few
        const E = new Map(targets.map(t => [t, mean(t.inlets.map(i => i.pt))]));
        const rough = (group, t) => {
            const from = mean(group.map(o => o.pt)), to = E.get(t), l = dist2(from, to) || 1, d = group[0].dir;
            const angle = Math.acos(clamp(((to[0] - from[0]) * d[0] + (to[1] - from[1]) * d[1]) / l, -1, 1));
            return { from, to, c: l + 400 * angle + 400 * group.filter(o => o.side).length };
        };
        const crosses = (a, b) => {
            const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
            return o(a.from, a.to, b.from) !== o(a.from, a.to, b.to) && o(b.from, b.to, a.from) !== o(b.from, b.to, a.to);
        };
        const ranked = [];
        const place = (list, k, at, groups) => {
            if (k === list.length) {
                const r = groups.map(g => g.r);
                let c = r.reduce((sum, x) => sum + x.c, 0);
                r.forEach((a, i) => r.slice(i + 1).forEach(b => { if (crosses(a, b)) c += 4000; }));
                ranked.push({ groups, c });
                return;
            }
            const n = list[k].inlets.length, left = list.slice(k).reduce((sum, t) => sum + t.inlets.length, 0);
            for (let start = at; start + left <= outs.length; start++) {
                const gathered = outs.slice(start, start + n);
                // Outlets on one side of a flat box may also run straight out of that side
                const direct = gathered.every(o => o.direct && o.direct.dir.join() === gathered[0].direct.dir.join()) ? gathered.map(o => o.direct) : null;
                const a = rough(gathered, list[k]), b = direct && rough(direct, list[k]);
                const use = b && b.c < a.c ? { t: list[k], outs: direct, r: b } : { t: list[k], outs: gathered, r: a };
                place(list, k + 1, start + n, groups.concat([use]));
            }
        };
        permutations(targets).forEach(list => place(list, 0, 0, []));
        ranked.sort((a, b) => a.c - b.c);
        let best = null;
        const first = new Map();
        const lay = (g, extra) => {
            if (extra.length > 0) return bundle(ctx, g.outs, g.t.inlets, extra);
            const key = `${g.t.id}|${g.outs.map(o => `${o.id}${o.dir.join()}`).join('|')}`;
            if (!first.has(key)) first.set(key, bundle(ctx, g.outs, g.t.inlets, extra));
            return first.get(key);
        };
        ranked.slice(0, 24).forEach(({ groups }, tried) => {
            if (tried >= 12 && best && best.faults === 0) return; // good enough; keep looking only while something is wrong
            const near = groups.slice().sort((a, b) => a.r.c - b.r.c);
            (groups.length > 1 ? [near, near.slice().reverse()] : [groups]).forEach(seq => {
                const extra = [], done = [];
                let cost = 400 * seq.reduce((sum, g) => sum + g.outs.filter(o => o.side).length, 0), faults = 0;
                for (const g of seq) {
                    const b = lay(g, extra);
                    if (!b) return;
                    cost += b.cost;
                    faults += b.faults;
                    if (best && cost >= best.cost) return;
                    extra.push(...b.obstacles);
                    done.push(b);
                }
                best = { cost, done, faults };
            });
        });
        if (!best) return { error: 'A diffuser cannot be reached from this height. Its inlets have to face the floor ducts.' };
        const spec = PipeStore.getSystemSpec(opt.fit.system);
        const segments = best.done.flatMap(b => b.ducts).map(d => ({
            system: opt.fit.system, diameterMm: opt.dn, kind: 'branch', ductType: 'peflex',
            p1: d.path[0].slice(0, 3), p2: d.path[d.path.length - 1].slice(0, 3),
            flexPath: d.path, flexFrom: manifoldId, label: `${spec.code} flexible Ø${opt.dn}, outlet ${d.outlet.replace('out_', '')}`
        }));
        const info = segments.map(g => PipeStore.flexInfo(g));
        return {
            segments, remove, turn, pipeId: opt.pipeId,
            lengthMm: Math.round(info.reduce((s, i) => s + i.lengthMm, 0)),
            minBendMm: Math.round(Math.min(...info.map(i => i.minBendMm))),
            walls: Array.from(new Set(best.done.flatMap(b => b.walls))),
            risers: best.done.some(b => b.riser)
        };
    }

    return { MIN_BEND, options, plan, ductsBetween, solidWalls };
}));
