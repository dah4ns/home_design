/**
 * wall-service.js - Unified 3D B-Rep (outerLoop + holes) & Two-Sided Wall Geometry Engine
 *
 * Coordinate System (Right-Handed 3D Architectural / BIM Convention):
 * - X axis: 1st horizontal axis (East -> West in mm; grows to the right in North view)
 * - Y axis: 2nd horizontal axis (North -> South in mm; matches data/windows.js & data/views.js)
 * - Z axis: Vertical height / elevation axis in mm (Parter = 0..2,800 mm, Piętro = 3,430..6,130 mm)
 *
 * Uses the canonical 3D B-Rep wall definitions in data/walls.js where each wall side has:
 * - normal: [nx, ny, nz] outward unit normal vector (nz = 0 for vertical walls)
 * - outerLoop: connected list of 3D [x, y, z] coordinates (including floor-level doorway notches)
 * - holes: list of 3D [x, y, z] window hole loops { id, kind, loop: [[x, y, z], ...] }
 */
(function (root, factory) {
    if (typeof module === 'object' && typeof module.exports === 'object') {
        let furnData = null;
        try { furnData = require('../data/furniture.js'); } catch (e) { furnData = null; }
        module.exports = factory(
            require('../data/walls.js'),
            require('../data/views.js'),
            require('./window-store.js'),
            require('../data/windows.js'),
            require('../data/stairs.js'),
            furnData
        );
    } else {
        root.WallService = factory(
            root.DEFAULT_WALLS_DATA,
            root.BUILDING_VIEWS_DATA,
            root.WindowStore,
            root.DEFAULT_WINDOWS_DATA,
            root.DEFAULT_STAIRS_DATA || root.BUILDING_STAIRS_DATA,
            root.DEFAULT_FURNITURE_DATA || root.FURNITURE_DATABASE
        );
    }
}(typeof self !== 'undefined' ? self : this, function (wallsData, viewsData, WindowStore, windowsData, stairsData, furnitureData) {

    const SVG_NS = 'http://www.w3.org/2000/svg';

    const VIEW_CAMERA_PRESETS = {
        north_facade: {
            viewId: 'north_facade',
            name: 'North Facade Elevation (Elewacja Północna)',
            lookDir: [0, 1, 0],      // Standing in North garden looking South (+Y)
            rightDir: [1, 0, 0],     // East (left, X=0) -> West (right, X=20705)
            upDir: [0, 0, 1],        // Vertical height Z
            uOrigin: 0,
            role: 'exterior',
            svgScale: 0.1            // 10 mm = 1 SVG unit
        },
        south_facade: {
            viewId: 'south_facade',
            name: 'South Facade Elevation (Elewacja Południowa)',
            lookDir: [0, -1, 0],     // Standing in South garden looking North (-Y)
            rightDir: [-1, 0, 0],    // West (left, X=20705) -> East (right, X=-285)
            upDir: [0, 0, 1],
            uOrigin: 20705,
            role: 'exterior',
            svgScale: 0.1
        },
        west_facade: {
            viewId: 'west_facade',
            name: 'West Facade Elevation (Elewacja Zachodnia)',
            lookDir: [-1, 0, 0],     // Standing in West driveway looking East (-X)
            rightDir: [0, 1, 0],     // North (left, Y=0) -> South (right, Y=21130)
            upDir: [0, 0, 1],
            uOrigin: 0,
            role: 'exterior',
            svgScale: 0.1
        },
        east_facade: {
            viewId: 'east_facade',
            name: 'East Facade Elevation (Elewacja Wschodnia)',
            lookDir: [1, 0, 0],      // Standing in East garden looking West (+X)
            rightDir: [0, -1, 0],    // South (left, Y=21125) -> North (right, Y=-290)
            upDir: [0, 0, 1],
            uOrigin: 21125,
            role: 'exterior',
            svgScale: 0.1
        }
    };

    function dot3(a, b) {
        return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    }

    function computeSideMetrics(p1, p2, explicitNormal) {
        const x1 = Number(p1[0]) || 0;
        const y1 = Number(p1[1]) || 0;
        const x2 = Number(p2[0]) || 0;
        const y2 = Number(p2[1]) || 0;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const lengthMm = Math.hypot(dx, dy);
        if (lengthMm < 1e-6) {
            return {
                p1: [x1, y1],
                p2: [x2, y2],
                lengthMm: 0,
                tangent: [1, 0, 0],
                normal: Array.isArray(explicitNormal) ? explicitNormal.slice() : [0, -1, 0],
                midpoint2D: [x1, y1]
            };
        }
        const tx = dx / lengthMm;
        const ty = dy / lengthMm;
        const nx = dy / lengthMm;
        const ny = -dx / lengthMm;
        return {
            p1: [x1, y1],
            p2: [x2, y2],
            lengthMm: Math.round(lengthMm * 100) / 100,
            tangent: [
                Math.abs(tx) < 1e-9 ? 0 : Math.round(tx * 1e6) / 1e6,
                Math.abs(ty) < 1e-9 ? 0 : Math.round(ty * 1e6) / 1e6,
                0
            ],
            normal: Array.isArray(explicitNormal)
                ? explicitNormal.slice()
                : [
                    Math.abs(nx) < 1e-9 ? 0 : Math.round(nx * 1e6) / 1e6,
                    Math.abs(ny) < 1e-9 ? 0 : Math.round(ny * 1e6) / 1e6,
                    0
                ],
            midpoint2D: [(x1 + x2) / 2, (y1 + y2) / 2]
        };
    }

    /**
     * Intersect a 3D vertical face's outerLoop ([[x, y, z], ...]) and holes ([{ loop: [[x, y, z], ...] }])
     * with a horizontal plane Z = zSlice (where Z is vertical height).
     *
     * Uses 1D scanline intersection along the wall's horizontal coordinate axis ('x' or 'y'):
     * every vertical or sloped edge of outerLoop and every hole loop that crosses Z = zSlice
     * yields an intersection point. Sorting these points in pairs [c0, c1], [c2, c3], ...
     * produces the exact solid wall intervals at height Z = zSlice.
     */
    function sliceFace3DAtElevation(outerLoop, holes, axis, zSlice) {
        const coordIdx = (axis === 'x') ? 0 : 1;
        const crossings = [];

        function collectLoopCrossings(loop) {
            if (!Array.isArray(loop) || loop.length < 3) return;
            const n = loop.length;
            for (let i = 0; i < n; i++) {
                const v1 = loop[i];
                const v2 = loop[(i + 1) % n];
                const z1 = Number(v1[2]);
                const z2 = Number(v2[2]);
                // Half-open interval [minZ, maxZ) avoids double-counting horizontal vertices
                if ((z1 <= zSlice && z2 > zSlice) || (z2 <= zSlice && z1 > zSlice)) {
                    const t = (zSlice - z1) / (z2 - z1);
                    const c = Number(v1[coordIdx]) + t * (Number(v2[coordIdx]) - Number(v1[coordIdx]));
                    crossings.push(c);
                }
            }
        }

        collectLoopCrossings(outerLoop);
        if (Array.isArray(holes)) {
            holes.forEach(h => {
                const loop = Array.isArray(h) ? h : (h && h.loop);
                collectLoopCrossings(loop);
            });
        }

        crossings.sort((a, b) => a - b);

        const solidIntervals = [];
        for (let i = 0; i + 1 < crossings.length; i += 2) {
            const start = Math.round(crossings[i] * 10) / 10;
            const end = Math.round(crossings[i + 1] * 10) / 10;
            if (end - start > 1) {
                solidIntervals.push([start, end]);
            }
        }

        // Complement intervals within the overall span are the cut openings (doors/windows) at Z = zSlice
        const cutOpenings = [];
        for (let i = 0; i + 1 < solidIntervals.length; i++) {
            const gapStart = solidIntervals[i][1];
            const gapEnd = solidIntervals[i + 1][0];
            if (gapEnd - gapStart > 1) {
                cutOpenings.push({ start: gapStart, end: gapEnd, widthMm: gapEnd - gapStart });
            }
        }

        return {
            zSlice,
            ySlice: zSlice, // backward-compatible alias
            solidIntervals,
            cutOpenings
        };
    }

    /**
     * Resolve live opening data from WindowStore (for exterior windows/doors)
     * and interior doors defined on the wall, synchronizing any runtime WindowStore
     * edits with the wall's 3D holes/outerLoop.
     */
    function resolveWallOpenings(rawWall) {
        const zBottom = Number(rawWall.zBottom !== undefined ? rawWall.zBottom : rawWall.yBottom) || 0;
        const zTop = Number(rawWall.zTop !== undefined ? rawWall.zTop : rawWall.yTop) || 2800;
        const sideA = rawWall.sides && rawWall.sides[0];
        const mA = sideA ? computeSideMetrics(sideA.p1, sideA.p2, sideA.normal) : null;
        const isHoriz = mA ? (Math.abs(mA.tangent[0]) >= Math.abs(mA.tangent[1])) : (rawWall.axis === 'x');

        const resolved = [];

        if (Array.isArray(rawWall.openings) && WindowStore && typeof WindowStore.get === 'function') {
            rawWall.openings.forEach(opId => {
                const win = WindowStore.get(opId);
                if (!win) return;

                const isInactiveOption = Array.isArray(win.views) && win.views.length === 0;
                const widthMm = Math.max(0, Number(win.width) || 0);
                const heightMm = Math.max(0, Number(win.height) || 0);
                const rawSill = Number(win.sill) || 0;
                const zMin = (rawWall.floor === 'first' && rawSill < zBottom)
                    ? (zBottom + rawSill)
                    : rawSill;
                const zMax = Math.min(zTop, zMin + heightMm);
                const sillRelativeMm = Math.max(0, zMin - zBottom);

                const rawCoordStart = isHoriz ? (Number(win.x) || 0) : (Number(win.y) || 0);
                // South facade window X coordinates in data/windows.js are measured from the East outer face (X = -285 mm)
                const coordStart = (isHoriz && win.wall === 'south') ? (rawCoordStart - 285) : rawCoordStart;
                const coordEnd = coordStart + widthMm;

                const fixedY = sideA ? sideA.p1[1] : 0;
                const fixedX = sideA ? sideA.p1[0] : 0;
                const holeLoop3D = isHoriz
                    ? [
                        [coordStart, fixedY, zMin],
                        [coordEnd, fixedY, zMin],
                        [coordEnd, fixedY, zMax],
                        [coordStart, fixedY, zMax]
                    ]
                    : [
                        [fixedX, coordStart, zMin],
                        [fixedX, coordEnd, zMin],
                        [fixedX, coordEnd, zMax],
                        [fixedX, coordStart, zMax]
                    ];

                resolved.push({
                    id: win.id,
                    name: win.name || win.id,
                    kind: win.openingType || 'window',
                    active: !isInactiveOption,
                    axis: isHoriz ? 'x' : 'y',
                    start: coordStart,
                    end: coordEnd,
                    widthMm,
                    heightMm,
                    sillMm: sillRelativeMm,
                    zMin,
                    zMax,
                    yMin: zMin,
                    yMax: zMax,
                    reachesFloor: zMin <= zBottom + 5,
                    reachesCeiling: zMax >= zTop - 5,
                    jambDepthMm: Number(win.jambDepth) || 200,
                    jambs: Array.isArray(win.jambs) ? win.jambs.slice() : [],
                    holeLoop3D
                });
            });
        }

        if (Array.isArray(rawWall.doors)) {
            rawWall.doors.forEach((d, idx) => {
                const start = Number(d.start) || 0;
                const end = Number(d.end) || 0;
                const widthMm = Math.abs(end - start);
                const sillRelativeMm = Number(d.sillMm) || 0;
                const heightMm = Number(d.heightMm) || 2050;
                const zMin = zBottom + sillRelativeMm;
                const zMax = Math.min(zTop, zMin + heightMm);

                const fixedY = sideA ? sideA.p1[1] : (rawWall.y1 !== undefined ? rawWall.y1 : (rawWall.z1 || 0));
                const fixedX = sideA ? sideA.p1[0] : (rawWall.x1 || 0);
                const holeLoop3D = isHoriz
                    ? [
                        [start, fixedY, zMin],
                        [end, fixedY, zMin],
                        [end, fixedY, zMax],
                        [start, fixedY, zMax]
                    ]
                    : [
                        [fixedX, start, zMin],
                        [fixedX, end, zMin],
                        [fixedX, end, zMax],
                        [fixedX, start, zMax]
                    ];

                resolved.push({
                    id: d.id || `${rawWall.id}_DOOR_${idx + 1}`,
                    name: d.id || `Door ${idx + 1}`,
                    kind: 'interior_door',
                    active: true,
                    axis: isHoriz ? 'x' : 'y',
                    start: Math.min(start, end),
                    end: Math.max(start, end),
                    widthMm,
                    heightMm,
                    sillMm: sillRelativeMm,
                    zMin,
                    zMax,
                    yMin: zMin,
                    yMax: zMax,
                    reachesFloor: zMin <= zBottom + 5,
                    reachesCeiling: zMax >= zTop - 5,
                    swingDir: d.swingDir || 1,
                    hingeStart: Boolean(d.hingeStart),
                    holeLoop3D
                });
            });
        }

        return resolved;
    }

    /**
     * Compile a canonical wall definition from data/walls.js into a full 3D B-Rep Wall object,
     * preserving the explicit 3D outerLoop (with doorway notches) and synchronizing 3D window
     * hole loops with live WindowStore values.
     */
    function compileWall(rawWall) {
        const zBottom = Number(rawWall.zBottom !== undefined ? rawWall.zBottom : rawWall.yBottom) || 0;
        const zTop = Number(rawWall.zTop !== undefined ? rawWall.zTop : rawWall.yTop) || 2800;
        const heightMm = zTop - zBottom;
        const rawSides = Array.isArray(rawWall.sides) ? rawWall.sides : [];

        const resolvedOpenings = resolveWallOpenings(rawWall);
        const activeOpeningsById = {};
        resolvedOpenings.forEach(op => {
            if (op.active) activeOpeningsById[op.id] = op;
        });

        const compiledSides = rawSides.map((s, idx) => {
            const metrics = computeSideMetrics(s.p1, s.p2, s.normal);
            const [x1, y1] = metrics.p1;
            const [x2, y2] = metrics.p2;

            // Use the explicit 3D outerLoop from data/walls.js (which includes 3D doorway notches)
            const outerLoop3D = Array.isArray(s.outerLoop)
                ? s.outerLoop.map(pt => [Number(pt[0]), Number(pt[1]), Number(pt[2])])
                : [
                    [x1, y1, zBottom],
                    [x2, y2, zBottom],
                    [x2, y2, zTop],
                    [x1, y1, zTop]
                ];

            // Synchronize explicit 3D holes from data/walls.js with live WindowStore coordinates
            let holes3D = [];
            if (Array.isArray(s.holes) && s.holes.length > 0) {
                s.holes.forEach(rawHole => {
                    const liveOp = activeOpeningsById[rawHole.id];
                    if (liveOp) {
                        const sideY = s.p1 ? Number(s.p1[1]) : 0;
                        const sideX = s.p1 ? Number(s.p1[0]) : 0;
                        const isHoriz = Math.abs(metrics.tangent[0]) >= Math.abs(metrics.tangent[1]);
                        const sideHoleLoop = isHoriz
                            ? [
                                [liveOp.start, sideY, liveOp.zMin],
                                [liveOp.end, sideY, liveOp.zMin],
                                [liveOp.end, sideY, liveOp.zMax],
                                [liveOp.start, sideY, liveOp.zMax]
                            ]
                            : [
                                [sideX, liveOp.start, liveOp.zMin],
                                [sideX, liveOp.end, liveOp.zMin],
                                [sideX, liveOp.end, liveOp.zMax],
                                [sideX, liveOp.start, liveOp.zMax]
                            ];
                        holes3D.push({
                            id: liveOp.id,
                            name: liveOp.name,
                            kind: rawHole.kind || liveOp.kind,
                            start: liveOp.start,
                            end: liveOp.end,
                            widthMm: liveOp.widthMm,
                            heightMm: liveOp.heightMm,
                            sillMm: liveOp.sillMm,
                            zMin: liveOp.zMin,
                            zMax: liveOp.zMax,
                            yMin: liveOp.zMin,
                            yMax: liveOp.zMax,
                            loop: sideHoleLoop,
                            loop3D: sideHoleLoop
                        });
                    } else if (!WindowStore || !WindowStore.get(rawHole.id)) {
                        const loop = Array.isArray(rawHole.loop)
                            ? rawHole.loop.map(pt => [Number(pt[0]), Number(pt[1]), Number(pt[2])])
                            : [];
                        holes3D.push({
                            id: rawHole.id,
                            name: rawHole.id,
                            kind: rawHole.kind || 'window',
                            loop,
                            loop3D: loop
                        });
                    }
                });

                // If Master Bedroom option swapped O15 <-> O11_1 on UW_NORTH_MAIN, include active O11_1
                if (rawWall.id === 'UW_NORTH_MAIN' && activeOpeningsById['O11_1'] && !holes3D.some(h => h.id === 'O11_1')) {
                    const op11 = activeOpeningsById['O11_1'];
                    const sideY = s.p1 ? Number(s.p1[1]) : 0;
                    const sideHoleLoop = [
                        [op11.start, sideY, op11.zMin],
                        [op11.end, sideY, op11.zMin],
                        [op11.end, sideY, op11.zMax],
                        [op11.start, sideY, op11.zMax]
                    ];
                    holes3D.push({
                        id: op11.id,
                        name: op11.name,
                        kind: op11.kind,
                        start: op11.start,
                        end: op11.end,
                        widthMm: op11.widthMm,
                        heightMm: op11.heightMm,
                        sillMm: op11.sillMm,
                        zMin: op11.zMin,
                        zMax: op11.zMax,
                        yMin: op11.zMin,
                        yMax: op11.zMax,
                        loop: sideHoleLoop,
                        loop3D: sideHoleLoop
                    });
                }
            }

            const plasterThicknessMm = Math.max(0, Number(s.plasterThicknessMm) || 0);
            const plasterOffsetX = Math.round(plasterThicknessMm * metrics.normal[0] * 100) / 100;
            const plasterOffsetY = Math.round(plasterThicknessMm * metrics.normal[1] * 100) / 100;
            const plasterP1 = [metrics.p1[0] + plasterOffsetX, metrics.p1[1] + plasterOffsetY];
            const plasterP2 = [metrics.p2[0] + plasterOffsetX, metrics.p2[1] + plasterOffsetY];
            const plasterOuterLoop3D = outerLoop3D.map(pt => [pt[0] + plasterOffsetX, pt[1] + plasterOffsetY, pt[2]]);

            return {
                id: s.id || `${rawWall.id}_SIDE_${idx}`,
                wallId: rawWall.id,
                wallName: rawWall.name,
                floor: rawWall.floor,
                category: rawWall.category,
                role: s.role || 'interior',
                material: s.material || 'plaster_white',
                materialLabel: s.materialLabel || s.material || 'Plaster',
                plasterThicknessMm,
                plasterP1,
                plasterP2,
                plasterOuterLoop3D,
                p1: metrics.p1,
                p2: metrics.p2,
                lengthMm: metrics.lengthMm,
                tangent: metrics.tangent,
                normal: metrics.normal,
                midpoint2D: metrics.midpoint2D,
                zBottom,
                zTop,
                yBottom: zBottom,
                yTop: zTop,
                heightMm,
                outerLoop: outerLoop3D,
                outerLoop3D,
                holes: holes3D,
                holes3D
            };
        });

        const sideA = compiledSides[0];
        const sideB = compiledSides[1];

        // Compute geometric perpendicular distance between sideA and sideB along sideA.normal
        let geomThicknessMm = 120;
        if (sideA && sideB) {
            const dxAB = sideA.p1[0] - sideB.p1[0];
            const dyAB = sideA.p1[1] - sideB.p1[1];
            geomThicknessMm = Math.round(Math.abs(dxAB * sideA.normal[0] + dyAB * sideA.normal[1]));
        }

        const hasExplicitThickness = rawWall.thickness !== undefined && rawWall.thickness !== null && Number.isFinite(Number(rawWall.thickness));
        const targetThicknessMm = hasExplicitThickness ? Number(rawWall.thickness) : geomThicknessMm;
        const isMultiSegmentRing = Array.isArray(rawWall.outerPolygon2D) && rawWall.outerPolygon2D.length >= 3;
        const isMultiSideWall = compiledSides.length > 2 || (Array.isArray(rawWall.footprint2D) && rawWall.footprint2D.length > 4);

        // If rawWall.thickness was explicitly edited and differs from the distance between sideA and sideB,
        // shift the movable side so that the 3D B-Rep geometry matches rawWall.thickness.
        // For exterior walls, never move sideA (exterior face); move sideB (interior face) instead.
        if (!isMultiSegmentRing && !isMultiSideWall && sideA && sideB && hasExplicitThickness && Math.abs(targetThicknessMm - geomThicknessMm) > 0.5) {
            const deltaMm = targetThicknessMm - geomThicknessMm;
            const moveInterior = rawWall.category === 'exterior';
            const targetSide = moveInterior ? sideB : sideA;
            const dirSign = moveInterior ? -1 : 1;
            const shiftX = Math.round(deltaMm * sideA.normal[0] * dirSign * 100) / 100;
            const shiftY = Math.round(deltaMm * sideA.normal[1] * dirSign * 100) / 100;

            targetSide.p1 = [targetSide.p1[0] + shiftX, targetSide.p1[1] + shiftY];
            targetSide.p2 = [targetSide.p2[0] + shiftX, targetSide.p2[1] + shiftY];
            targetSide.midpoint2D = [
                (targetSide.p1[0] + targetSide.p2[0]) / 2,
                (targetSide.p1[1] + targetSide.p2[1]) / 2
            ];
            targetSide.outerLoop = targetSide.outerLoop.map(pt => [pt[0] + shiftX, pt[1] + shiftY, pt[2]]);
            targetSide.outerLoop3D = targetSide.outerLoop;
            targetSide.holes = targetSide.holes.map(h => {
                const shiftedLoop = (h.loop || []).map(pt => [pt[0] + shiftX, pt[1] + shiftY, pt[2]]);
                return Object.assign({}, h, { loop: shiftedLoop, loop3D: shiftedLoop });
            });
            targetSide.holes3D = targetSide.holes;
            if (targetSide.plasterP1 && targetSide.plasterP2) {
                targetSide.plasterP1 = [targetSide.plasterP1[0] + shiftX, targetSide.plasterP1[1] + shiftY];
                targetSide.plasterP2 = [targetSide.plasterP2[0] + shiftX, targetSide.plasterP2[1] + shiftY];
                targetSide.plasterOuterLoop3D = targetSide.outerLoop3D.map(pt => [
                    pt[0] + Math.round((targetSide.plasterThicknessMm || 0) * targetSide.normal[0] * 100) / 100,
                    pt[1] + Math.round((targetSide.plasterThicknessMm || 0) * targetSide.normal[1] * 100) / 100,
                    pt[2]
                ]);
            }
        }

        const footprint2D = isMultiSegmentRing
            ? rawWall.outerPolygon2D.map(pt => [Number(pt[0]), Number(pt[1])])
            : (Array.isArray(rawWall.footprint2D) && rawWall.footprint2D.length >= 4
                ? rawWall.footprint2D.map(pt => [Number(pt[0]), Number(pt[1])])
                : ((sideA && sideB) ? [sideA.p1, sideA.p2, sideB.p1, sideB.p2] : []));

        const allX = footprint2D.map(pt => pt[0]);
        const allY = footprint2D.map(pt => pt[1]);
        const minX = allX.length ? Math.min(...allX) : (rawWall.x1 || 0);
        const maxX = allX.length ? Math.max(...allX) : (rawWall.x2 || 0);
        const minY = allY.length ? Math.min(...allY) : (rawWall.y1 !== undefined ? rawWall.y1 : (rawWall.z1 || 0));
        const maxY = allY.length ? Math.max(...allY) : (rawWall.y2 !== undefined ? rawWall.y2 : (rawWall.z2 || 0));

        const rawAxis = rawWall.axis === 'z' ? 'y' : rawWall.axis;
        const axis = rawAxis || ((maxX - minX >= maxY - minY) ? 'x' : 'y');

        // Compute plastered exterior/interior face bounds along the wall's cross-axis
        let eastPlasterMm = 0, westPlasterMm = 0, northPlasterMm = 0, southPlasterMm = 0;
        compiledSides.forEach(s => {
            const pMm = Number(s.plasterThicknessMm) || 0;
            if (pMm <= 0) return;
            if (s.normal[0] < -0.5) eastPlasterMm = Math.max(eastPlasterMm, pMm);
            if (s.normal[0] > 0.5) westPlasterMm = Math.max(westPlasterMm, pMm);
            if (s.normal[1] < -0.5) northPlasterMm = Math.max(northPlasterMm, pMm);
            if (s.normal[1] > 0.5) southPlasterMm = Math.max(southPlasterMm, pMm);
        });
        const plasteredX1 = minX - eastPlasterMm;
        const plasteredX2 = maxX + westPlasterMm;
        const plasteredY1 = minY - northPlasterMm;
        const plasteredY2 = maxY + southPlasterMm;
        const totalPlasterThicknessMm = (axis === 'y')
            ? (eastPlasterMm + westPlasterMm)
            : (northPlasterMm + southPlasterMm);

        return {
            id: rawWall.id,
            name: rawWall.name,
            floor: rawWall.floor,
            category: rawWall.category,
            axis,
            x1: minX,
            y1: minY,
            x2: maxX,
            y2: maxY,
            z1: minY, // backward-compatible alias for 2D floor plan consumers
            z2: maxY, // backward-compatible alias for 2D floor plan consumers
            plasteredX1,
            plasteredX2,
            plasteredY1,
            plasteredY2,
            plasteredZ1: plasteredY1,
            plasteredZ2: plasteredY2,
            totalPlasterThicknessMm,
            thickness: targetThicknessMm,
            plasteredThickness: targetThicknessMm + totalPlasterThicknessMm,
            geometricThicknessMm: geomThicknessMm,
            zBottom,
            zTop,
            yBottom: zBottom, // backward-compatible alias
            yTop: zTop,       // backward-compatible alias
            heightMm,
            rooms: rawWall.rooms || '',
            specs: rawWall.specs || '',
            sides: compiledSides,
            sideA,
            sideB,
            footprint2D,
            solidPolygons2D: Array.isArray(rawWall.solidPolygons2D) ? rawWall.solidPolygons2D : null,
            collisionBoxes2D: Array.isArray(rawWall.collisionBoxes2D) ? rawWall.collisionBoxes2D : null,
            outerPolygon2D: isMultiSegmentRing ? rawWall.outerPolygon2D.map(pt => [Number(pt[0]), Number(pt[1])]) : null,
            innerPolygon2D: Array.isArray(rawWall.innerPolygon2D) ? rawWall.innerPolygon2D.map(pt => [Number(pt[0]), Number(pt[1])]) : null,
            openings: resolvedOpenings,
            doors: Array.isArray(rawWall.doors) ? rawWall.doors : []
        };
    }

    /**
     * Intersect two 2D infinite lines (defined by p1->p2) to keep adjacent exterior
     * wall miter corners watertight when a wall's thickness is modified.
     */
    function intersect2DLines(a1, a2, b1, b2) {
        const x1 = a1[0], y1 = a1[1], x2 = a2[0], y2 = a2[1];
        const x3 = b1[0], y3 = b1[1], x4 = b2[0], y4 = b2[1];
        const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
        if (Math.abs(denom) < 1e-6) return null;
        const px = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / denom;
        const py = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / denom;
        return [Math.round(px * 100) / 100, Math.round(py * 100) / 100];
    }

    function updateSideEndpoint(side, whichEnd, newPt) {
        const oldPt = side[whichEnd];
        if (!oldPt) return;
        const dx = newPt[0] - oldPt[0];
        const dy = newPt[1] - oldPt[1];
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;

        side[whichEnd] = [newPt[0], newPt[1]];
        side.lengthMm = Math.hypot(side.p2[0] - side.p1[0], side.p2[1] - side.p1[1]);
        side.midpoint2D = [(side.p1[0] + side.p2[0]) / 2, (side.p1[1] + side.p2[1]) / 2];
        side.outerLoop = side.outerLoop.map(pt => {
            if (Math.abs(pt[0] - oldPt[0]) < 1 && Math.abs(pt[1] - oldPt[1]) < 1) {
                return [newPt[0], newPt[1], pt[2]];
            }
            return pt;
        });
        side.outerLoop3D = side.outerLoop;
    }

    function reconcileMiterCornersForFloor(compiledWalls) {
        const extWalls = compiledWalls.filter(w => w.category === 'exterior' && w.sideA && w.sideB);
        if (extWalls.length < 2) return compiledWalls;

        for (let i = 0; i < extWalls.length; i++) {
            const curr = extWalls[i];
            const next = extWalls[(i + 1) % extWalls.length];
            const cornerA = intersect2DLines(curr.sideA.p1, curr.sideA.p2, next.sideA.p1, next.sideA.p2);
            if (cornerA) {
                updateSideEndpoint(curr.sideA, 'p2', cornerA);
                updateSideEndpoint(next.sideA, 'p1', cornerA);
            }
        }

        extWalls.forEach(w => {
            w.footprint2D = [w.sideA.p1, w.sideA.p2, w.sideB.p1, w.sideB.p2];
            const allX = w.footprint2D.map(pt => pt[0]);
            const allY = w.footprint2D.map(pt => pt[1]);
            w.x1 = Math.min(...allX);
            w.x2 = Math.max(...allX);
            w.y1 = Math.min(...allY);
            w.y2 = Math.max(...allY);
            w.z1 = w.y1;
            w.z2 = w.y2;
        });

        return compiledWalls;
    }

    /**
     * Build an SVG path string "M x0 y0 L x1 y1 ... Z M hx0 hy0 ... Z" from a projected
     * 3D outerLoop and array of 3D hole loops in SVG elevation coordinates.
     */
    function buildElevationSvgPathFromLoops(outerLoop3D, holes3D, rightDir, scale, xShiftMm) {
        function loopToSubpath(loop3D) {
            if (!Array.isArray(loop3D) || loop3D.length < 3) return '';
            const pts = loop3D.map(pt => {
                const uMm = dot3([pt[0], pt[1], 0], rightDir) + (xShiftMm || 0);
                const sx = Math.round(uMm * scale * 100) / 100;
                const sy = Math.round(-pt[2] * scale * 100) / 100;
                return `${sx},${sy}`;
            });
            return `M ${pts.join(' L ')} Z`;
        }

        const parts = [loopToSubpath(outerLoop3D)];
        if (Array.isArray(holes3D)) {
            holes3D.forEach(h => {
                const sub = loopToSubpath(h.loop || h.loop3D);
                if (sub) parts.push(sub);
            });
        }
        return parts.filter(Boolean).join(' ');
    }

    const WallService = {
        getWalls: function (filter) {
            const rawList = (wallsData && Array.isArray(wallsData.walls)) ? wallsData.walls : [];
            const floors = ['basement', 'ground', 'first'];
            let allCompiled = [];
            floors.forEach(fl => {
                const floorWalls = rawList.filter(w => w.floor === fl).map(compileWall);
                reconcileMiterCornersForFloor(floorWalls);
                allCompiled = allCompiled.concat(floorWalls);
            });
            const bandOrOtherWalls = rawList
                .filter(w => w.floor !== 'basement' && w.floor !== 'ground' && w.floor !== 'first')
                .map(compileWall);
            allCompiled = allCompiled.concat(bandOrOtherWalls);

            if (filter && filter.floor) {
                allCompiled = allCompiled.filter(w => w.floor === filter.floor);
            }
            if (filter && filter.category) {
                allCompiled = allCompiled.filter(w => w.category === filter.category);
            }
            return allCompiled;
        },

        getWallById: function (wallId) {
            const all = this.getWalls();
            return all.find(w => w.id === wallId) || null;
        },

        /**
         * Slice all walls on a floor with the horizontal plane Z = floorDatumZ + cutHeightMm
         * (default cutHeightMm = 1,200 mm).
         *
         * For every wall, we intersect its 3D outerLoop (which notches over doors) and 3D holes
         * (windows) with the horizontal plane Z = zSlice, producing:
         * - solidPolygons2D: exact 2D [x, y] polygons of the solid wall segments at Z = zSlice
         * - cutOpeningsAtSlice: exact doorway/window gaps cut out of the wall at Z = zSlice
         * - plasterSegments2D: exact 2D plaster line & band segments for sides with plasterThicknessMm > 0
         */
        getFloorPlanSlice: function (floor, cutHeightMm = 1200) {
            const floorDatumZ = (floor === 'first') ? 3430 : ((floor === 'basement') ? -2470 : 0);
            const zSlice = floorDatumZ + cutHeightMm;
            const rawExterior = this.getWalls({ floor, category: 'exterior' });
            const rawInternal = this.getWalls({ floor, category: 'internal' });
            const allFloorWalls = rawExterior.concat(rawInternal);

            function subtractIntervalList(intervals, cutStart, cutEnd) {
                const c0 = Math.min(cutStart, cutEnd);
                const c1 = Math.max(cutStart, cutEnd);
                if (c1 - c0 <= 0.5) return intervals;
                const next = [];
                intervals.forEach(([a, b]) => {
                    if (c1 <= a + 0.5 || c0 >= b - 0.5) {
                        next.push([a, b]);
                    } else {
                        if (c0 > a + 0.5) next.push([a, c0]);
                        if (c1 < b - 0.5) next.push([c1, b]);
                    }
                });
                return next;
            }

            // 1. Collect solid 2D rectangles of all internal walls on the floor
            const internalRects = [];
            rawInternal.forEach(w => {
                if (Array.isArray(w.collisionBoxes2D) && w.collisionBoxes2D.length > 0) {
                    w.collisionBoxes2D.forEach(box => {
                        internalRects.push({
                            wallId: w.id,
                            axis: w.axis,
                            x1: Math.min(box.x0, box.x1),
                            y1: Math.min(box.y0, box.y1),
                            x2: Math.max(box.x0, box.x1),
                            y2: Math.max(box.y0, box.y1)
                        });
                    });
                } else if (Array.isArray(w.solidPolygons2D) && w.solidPolygons2D.length > 0) {
                    w.solidPolygons2D.forEach(poly => {
                        const xs = poly.map(p => p[0]);
                        const ys = poly.map(p => p[1]);
                        internalRects.push({
                            wallId: w.id,
                            axis: w.axis,
                            x1: Math.min(...xs),
                            y1: Math.min(...ys),
                            x2: Math.max(...xs),
                            y2: Math.max(...ys)
                        });
                    });
                } else {
                    internalRects.push({
                        wallId: w.id,
                        axis: w.axis,
                        x1: w.x1,
                        y1: w.y1,
                        x2: w.x2,
                        y2: w.y2
                    });
                }
            });

            // 2. Collect all plastered side records across the floor
            const plasterSides = [];
            allFloorWalls.forEach(w => {
                if (!Array.isArray(w.sides)) return;
                w.sides.forEach(side => {
                    const pThick = Number(side.plasterThicknessMm) || 0;
                    if (pThick <= 0) return;

                    const isHoriz = Math.abs(side.normal[1]) >= Math.abs(side.normal[0]);
                    const sideAxis = isHoriz ? 'x' : 'y';
                    const nDir = isHoriz ? side.normal[1] : side.normal[0];
                    const baseCoord = isHoriz ? side.p1[1] : side.p1[0];
                    const offsetCoord = baseCoord + nDir * pThick;

                    // Cut out floor-level openings (zMin <= floorDatumZ + 50, such as terrace doors O5 or entrance doors)
                    const floorLevelHoles = (side.holes3D || []).filter(h => {
                        const loop = Array.isArray(h) ? h : (h && (h.loop3D || h.loop));
                        if (!Array.isArray(loop) || loop.length === 0) return false;
                        const minZ = Math.min(...loop.map(pt => pt[2]));
                        return minZ <= floorDatumZ + 50;
                    });
                    const sideScan = sliceFace3DAtElevation(side.outerLoop3D, floorLevelHoles, sideAxis, zSlice);
                    const intervals = sideScan.solidIntervals.map(([a, b]) => [a, b]);

                    const rawMin = Math.min(side.p1[isHoriz ? 0 : 1], side.p2[isHoriz ? 0 : 1]);
                    const rawMax = Math.max(side.p1[isHoriz ? 0 : 1], side.p2[isHoriz ? 0 : 1]);

                    plasterSides.push({
                        wallId: w.id,
                        sideId: side.id,
                        normal: side.normal,
                        isHoriz,
                        nDir,
                        pThick,
                        baseCoord,
                        offsetCoord,
                        bandMin: Math.min(baseCoord, offsetCoord),
                        bandMax: Math.max(baseCoord, offsetCoord),
                        rawMin,
                        rawMax,
                        intervals
                    });
                });
            });

            // 3. Extend plastered faces across flush perpendicular internal wall end-caps (L-corners & T-junctions)
            plasterSides.forEach(ps => {
                if (ps.intervals.length === 0) return;
                internalRects.forEach(rect => {
                    if (rect.wallId === ps.wallId) return;
                    const rectIsHoriz = (rect.axis === 'x');
                    if (rectIsHoriz === ps.isHoriz) return;

                    if (ps.isHoriz) {
                        const flushEdge = (ps.nDir > 0) ? rect.y2 : rect.y1;
                        if (Math.abs(flushEdge - ps.baseCoord) <= 1) {
                            const alreadyCovered = plasterSides.some(other =>
                                other !== ps && other.isHoriz && other.nDir === ps.nDir &&
                                Math.abs(other.baseCoord - ps.baseCoord) <= 1 &&
                                other.rawMin < rect.x2 - 1 && other.rawMax > rect.x1 + 1
                            );
                            if (alreadyCovered) return;

                            if (Math.abs(rect.x2 - ps.rawMin) <= 1 && Math.abs(ps.intervals[0][0] - ps.rawMin) <= 1) {
                                ps.intervals[0][0] = rect.x1;
                                ps.rawMin = rect.x1;
                            }
                            const lastIdx = ps.intervals.length - 1;
                            if (Math.abs(rect.x1 - ps.rawMax) <= 1 && Math.abs(ps.intervals[lastIdx][1] - ps.rawMax) <= 1) {
                                ps.intervals[lastIdx][1] = rect.x2;
                                ps.rawMax = rect.x2;
                            }
                        }
                    } else {
                        const flushEdge = (ps.nDir > 0) ? rect.x2 : rect.x1;
                        if (Math.abs(flushEdge - ps.baseCoord) <= 1) {
                            const alreadyCovered = plasterSides.some(other =>
                                other !== ps && !other.isHoriz && other.nDir === ps.nDir &&
                                Math.abs(other.baseCoord - ps.baseCoord) <= 1 &&
                                other.rawMin < rect.y2 - 1 && other.rawMax > rect.y1 + 1
                            );
                            if (alreadyCovered) return;

                            if (Math.abs(rect.y2 - ps.rawMin) <= 1 && Math.abs(ps.intervals[0][0] - ps.rawMin) <= 1) {
                                ps.intervals[0][0] = rect.y1;
                                ps.rawMin = rect.y1;
                            }
                            const lastIdx = ps.intervals.length - 1;
                            if (Math.abs(rect.y1 - ps.rawMax) <= 1 && Math.abs(ps.intervals[lastIdx][1] - ps.rawMax) <= 1) {
                                ps.intervals[lastIdx][1] = rect.y2;
                                ps.rawMax = rect.y2;
                            }
                        }
                    }
                });
            });

            // 4. Trim intervals against solid internal wall bodies and perpendicular plastered sides (Concave corners & T-junctions)
            plasterSides.forEach(ps => {
                internalRects.forEach(rect => {
                    if (rect.wallId === ps.wallId) return;
                    if (ps.isHoriz) {
                        if (rect.y1 < ps.bandMax - 0.5 && rect.y2 > ps.bandMin + 0.5) {
                            ps.intervals = subtractIntervalList(ps.intervals, rect.x1, rect.x2);
                        }
                    } else {
                        if (rect.x1 < ps.bandMax - 0.5 && rect.x2 > ps.bandMin + 0.5) {
                            ps.intervals = subtractIntervalList(ps.intervals, rect.y1, rect.y2);
                        }
                    }
                });

                plasterSides.forEach(other => {
                    if (other.isHoriz === ps.isHoriz) return;
                    if (
                        other.rawMin < ps.bandMax - 0.5 &&
                        other.rawMax > ps.bandMin + 0.5 &&
                        ps.rawMin < other.bandMax - 0.5 &&
                        ps.rawMax > other.bandMin + 0.5
                    ) {
                        ps.intervals = subtractIntervalList(ps.intervals, other.bandMin, other.bandMax);
                    }
                });
            });

            // 5. Build raw segment objects and miter 270° convex (reflex) corners so plaster lines meet at (baseX + nX*pThick, baseY + nY*pThick)
            const rawSegments = [];
            plasterSides.forEach(ps => {
                ps.intervals.forEach(([cStart, cEnd]) => {
                    if (cEnd - cStart <= 1) return;
                    rawSegments.push({
                        wallId: ps.wallId,
                        sideId: ps.sideId,
                        isHoriz: ps.isHoriz,
                        nDir: ps.nDir,
                        normal: ps.normal,
                        thicknessMm: ps.pThick,
                        baseCoord: ps.baseCoord,
                        offsetCoord: ps.offsetCoord,
                        wStart: cStart,
                        wEnd: cEnd,
                        pStart: cStart,
                        pEnd: cEnd
                    });
                });
            });

            const horizSegs = rawSegments.filter(s => s.isHoriz);
            const vertSegs = rawSegments.filter(s => !s.isHoriz);
            horizSegs.forEach(h => {
                vertSegs.forEach(v => {
                    // Check if horizontal segment endpoint meets vertical segment baseX, and vertical endpoint meets horizontal baseY
                    const hAtStart = Math.abs(h.wStart - v.baseCoord) <= 1;
                    const hAtEnd = Math.abs(h.wEnd - v.baseCoord) <= 1;
                    const vAtStart = Math.abs(v.wStart - h.baseCoord) <= 1;
                    const vAtEnd = Math.abs(v.wEnd - h.baseCoord) <= 1;
                    if (!(hAtStart || hAtEnd) || !(vAtStart || vAtEnd)) return;

                    // Convex corner condition: each segment extends into the opposite side of the other's outward normal
                    const horizBehindVert = (hAtStart && v.nDir < 0) || (hAtEnd && v.nDir > 0);
                    const vertBehindHoriz = (vAtStart && h.nDir < 0) || (vAtEnd && h.nDir > 0);
                    if (horizBehindVert && vertBehindHoriz) {
                        if (hAtStart) h.pStart = v.offsetCoord;
                        if (hAtEnd) h.pEnd = v.offsetCoord;
                        if (vAtStart) v.pStart = h.offsetCoord;
                        if (vAtEnd) v.pEnd = h.offsetCoord;
                    }
                });
            });

            const plasterSegmentsByWallId = {};
            rawSegments.forEach(s => {
                if (!plasterSegmentsByWallId[s.wallId]) plasterSegmentsByWallId[s.wallId] = [];
                if (s.isHoriz) {
                    plasterSegmentsByWallId[s.wallId].push({
                        wallId: s.wallId,
                        sideId: s.sideId,
                        axis: 'x',
                        normal: s.normal,
                        thicknessMm: s.thicknessMm,
                        wallLine: [[s.wStart, s.baseCoord], [s.wEnd, s.baseCoord]],
                        plasterLine: [[s.pStart, s.offsetCoord], [s.pEnd, s.offsetCoord]],
                        polygon2D: [
                            [s.wStart, s.baseCoord],
                            [s.wEnd, s.baseCoord],
                            [s.pEnd, s.offsetCoord],
                            [s.pStart, s.offsetCoord]
                        ]
                    });
                } else {
                    plasterSegmentsByWallId[s.wallId].push({
                        wallId: s.wallId,
                        sideId: s.sideId,
                        axis: 'y',
                        normal: s.normal,
                        thicknessMm: s.thicknessMm,
                        wallLine: [[s.baseCoord, s.wStart], [s.baseCoord, s.wEnd]],
                        plasterLine: [[s.offsetCoord, s.pStart], [s.offsetCoord, s.pEnd]],
                        polygon2D: [
                            [s.baseCoord, s.wStart],
                            [s.offsetCoord, s.pStart],
                            [s.offsetCoord, s.pEnd],
                            [s.baseCoord, s.wEnd]
                        ]
                    });
                }
            });

            function sliceWall(w) {
                const slicedOpenings = w.openings.filter(op => op.active && op.zMin <= zSlice && op.zMax >= zSlice);
                const plasterSegments2D = plasterSegmentsByWallId[w.id] || [];
                if (Array.isArray(w.solidPolygons2D) && w.solidPolygons2D.length > 0) {
                    const inSlice = (zSlice >= w.zBottom && zSlice <= w.zTop);
                    return Object.assign({}, w, {
                        zSlice,
                        ySlice: zSlice,
                        slicedOpenings,
                        solidIntervalsAtSlice: inSlice ? [[w.y1, w.y2]] : [],
                        cutOpeningsAtSlice: [],
                        solidPolygons2D: inSlice ? w.solidPolygons2D : [],
                        plasterSegments2D: inSlice ? plasterSegments2D : []
                    });
                }

                const scan = w.sideA
                    ? sliceFace3DAtElevation(w.sideA.outerLoop3D, w.sideA.holes3D, w.axis, zSlice)
                    : { solidIntervals: [], cutOpenings: [] };

                // Build exact 2D [x, y] polygons for each solid interval along walls
                const solidPolygons2D = scan.solidIntervals.map(([cStart, cEnd]) => {
                    if (w.axis === 'y' || w.axis === 'z') {
                        return [[w.x1, cStart], [w.x2, cStart], [w.x2, cEnd], [w.x1, cEnd]];
                    }
                    return [[cStart, w.y1], [cEnd, w.y1], [cEnd, w.y2], [cStart, w.y2]];
                });

                return Object.assign({}, w, {
                    zSlice,
                    ySlice: zSlice,
                    slicedOpenings,
                    solidIntervalsAtSlice: scan.solidIntervals,
                    cutOpeningsAtSlice: scan.cutOpenings,
                    solidPolygons2D,
                    plasterSegments2D
                });
            }

            const exteriorWalls = rawExterior.map(sliceWall);
            const internalWalls = rawInternal.map(sliceWall);

            const outerPolygon2D = exteriorWalls.map(w => w.sideA.p1);
            const innerPolygon2D = exteriorWalls.map(w => w.sideB.p2);

            return {
                floor,
                floorDatumZ,
                floorDatumY: floorDatumZ,
                cutHeightMm,
                zSlice,
                ySlice: zSlice,
                exteriorWalls,
                internalWalls,
                outerPolygon2D,
                innerPolygon2D
            };
        },

        /**
         * Project all visible 3D wall faces onto an elevation view using:
         * 1. Back-face culling: dot(side.normal, view.lookDir) < 0
         * 2. Direct 3D orthographic vertex projection of side.outerLoop3D + side.holes3D
         *    onto (u, z) where u = dot([x, y, 0], rightDir) and v = -z
         * 3. Front-to-back 3D occlusion culling: faces completely hidden behind closer
         *    foreground walls (smaller depthMm along lookDir) are culled geometrically
         * 4. Back-to-front painter's order sorting (depthMm descending)
         */
        getVisibleFacesForView: function (viewIdOrConfig) {
            const preset = (typeof viewIdOrConfig === 'string')
                ? (VIEW_CAMERA_PRESETS[viewIdOrConfig] || VIEW_CAMERA_PRESETS.north_facade)
                : Object.assign({}, VIEW_CAMERA_PRESETS.north_facade, viewIdOrConfig || {});

            const lookDir = preset.lookDir || [0, 1, 0];
            const rightDir = preset.rightDir || [1, 0, 0];
            const roleFilter = preset.role || 'exterior';
            const scale = preset.svgScale || 0.1;

            const DEFAULT_SVG_GROUP_BY_WALL_ID = {
                EW_NORTH_RECESSED: 'ground-recessed-facade',
                EW_GARAGE_NORTH: 'ground-garage-volume',
                UW_TERRACE_BACK: 'upper-terrace',
                UW_NORTH_MAIN: 'upper-timber-facade'
            };

            const allWalls = this.getWalls();
            const candidateFaces = [];

            allWalls.forEach(wall => {
                wall.sides.forEach(side => {
                    if (roleFilter && side.role !== roleFilter) return;

                    const facingCos = dot3(side.normal, lookDir);
                    if (facingCos >= -1e-3) return;

                    if (!Array.isArray(side.outerLoop3D) || side.outerLoop3D.length < 3) return;

                    // Project actual 3D vertices of outerLoop3D onto (u, z) and camera depth along lookDir
                    const uCoords = side.outerLoop3D.map(pt => dot3([pt[0], pt[1], 0], rightDir));
                    const zCoords = side.outerLoop3D.map(pt => Number(pt[2]) || 0);
                    const depthCoords = side.outerLoop3D.map(pt => dot3(pt, lookDir));

                    const xMinMm = Math.min(...uCoords);
                    const xMaxMm = Math.max(...uCoords);
                    const zMinMm = Math.min(...zCoords);
                    const zMaxMm = Math.max(...zCoords);
                    const lengthMm = Math.round(xMaxMm - xMinMm);
                    const heightMm = Math.round(zMaxMm - zMinMm);
                    if (lengthMm <= 0 || heightMm <= 0) return;

                    const depthMm = Math.round((depthCoords.reduce((acc, d) => acc + d, 0) / depthCoords.length) * 100) / 100;

                    const svgX = Math.round(xMinMm * scale * 100) / 100;
                    const svgY = Math.round(-zMaxMm * scale * 100) / 100;
                    const svgWidth = Math.round(lengthMm * scale * 100) / 100;
                    const svgHeight = Math.round(heightMm * scale * 100) / 100;

                    // Project 3D outerLoop3D + 3D holes3D directly into SVG path (no facadeBounds overrides)
                    const svgPathD = buildElevationSvgPathFromLoops(
                        side.outerLoop3D,
                        side.holes3D,
                        rightDir,
                        scale,
                        0
                    );

                    // Compute any 3D corner jamb returns exposed by corner window notches on this wall
                    const jambReturns = [];
                    const p1u = dot3([side.p1[0], side.p1[1], 0], rightDir);
                    const p2u = dot3([side.p2[0], side.p2[1], 0], rightDir);
                    const wallSpanMaxU = Math.max(p1u, p2u);
                    const fixedY = side.p1[1];
                    const fixedX = side.p1[0];
                    const isHoriz = Math.abs(rightDir[0]) >= Math.abs(rightDir[1]);

                    if (Array.isArray(wall.openings)) {
                        wall.openings.forEach(op => {
                            if (!op.active) return;
                            // If a corner window ends inside the wall's 3D corner notch, the remaining strip
                            // [op.end .. wallSpanMaxU] at [op.zMin .. op.zMax] is the perpendicular wall's exterior jamb return
                            if (op.end < wallSpanMaxU - 1 && op.end >= xMaxMm - 400 && op.zMin > zMinMm && op.zMax <= zMaxMm) {
                                const jStart = op.end;
                                const jEnd = wallSpanMaxU;
                                const returnLoop3D = isHoriz
                                    ? [
                                        [jStart, fixedY, op.zMin],
                                        [jEnd, fixedY, op.zMin],
                                        [jEnd, fixedY, op.zMax],
                                        [jStart, fixedY, op.zMax]
                                    ]
                                    : [
                                        [fixedX, jStart, op.zMin],
                                        [fixedX, jEnd, op.zMin],
                                        [fixedX, jEnd, op.zMax],
                                        [fixedX, jStart, op.zMax]
                                    ];
                                jambReturns.push({
                                    openingId: op.id,
                                    uMinMm: jStart,
                                    uMaxMm: jEnd,
                                    widthMm: Math.round(jEnd - jStart),
                                    zMinMm: op.zMin,
                                    zMaxMm: op.zMax,
                                    heightMm: Math.round(op.zMax - op.zMin),
                                    loop3D: returnLoop3D,
                                    svgPathD: buildElevationSvgPathFromLoops(returnLoop3D, [], rightDir, scale, 0)
                                });
                            }
                        });
                    }

                    candidateFaces.push({
                        wallId: wall.id,
                        wallName: wall.name,
                        sideId: side.id,
                        floor: wall.floor,
                        role: side.role,
                        material: side.material,
                        materialLabel: side.materialLabel,
                        normal: side.normal,
                        facingCos,
                        depthMm,
                        p1: side.p1,
                        p2: side.p2,
                        zBottom: zMinMm,
                        zTop: zMaxMm,
                        yBottom: zMinMm,
                        yTop: zMaxMm,
                        heightMm,
                        xMinMm,
                        xMaxMm,
                        lengthMm,
                        svgGroupId: (preset.viewId === 'north_facade' && DEFAULT_SVG_GROUP_BY_WALL_ID[wall.id]) || null,
                        svgRect: {
                            x: svgX,
                            y: svgY,
                            width: svgWidth,
                            height: svgHeight
                        },
                        svgPathD,
                        jambReturns,
                        outerLoop: side.outerLoop3D,
                        outerLoop3D: side.outerLoop3D,
                        holes: side.holes3D,
                        holes3D: side.holes3D,
                        rooms: wall.rooms,
                        specs: wall.specs
                    });
                });
            });

            // Sort front-to-back (smallest depthMm along lookDir is closest to viewer) for 3D occlusion culling
            candidateFaces.sort((a, b) => {
                if (Math.abs(a.depthMm - b.depthMm) > 1) {
                    return a.depthMm - b.depthMm;
                }
                return a.xMinMm - b.xMinMm;
            });

            function isOccludedByFrontFaces(cand, frontFaces) {
                const blockers = frontFaces.filter(f =>
                    f.depthMm < cand.depthMm - 1 &&
                    f.zBottom < cand.zTop - 1 &&
                    f.zTop > cand.zBottom + 1 &&
                    f.xMaxMm > cand.xMinMm + 1 &&
                    f.xMinMm < cand.xMaxMm - 1
                );
                if (blockers.length === 0) return false;

                const xPts = new Set([cand.xMinMm, cand.xMaxMm]);
                blockers.forEach(f => {
                    if (f.xMinMm > cand.xMinMm && f.xMinMm < cand.xMaxMm) xPts.add(f.xMinMm);
                    if (f.xMaxMm > cand.xMinMm && f.xMaxMm < cand.xMaxMm) xPts.add(f.xMaxMm);
                });
                const xs = Array.from(xPts).sort((a, b) => a - b);
                for (let i = 0; i + 1 < xs.length; i++) {
                    const x0 = xs[i];
                    const x1 = xs[i + 1];
                    if (x1 - x0 <= 1) continue;
                    const xMid = 0.5 * (x0 + x1);
                    const zIntervals = blockers
                        .filter(f => f.xMinMm <= xMid && f.xMaxMm >= xMid)
                        .map(f => [Math.max(cand.zBottom, f.zBottom), Math.min(cand.zTop, f.zTop)])
                        .filter(iv => iv[1] > iv[0])
                        .sort((a, b) => a[0] - b[0]);
                    if (zIntervals.length === 0) return false;
                    let zCovered = cand.zBottom;
                    for (let j = 0; j < zIntervals.length; j++) {
                        const [zStart, zEnd] = zIntervals[j];
                        if (zStart > zCovered + 1) return false;
                        zCovered = Math.max(zCovered, zEnd);
                    }
                    if (zCovered < cand.zTop - 1) return false;
                }
                return true;
            }

            const visibleFaces = [];
            candidateFaces.forEach(cand => {
                if (!isOccludedByFrontFaces(cand, visibleFaces)) {
                    visibleFaces.push(cand);
                }
            });

            // Sort back-to-front (largest depthMm first) for SVG painter's rendering order
            visibleFaces.sort((a, b) => {
                if (Math.abs(b.depthMm - a.depthMm) > 1) {
                    return b.depthMm - a.depthMm;
                }
                return a.xMinMm - b.xMinMm;
            });

            return visibleFaces;
        },

        computeFacadeWallSpecs: function (viewId) {
            const faces = this.getVisibleFacesForView(viewId);
            const lowerFaces = faces.filter(f => f.floor === 'ground');
            const bandFaces = faces.filter(f => f.floor === 'band');
            const upperFaces = faces.filter(f => f.floor === 'first');

            const lowerLengthMm = lowerFaces.reduce((sum, f) => sum + f.lengthMm, 0);
            const upperSolidSpanMm = upperFaces.reduce((sum, f) => sum + f.lengthMm, 0);

            const bandBottomMm = bandFaces.length ? Math.min(...bandFaces.map(f => f.zBottom)) : Infinity;
            const lowerBottomMm = lowerFaces.length ? Math.min(...lowerFaces.map(f => f.zBottom)) : 0;
            const lowerTopMm = lowerFaces.length ? Math.min(bandBottomMm, Math.max(...lowerFaces.map(f => f.zTop))) : 2800;
            const upperBottomMm = upperFaces.length ? Math.min(...upperFaces.map(f => f.zBottom)) : 3430;
            const upperTopMm = upperFaces.length ? Math.max(...upperFaces.map(f => f.zTop)) : 6130;

            return {
                viewId,
                lowerFaces,
                upperFaces,
                lowerLengthMm,
                lowerBottomMm,
                lowerTopMm,
                lowerBreakdown: lowerFaces.map(f => `${f.lengthMm.toLocaleString()} mm (${f.wallId})`).join(' + '),
                upperLengthMm: upperSolidSpanMm,
                upperBottomMm,
                upperTopMm,
                upperBreakdown: upperFaces.map(f => `${f.lengthMm.toLocaleString()} mm (${f.wallId})`).join(' + ')
            };
        },

        /**
         * Synchronize North Facade SVG wall bodies using true 2D orthographic projection
         * of the 3D B-Rep outerLoop + holes (<path fill-rule="evenodd" d="M ... Z M ... Z">)
         * and 3D corner jamb returns.
         */
        syncNorthFacadeSVG: function (doc) {
            const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
            const faces = this.getVisibleFacesForView('north_facade');
            const specs = this.computeFacadeWallSpecs('north_facade');

            if (!targetDoc) return { faces, specs };

            faces.forEach(face => {
                const groupEl = targetDoc.querySelector(`[data-wall-id="${face.wallId}"]`)
                    || (face.svgGroupId ? targetDoc.getElementById(face.svgGroupId) : null);
                if (!groupEl) return;

                groupEl.setAttribute('data-wall-id', face.wallId);
                groupEl.setAttribute('data-side-id', face.sideId);
                groupEl.setAttribute('data-normal', face.normal.join(','));
                groupEl.setAttribute('data-depth-y', String(face.depthMm));
                groupEl.setAttribute('data-x-range-mm', `${face.xMinMm}..${face.xMaxMm}`);
                groupEl.setAttribute('data-holes-count', String(face.holes3D.length));

                let brepPath = groupEl.querySelector('path[data-brep-wall-surface]');
                const legacyRect = groupEl.querySelector('rect:not([data-keep-rect])');

                if (!brepPath && legacyRect) {
                    brepPath = targetDoc.createElementNS(SVG_NS, 'path');
                    brepPath.setAttribute('data-brep-wall-surface', face.wallId);
                    brepPath.setAttribute('fill-rule', 'evenodd');
                    const fillAttr = legacyRect.getAttribute('fill');
                    const strokeAttr = legacyRect.getAttribute('stroke');
                    const swAttr = legacyRect.getAttribute('stroke-width');
                    const filterAttr = legacyRect.getAttribute('filter');
                    if (fillAttr) brepPath.setAttribute('fill', fillAttr);
                    if (strokeAttr) brepPath.setAttribute('stroke', strokeAttr);
                    if (swAttr) brepPath.setAttribute('stroke-width', swAttr);
                    if (filterAttr) brepPath.setAttribute('filter', filterAttr);
                    groupEl.insertBefore(brepPath, legacyRect);
                    legacyRect.remove();
                }

                if (brepPath) {
                    brepPath.setAttribute('d', face.svgPathD);
                }

                const shadowPath = groupEl.querySelector('path[data-brep-wall-shadow]');
                if (shadowPath) {
                    shadowPath.setAttribute('d', face.svgPathD);
                }

                // Render any 3D corner jamb returns (e.g. 200 mm right jamb of O13a from perpendicular wall UW_WEST)
                if (Array.isArray(face.jambReturns) && face.jambReturns.length > 0) {
                    face.jambReturns.forEach(ret => {
                        const jambEl = groupEl.querySelector(`path[data-brep-jamb-return="${ret.openingId}"]`)
                            || targetDoc.querySelector('path[data-brep-jamb-return]');
                        if (jambEl) {
                            jambEl.setAttribute('d', ret.svgPathD);
                        }
                    });
                }
            });

            return { faces, specs };
        },

        /**
         * Compile a window/door opening into a full 3D CAD / B-Rep object in [x, y, z] coordinates,
         * synchronizing canonical 3D attributes from data/windows.js with any live WindowStore edits.
         *
         * Produces:
         * - outerLoop3D: 4 [x, y, z] vertices on the host wall's exterior plane
         * - setbackLoop3D: 4 [x, y, z] vertices recessed by jambDepthMm (200 mm) into the wall opening
         * - frameFace3D: 3D B-Rep face { outerLoop3D, holes3D, normal, tangent } for the RAL 7021 frame + mullions/pillars
         * - glassPanes3D: array of 3D glass pane loops with 3D casement triangles & HST sliding arrows
         * - jambFaces3D: array of 3D reveal quads (left, right, top) spanning the 200 mm setback + 2D reveal strip loops
         * - sillPlate3D: optional 3D exterior sill loop
         */
        compileWindow3D: function (winOrId) {
            const winId = (typeof winOrId === 'string') ? winOrId : (winOrId && winOrId.id);
            if (!winId) return null;

            const seedMap = (windowsData && (windowsData.defaultWindows || windowsData.windows)) || {};
            const seedWin = seedMap[winId] || {};
            const storeWin = (WindowStore && typeof WindowStore.get === 'function') ? (WindowStore.get(winId) || {}) : {};
            const passedWin = (typeof winOrId === 'object' && winOrId) ? winOrId : {};
            const win = Object.assign({}, seedWin, storeWin, passedWin);

            const rawWallList = (wallsData && Array.isArray(wallsData.walls)) ? wallsData.walls : [];
            const hostWall = rawWallList.find(w => w.id === win.hostWallId)
                || rawWallList.find(w => Array.isArray(w.openings) && w.openings.includes(winId))
                || null;
            const hostWallId = win.hostWallId || (hostWall ? hostWall.id : null);
            const sideA = (hostWall && Array.isArray(hostWall.sides) && hostWall.sides[0]) || null;

            const normal = Array.isArray(win.normal)
                ? win.normal.slice()
                : (sideA && Array.isArray(sideA.normal) ? sideA.normal.slice() : [0, -1, 0]);
            const tangent = Array.isArray(win.tangent)
                ? win.tangent.slice()
                : [-normal[1], normal[0], 0];

            const widthMm = Math.max(0, Number(win.width) || 0);
            const heightMm = Math.max(0, Number(win.height) || 0);
            const zBottom = hostWall ? (Number(hostWall.zBottom) || 0) : (win.floor === 'first' ? 3430 : 0);
            const rawSill = Number(win.sill) || 0;
            const zMin = (win.floor === 'first' && rawSill < zBottom) ? (zBottom + rawSill) : rawSill;
            const zMax = zMin + heightMm;

            const jambDepthMm = Number(win.jambDepth) || 200;
            const frameWidthMm = Number(win.frameWidthMm) || 50;
            const frameDepthMm = Number(win.frameDepthMm) || 80;
            const borderMm = 55; // 55 mm total outer + inner sash border (5.5 SVG units at scale 0.1)

            // Determine 2D [x, y] start point of the window's exterior left edge (u = 0 when viewed from outside)
            const planeX = sideA && sideA.p1 ? Number(sideA.p1[0]) : (Array.isArray(win.outerLoop) && win.outerLoop[0] ? Number(win.outerLoop[0][0]) : 0);
            const planeY = sideA && sideA.p1 ? Number(sideA.p1[1]) : (Array.isArray(win.outerLoop) && win.outerLoop[0] ? Number(win.outerLoop[0][1]) : 0);

            let baseLeft2D;
            if (normal[1] < -0.5) {
                // North wall (normal [0, -1, 0], tangent [1, 0, 0]): left edge is X = win.x
                baseLeft2D = [Number(win.x) || 0, planeY];
            } else if (normal[1] > 0.5) {
                // South wall (normal [0, 1, 0], tangent [-1, 0, 0]): win.x is measured from East outer face X = -285
                const xMin = (Number(win.x) || 0) - 285;
                baseLeft2D = [xMin + widthMm, planeY];
            } else if (normal[0] > 0.5) {
                // West wall (normal [1, 0, 0], tangent [0, 1, 0]): left edge is Y = win.y
                baseLeft2D = [planeX, Number(win.y) || 0];
            } else {
                // East wall (normal [-1, 0, 0], tangent [0, -1, 0]): left edge is Y = win.y + widthMm
                baseLeft2D = [planeX, (Number(win.y) || 0) + widthMm];
            }

            function winPt3D(uFromLeftMm, zMm, depthInwardMm = 0) {
                return [
                    Math.round((baseLeft2D[0] + uFromLeftMm * tangent[0] - depthInwardMm * normal[0]) * 100) / 100,
                    Math.round((baseLeft2D[1] + uFromLeftMm * tangent[1] - depthInwardMm * normal[1]) * 100) / 100,
                    Math.round(zMm * 100) / 100
                ];
            }

            // 1. 3D Sashes, Mullions/Pillars & Optional Per-Sash Stepped Sill Elevations (e.g. O14b: D1 door at +3.33 m + fixed pane at +3.43 m)
            const numSashes = Math.max(1, Number(win.sashes) || 1);
            const pillarMm = Number(win.pillarWidth) || 0;
            const hasMullion = Boolean(win.hasMullion) && numSashes >= 2;
            const tiltTurnSet = Array.isArray(win.tiltTurnSashes) ? win.tiltTurnSashes.map(Number) : [];

            const paneSpansMm = []; // [{ sashIndex, nominalWidthMm, uNom0, uNom1, uGlass0, uGlass1, showSplitLabel }]
            if (win.openingType === 'garage_door') {
                // Sectional garage door has solid insulated panels (no glass holes)
            } else if (win.openingType === 'entrance_door') {
                // Entrance door Z1: 60% solid door leaf on left + 40% glazed sidelight on right
                const doorW = Math.round(widthMm * 0.60);
                paneSpansMm.push({
                    sashIndex: 2,
                    nominalWidthMm: widthMm - doorW,
                    uNom0: doorW,
                    uNom1: widthMm,
                    uGlass0: doorW + 25,
                    uGlass1: Math.max(doorW + 30, widthMm - borderMm),
                    showSplitLabel: false
                });
            } else if (pillarMm > 0 && numSashes >= 2) {
                const customPanes = (Array.isArray(win.sashWidths) && win.sashWidths.length === numSashes)
                    ? win.sashWidths.map(Number)
                    : null;
                let paneWidthsMm;
                if (customPanes) {
                    const sumCustom = customPanes.reduce((a, b) => a + b, 0);
                    const totalPillarMm = (numSashes - 1) * pillarMm;
                    if (Math.abs(sumCustom + totalPillarMm - widthMm) < 1) {
                        paneWidthsMm = customPanes;
                    } else if (Math.abs(sumCustom - widthMm) < 1) {
                        paneWidthsMm = customPanes.slice();
                        paneWidthsMm[0] = Math.max(0, paneWidthsMm[0] - totalPillarMm);
                    } else {
                        paneWidthsMm = customPanes;
                    }
                } else {
                    const eqPaneMm = (widthMm - (numSashes - 1) * pillarMm) / numSashes;
                    paneWidthsMm = Array(numSashes).fill(eqPaneMm);
                }

                let cursorU = 0;
                for (let i = 0; i < numSashes; i++) {
                    const wPane = paneWidthsMm[i];
                    const u0 = cursorU;
                    const u1 = cursorU + wPane;
                    paneSpansMm.push({
                        sashIndex: i + 1,
                        nominalWidthMm: wPane,
                        uNom0: u0,
                        uNom1: u1,
                        uGlass0: (i === 0) ? Math.min(u1 - 10, borderMm) : u0,
                        uGlass1: (i === numSashes - 1) ? Math.max(u0 + 10, widthMm - borderMm) : u1,
                        showSplitLabel: true
                    });
                    cursorU = u1 + pillarMm;
                }
            } else if (hasMullion && numSashes >= 2) {
                const customSashWidths = (Array.isArray(win.sashWidths) && win.sashWidths.length >= 2)
                    ? win.sashWidths.map(Number)
                    : ((win.id === 'O1' && Math.round(widthMm) === 2100)
                        ? [1050, 1050]
                        : ((win.id === 'O1' && Math.round(widthMm) === 2500) ? [900, 1600] : null));
                const mullionHalfMm = 15; // 30 mm mullion bar (3 SVG units at 0.1 scale)
                if (customSashWidths) {
                    const totalSplit = customSashWidths.reduce((a, b) => a + (Number(b) || 0), 0) || widthMm;
                    let accum = 0;
                    for (let i = 0; i < customSashWidths.length; i++) {
                        const partMm = (widthMm * Number(customSashWidths[i] || 0)) / totalSplit;
                        const u0 = accum;
                        const u1 = accum + partMm;
                        accum = u1;
                        paneSpansMm.push({
                            sashIndex: i + 1,
                            nominalWidthMm: Number(customSashWidths[i] || partMm),
                            uNom0: u0,
                            uNom1: u1,
                            uGlass0: (i === 0) ? borderMm : (u0 + mullionHalfMm),
                            uGlass1: (i === customSashWidths.length - 1) ? (widthMm - borderMm) : (u1 - mullionHalfMm),
                            showSplitLabel: heightMm >= 1000
                        });
                    }
                } else {
                    const partMm = widthMm / numSashes;
                    for (let i = 0; i < numSashes; i++) {
                        const u0 = i * partMm;
                        const u1 = (i + 1) * partMm;
                        paneSpansMm.push({
                            sashIndex: i + 1,
                            nominalWidthMm: partMm,
                            uNom0: u0,
                            uNom1: u1,
                            uGlass0: (i === 0) ? borderMm : (u0 + mullionHalfMm),
                            uGlass1: (i === numSashes - 1) ? (widthMm - borderMm) : (u1 - mullionHalfMm),
                            showSplitLabel: false
                        });
                    }
                }
            } else {
                paneSpansMm.push({
                    sashIndex: 1,
                    nominalWidthMm: widthMm,
                    uNom0: 0,
                    uNom1: widthMm,
                    uGlass0: Math.min(widthMm / 2 - 5, borderMm),
                    uGlass1: Math.max(widthMm / 2 + 5, widthMm - borderMm),
                    showSplitLabel: false
                });
            }

            const resolvedSashSills = (Array.isArray(win.sashSills) && win.sashSills.length === paneSpansMm.length && paneSpansMm.length > 0)
                ? win.sashSills.map(v => {
                    const n = Number(v);
                    if (!Number.isFinite(n)) return zMin;
                    return (win.floor === 'first' && n < zBottom) ? (zBottom + n) : n;
                })
                : null;

            const hasSteppedSill = Boolean(resolvedSashSills && resolvedSashSills.some(s => Math.abs(s - resolvedSashSills[0]) > 0.5));

            function buildFramePerimeterLoop(depthInwardMm) {
                if (!hasSteppedSill) {
                    return [
                        winPt3D(0, zMin, depthInwardMm),
                        winPt3D(widthMm, zMin, depthInwardMm),
                        winPt3D(widthMm, zMax, depthInwardMm),
                        winPt3D(0, zMax, depthInwardMm)
                    ];
                }
                const rawSegs = [];
                for (let i = 0; i < paneSpansMm.length; i++) {
                    const sp = paneSpansMm[i];
                    const sZ = resolvedSashSills[i];
                    rawSegs.push([sp.uNom0, sp.uNom1, sZ]);
                    if (i + 1 < paneSpansMm.length) {
                        const nextSp = paneSpansMm[i + 1];
                        if (nextSp.uNom0 - sp.uNom1 > 0.5) {
                            // Vertical pillar/mullion between stepped sashes extends down to the lower (door) sill
                            rawSegs.push([sp.uNom1, nextSp.uNom0, Math.min(sZ, resolvedSashSills[i + 1])]);
                        }
                    }
                }
                const mergedSegs = [];
                rawSegs.forEach(seg => {
                    if (mergedSegs.length > 0 && Math.abs(mergedSegs[mergedSegs.length - 1][2] - seg[2]) < 0.5) {
                        mergedSegs[mergedSegs.length - 1][1] = seg[1];
                    } else {
                        mergedSegs.push(seg.slice());
                    }
                });
                const pts = [];
                mergedSegs.forEach(seg => {
                    pts.push(winPt3D(seg[0], seg[2], depthInwardMm));
                    pts.push(winPt3D(seg[1], seg[2], depthInwardMm));
                });
                pts.push(winPt3D(widthMm, zMax, depthInwardMm));
                pts.push(winPt3D(0, zMax, depthInwardMm));
                return pts;
            }

            const outerLoop3D = buildFramePerimeterLoop(0);
            const setbackLoop3D = buildFramePerimeterLoop(jambDepthMm);

            // 2. 3D Window Jamb Reveal Faces (left, right, top) spanning d = 0..jambDepthMm
            const jambSides = Array.isArray(win.jambs) ? win.jambs : [];
            const jambFaces3D = [];
            const revealBandMm = 55; // 5.5 SVG units on 2D facade elevation
            const leftJambZMin = resolvedSashSills ? resolvedSashSills[0] : zMin;
            const rightJambZMin = resolvedSashSills ? resolvedSashSills[resolvedSashSills.length - 1] : zMin;

            if (jambSides.includes('left')) {
                const leftLenMm = Math.max(0, zMax - leftJambZMin);
                jambFaces3D.push({
                    side: 'left',
                    normal: [tangent[0], tangent[1], 0],
                    lengthMm: leftLenMm,
                    depthMm: jambDepthMm,
                    areaM2: Math.round(((leftLenMm * jambDepthMm) / 1e6 + Number.EPSILON) * 10000) / 10000,
                    loop3D: [
                        winPt3D(0, leftJambZMin, 0),
                        winPt3D(0, leftJambZMin, jambDepthMm),
                        winPt3D(0, zMax, jambDepthMm),
                        winPt3D(0, zMax, 0)
                    ],
                    revealStripLoop3D: [
                        winPt3D(0, leftJambZMin, 0),
                        winPt3D(Math.min(widthMm, revealBandMm), leftJambZMin, 0),
                        winPt3D(Math.min(widthMm, revealBandMm), zMax, 0),
                        winPt3D(0, zMax, 0)
                    ]
                });
            }

            if (jambSides.includes('right')) {
                const rightLenMm = Math.max(0, zMax - rightJambZMin);
                jambFaces3D.push({
                    side: 'right',
                    normal: [-tangent[0], -tangent[1], 0],
                    lengthMm: rightLenMm,
                    depthMm: jambDepthMm,
                    areaM2: Math.round(((rightLenMm * jambDepthMm) / 1e6 + Number.EPSILON) * 10000) / 10000,
                    loop3D: [
                        winPt3D(widthMm, rightJambZMin, jambDepthMm),
                        winPt3D(widthMm, rightJambZMin, 0),
                        winPt3D(widthMm, zMax, 0),
                        winPt3D(widthMm, zMax, jambDepthMm)
                    ],
                    revealStripLoop3D: [
                        winPt3D(Math.max(0, widthMm - revealBandMm), rightJambZMin, 0),
                        winPt3D(widthMm, rightJambZMin, 0),
                        winPt3D(widthMm, zMax, 0),
                        winPt3D(Math.max(0, widthMm - revealBandMm), zMax, 0)
                    ]
                });
            }

            if (jambSides.includes('top')) {
                jambFaces3D.push({
                    side: 'top',
                    normal: [0, 0, -1],
                    lengthMm: widthMm,
                    depthMm: jambDepthMm,
                    areaM2: Math.round(((widthMm * jambDepthMm) / 1e6 + Number.EPSILON) * 10000) / 10000,
                    loop3D: [
                        winPt3D(0, zMax, 0),
                        winPt3D(widthMm, zMax, 0),
                        winPt3D(widthMm, zMax, jambDepthMm),
                        winPt3D(0, zMax, jambDepthMm)
                    ],
                    revealStripLoop3D: [
                        winPt3D(0, Math.max(zMin, zMax - revealBandMm), 0),
                        winPt3D(widthMm, Math.max(zMin, zMax - revealBandMm), 0),
                        winPt3D(widthMm, zMax, 0),
                        winPt3D(0, zMax, 0)
                    ]
                });
            }

            const zGlass1 = Math.max((zMin + zMax) / 2 + 5, zMax - borderMm);

            const frameHoles3D = [];
            const exteriorHoles3D = [];
            const glassPanes3D = [];

            paneSpansMm.forEach((sp, spIdx) => {
                const spZMin = resolvedSashSills ? resolvedSashSills[spIdx] : zMin;
                const spZGlass0 = Math.min((spZMin + zMax) / 2 - 5, spZMin + borderMm);
                const loopSetback = [
                    winPt3D(sp.uGlass0, spZGlass0, jambDepthMm),
                    winPt3D(sp.uGlass1, spZGlass0, jambDepthMm),
                    winPt3D(sp.uGlass1, zGlass1, jambDepthMm),
                    winPt3D(sp.uGlass0, zGlass1, jambDepthMm)
                ];
                const loopExt = [
                    winPt3D(sp.uGlass0, spZGlass0, 0),
                    winPt3D(sp.uGlass1, spZGlass0, 0),
                    winPt3D(sp.uGlass1, zGlass1, 0),
                    winPt3D(sp.uGlass0, zGlass1, 0)
                ];

                const holeId = `${win.id}_PANE_${sp.sashIndex}`;
                frameHoles3D.push({ id: holeId, sashIndex: sp.sashIndex, loop: loopSetback, loop3D: loopSetback });
                exteriorHoles3D.push({ id: holeId, sashIndex: sp.sashIndex, loop: loopExt, loop3D: loopExt });

                const isTiltTurn = tiltTurnSet.includes(sp.sashIndex);
                const casementLines3D = [];
                if (isTiltTurn) {
                    const uMid = (sp.uGlass0 + sp.uGlass1) / 2;
                    const zMid = (spZGlass0 + zGlass1) / 2;
                    // Bottom-left -> top-center -> bottom-right (tilt triangle)
                    casementLines3D.push([
                        winPt3D(sp.uGlass0 + 15, spZGlass0 + 15, jambDepthMm),
                        winPt3D(uMid, zGlass1 - 15, jambDepthMm),
                        winPt3D(sp.uGlass1 - 15, spZGlass0 + 15, jambDepthMm)
                    ]);
                    // Top-left -> right-center -> bottom-left (turn triangle)
                    casementLines3D.push([
                        winPt3D(sp.uGlass0 + 15, zGlass1 - 15, jambDepthMm),
                        winPt3D(sp.uGlass1 - 15, zMid, jambDepthMm),
                        winPt3D(sp.uGlass0 + 15, spZGlass0 + 15, jambDepthMm)
                    ]);
                }

                let slidingArrow3D = null;
                if (win.slidingArrows && ((numSashes >= 4 && (sp.sashIndex === 2 || sp.sashIndex === 3)) || (numSashes === 3 && sp.sashIndex === 2))) {
                    const uMid = (sp.uNom0 + sp.uNom1) / 2;
                    const zArrow = zMax - heightMm * 0.62;
                    const dirSign = (sp.sashIndex === 3) ? 1 : -1; // sash 2 slides left (-1), sash 3 slides right (+1)
                    const halfLen = 160;
                    const headBack = 70;
                    const headHalfH = 50;
                    const uStart = uMid - dirSign * halfLen;
                    const uTip = uMid + dirSign * halfLen;
                    slidingArrow3D = {
                        direction: dirSign < 0 ? 'left' : 'right',
                        line3D: [
                            winPt3D(uStart, zArrow, jambDepthMm),
                            winPt3D(uTip, zArrow, jambDepthMm)
                        ],
                        head3D: [
                            winPt3D(uTip - dirSign * headBack, zArrow + headHalfH, jambDepthMm),
                            winPt3D(uTip, zArrow, jambDepthMm),
                            winPt3D(uTip - dirSign * headBack, zArrow - headHalfH, jambDepthMm)
                        ]
                    };
                }

                const uNomMid = (sp.uNom0 + sp.uNom1) / 2;
                const labelBottomZ = (win.id === 'O14b' && spZMin < 3430) ? 3540 : (spZMin + 110);
                glassPanes3D.push({
                    id: holeId,
                    sashIndex: sp.sashIndex,
                    nominalWidthMm: sp.nominalWidthMm,
                    clearWidthMm: Math.round((sp.uGlass1 - sp.uGlass0) * 10) / 10,
                    clearHeightMm: Math.round((zGlass1 - spZGlass0) * 10) / 10,
                    showSplitLabel: sp.showSplitLabel,
                    loop3D: loopSetback,
                    exteriorLoop3D: loopExt,
                    center3D: winPt3D(uNomMid, (spZMin + zMax) / 2, jambDepthMm),
                    labelBottom3D: winPt3D(uNomMid, labelBottomZ, 0),
                    isTiltTurn,
                    casementLines3D,
                    slidingArrow3D
                });
            });

            // 3. Optional 3D Exterior Sill Plate
            const isCorner = win.id === 'O13a' || win.id === 'O13a_2' || win.id === 'O13b' || win.id === 'O13b_1' || win.id === 'O13b_2';
            const isFullHeight = win.id === '14a'
                || (win.floor === 'first' && zMin <= 3430)
                || (win.floor === 'ground' && zMin <= 0);
            const sillPlate3D = (!isFullHeight && !isCorner && win.openingType !== 'garage_door' && win.openingType !== 'entrance_door')
                ? [
                    winPt3D(-20, zMin - 40, 0),
                    winPt3D(widthMm + 20, zMin - 40, 0),
                    winPt3D(widthMm + 20, zMin, 0),
                    winPt3D(-20, zMin, 0)
                ]
                : null;

            const frameFace3D = {
                id: `${win.id}_FRAME`,
                material: 'ral7021',
                colorHex: '#1f2421',
                normal,
                tangent,
                p1: [setbackLoop3D[0][0], setbackLoop3D[0][1]],
                p2: [setbackLoop3D[1][0], setbackLoop3D[1][1]],
                frameWidthMm,
                frameDepthMm,
                jambDepthMm,
                outerLoop: setbackLoop3D,
                outerLoop3D: setbackLoop3D,
                holes: frameHoles3D,
                holes3D: frameHoles3D,
                exteriorOuterLoop3D: outerLoop3D,
                exteriorHoles3D
            };

            const isInactive = Array.isArray(win.views) && win.views.length === 0;

            return {
                id: win.id,
                name: win.name || win.id,
                hostWallId,
                floor: win.floor || (hostWall ? hostWall.floor : 'ground'),
                wall: win.wall || 'north',
                room: win.room || '',
                openingType: win.openingType || 'window',
                active: !isInactive,
                views: Array.isArray(win.views) ? win.views.slice() : [],
                normal,
                tangent,
                x: Number(win.x) || 0,
                y: Number(win.y) || 0,
                sill: rawSill,
                width: widthMm,
                height: heightMm,
                widthMm,
                heightMm,
                zMin,
                zMax,
                jambs: jambSides.slice(),
                jambDepthMm,
                frameWidthMm,
                frameDepthMm,
                sashes: numSashes,
                pillarWidth: pillarMm,
                hasMullion,
                tiltTurnSashes: tiltTurnSet,
                slidingArrows: Boolean(win.slidingArrows),
                outerLoop: outerLoop3D,
                outerLoop3D,
                setbackLoop3D,
                center3D: winPt3D(widthMm / 2, (zMin + zMax) / 2, 0),
                frameFace3D,
                glassPanes3D,
                jambFaces3D,
                sillPlate3D,
                specs: win.specs || {},
                description: win.description || ''
            };
        },

        /**
         * Retrieve all compiled 3D B-Rep window/door objects, optionally filtered by
         * { floor, hostWallId, viewId, activeOnly }.
         */
        getWindows3D: function (filter) {
            const seedMap = (windowsData && (windowsData.defaultWindows || windowsData.windows)) || {};
            const ids = Object.keys(seedMap);
            let list = ids.map(id => this.compileWindow3D(id)).filter(Boolean);

            if (filter) {
                if (filter.floor) {
                    list = list.filter(w => w.floor === filter.floor);
                }
                if (filter.hostWallId) {
                    list = list.filter(w => w.hostWallId === filter.hostWallId);
                }
                if (Array.isArray(filter.hostWallIds)) {
                    const set = new Set(filter.hostWallIds);
                    list = list.filter(w => set.has(w.hostWallId));
                }
                if (filter.viewId) {
                    list = list.filter(w => Array.isArray(w.views) && w.views.includes(filter.viewId));
                }
                if (filter.activeOnly) {
                    list = list.filter(w => w.active);
                }
            }
            return list;
        },

        getWindow3DById: function (winId) {
            return this.compileWindow3D(winId);
        },

        /**
         * Project a single 3D B-Rep Window Object onto a 2D orthographic elevation view
         * ('north_facade', 'south_facade', 'west_facade', 'east_facade'), returning
         * projected SVG paths for its frame + mullions (with glass holes), glass panes,
         * 3D casement triangles, 3D HST sliding arrows, 3D jamb reveals, and sill plate.
         */
        projectWindowForView: function (winOrId, viewIdOrConfig) {
            const win3D = (winOrId && winOrId.frameFace3D) ? winOrId : this.compileWindow3D(winOrId);
            if (!win3D) return null;

            const preset = (typeof viewIdOrConfig === 'string')
                ? (VIEW_CAMERA_PRESETS[viewIdOrConfig] || VIEW_CAMERA_PRESETS.north_facade)
                : Object.assign({}, VIEW_CAMERA_PRESETS.north_facade, viewIdOrConfig || {});

            const rightDir = preset.rightDir || [1, 0, 0];
            const lookDir = preset.lookDir || [0, 1, 0];
            const uOrigin = Number(preset.uOrigin) || 0;
            const scale = preset.svgScale || 0.1;

            function projPt(pt3D) {
                const uMm = dot3([pt3D[0], pt3D[1], 0], rightDir) + uOrigin;
                return [
                    Math.round(uMm * scale * 100) / 100,
                    Math.round(-pt3D[2] * scale * 100) / 100
                ];
            }

            function projPolylineSvgPoints(pts3D) {
                return pts3D.map(p => {
                    const [sx, sy] = projPt(p);
                    return `${sx},${sy}`;
                }).join(' ');
            }

            const uCoords = win3D.outerLoop3D.map(pt => dot3([pt[0], pt[1], 0], rightDir) + uOrigin);
            const zCoords = win3D.outerLoop3D.map(pt => Number(pt[2]) || 0);
            const depthCoords = win3D.outerLoop3D.map(pt => dot3(pt, lookDir));

            const uMinMm = Math.min(...uCoords);
            const uMaxMm = Math.max(...uCoords);
            const zMinMm = Math.min(...zCoords);
            const zMaxMm = Math.max(...zCoords);
            const depthMm = Math.round((depthCoords.reduce((a, b) => a + b, 0) / depthCoords.length) * 100) / 100;

            const svgRect = {
                x: Math.round(uMinMm * scale * 100) / 100,
                y: Math.round(-zMaxMm * scale * 100) / 100,
                width: Math.round((uMaxMm - uMinMm) * scale * 100) / 100,
                height: Math.round((zMaxMm - zMinMm) * scale * 100) / 100
            };

            const outerPathD = buildElevationSvgPathFromLoops(win3D.outerLoop3D, [], rightDir, scale, uOrigin);
            const framePathD = buildElevationSvgPathFromLoops(
                win3D.frameFace3D.exteriorOuterLoop3D,
                win3D.frameFace3D.exteriorHoles3D,
                rightDir,
                scale,
                uOrigin
            );

            const glassPanes = win3D.glassPanes3D.map(pane => {
                const [lblX, lblY] = projPt(pane.labelBottom3D);
                return {
                    id: pane.id,
                    sashIndex: pane.sashIndex,
                    nominalWidthMm: pane.nominalWidthMm,
                    showSplitLabel: pane.showSplitLabel,
                    svgPathD: buildElevationSvgPathFromLoops(pane.exteriorLoop3D, [], rightDir, scale, uOrigin),
                    labelSvgPos: { x: lblX, y: lblY },
                    casementPolylinesSvg: pane.casementLines3D.map(poly3D => projPolylineSvgPoints(poly3D)),
                    slidingArrowSvg: pane.slidingArrow3D
                        ? {
                            linePoints: projPolylineSvgPoints(pane.slidingArrow3D.line3D),
                            headPoints: projPolylineSvgPoints(pane.slidingArrow3D.head3D)
                        }
                        : null
                };
            });

            const jambReveals = win3D.jambFaces3D.map(jf => ({
                side: jf.side,
                lengthMm: jf.lengthMm,
                depthMm: jf.depthMm,
                areaM2: jf.areaM2,
                svgPathD: buildElevationSvgPathFromLoops(jf.revealStripLoop3D, [], rightDir, scale, uOrigin)
            }));

            const sillPathD = win3D.sillPlate3D
                ? buildElevationSvgPathFromLoops(win3D.sillPlate3D, [], rightDir, scale, uOrigin)
                : null;

            return {
                id: win3D.id,
                name: win3D.name,
                hostWallId: win3D.hostWallId,
                floor: win3D.floor,
                openingType: win3D.openingType,
                normal: win3D.normal,
                depthMm,
                uMinMm,
                uMaxMm,
                zMinMm,
                zMaxMm,
                svgRect,
                outerPathD,
                framePathD,
                glassPanes,
                jambReveals,
                sillPathD,
                win3D
            };
        },

        /**
         * Project all visible 3D B-Rep windows for a given elevation view ('north_facade', etc.)
         * using back-face culling (dot(win.normal, lookDir) < 0) and back-to-front painter's order.
         */
        getVisibleWindowsForView: function (viewIdOrConfig) {
            const viewId = (typeof viewIdOrConfig === 'string')
                ? viewIdOrConfig
                : (viewIdOrConfig && viewIdOrConfig.viewId) || 'north_facade';
            const preset = (typeof viewIdOrConfig === 'string')
                ? (VIEW_CAMERA_PRESETS[viewIdOrConfig] || VIEW_CAMERA_PRESETS.north_facade)
                : Object.assign({}, VIEW_CAMERA_PRESETS.north_facade, viewIdOrConfig || {});
            const lookDir = preset.lookDir || [0, 1, 0];

            const wins = this.getWindows3D({ viewId, activeOnly: true });
            const projected = [];

            wins.forEach(w => {
                if (dot3(w.normal, lookDir) >= -1e-3) return;
                const proj = this.projectWindowForView(w, preset);
                if (proj) projected.push(proj);
            });

            projected.sort((a, b) => {
                if (Math.abs(b.depthMm - a.depthMm) > 1) {
                    return b.depthMm - a.depthMm;
                }
                return a.uMinMm - b.uMinMm;
            });

            return projected;
        },

        /**
         * Compile a staircase object from data/stairs.js into a full 3D B-Rep / Mesh solid
         * in the canonical Right-Handed Building Coordinate System:
         * - X: East -> West (11,665 .. 16,175 mm)
         * - Y: North -> South (8,360 .. 9,640 mm)
         * - Z: Vertical Elevation (0 .. 3,330 mm steps + 900 mm balustrade)
         */
        compileStair3D: function (stairOrId) {
            const rawStairsMap = (stairsData && (stairsData.defaultStairs || stairsData.stairs)) || {};
            let rawStair = null;
            if (typeof stairOrId === 'object' && stairOrId) {
                rawStair = stairOrId;
            } else if (stairOrId === 'STAIRS_BASEMENT' || stairOrId === 'basement_staircase') {
                rawStair = rawStairsMap.basement_staircase || null;
            } else {
                rawStair = rawStairsMap[stairOrId] || rawStairsMap.main_staircase || {};
            }

            const spec = (rawStair && rawStair.brep3D) ? rawStair.brep3D : {
                id: 'STAIRS_1',
                stairId: 'main_staircase',
                name: 'STAIRS_1 — Main Winder Staircase (Schody 18×18.5×27)',
                cadSpecLabel: '18×18,5×27',
                balustradeLabel: 'balustrada h=90',
                floor: 'ground',
                connectsFloors: ['ground', 'first'],
                rooms: '0.07 Komunikacja -> 1.06 Korytarz',
                northWallId: 'GW_7',
                westWallId: 'GW_5',
                underStairDoorId: 'D_GW7_2',
                xMin: 11910,
                xPivot: 15175,
                xTurnMid: 15675,
                xMax: 16175,
                yMin: 8360,
                yPivot: 9370,
                yMax: 9640,
                zBottom: 0,
                zTop: 3330,
                upperFloorDatumZ: 3430,
                flightWidthMm: 1010,
                turnWidthMm: 1000,
                riserCount: 18,
                treadCount: 17,
                turnStepsCount: 4,
                straightTreadsCount: 13,
                straightRisersCount: 14,
                riserHeightMm: 185,
                treadDepthMm: 251.15,
                plankThicknessMm: 40,
                waistSlabThicknessMm: 160,
                balustradeHeightMm: 900,
                balustradeThicknessMm: 60,
                planCutLine2D: [[13919, 8360], [13668, 9370]],
                turnSteps2D: [
                    {
                        stepNumber: 1,
                        kind: 'straight_entry',
                        zBottom: 0,
                        zTop: 185,
                        riserLine2D: [[15175, 9640], [16175, 9640]],
                        riserNormal: [0, 1, 0],
                        treadPolygon2D: [[15175, 9640], [16175, 9640], [16175, 9370], [15175, 9370]]
                    },
                    {
                        stepNumber: 2,
                        kind: 'winder',
                        zBottom: 185,
                        zTop: 370,
                        riserLine2D: [[15175, 9370], [16175, 9370]],
                        riserNormal: [0, 1, 0],
                        treadPolygon2D: [[15175, 9370], [16175, 9370], [16175, 8750]]
                    },
                    {
                        stepNumber: 3,
                        kind: 'winder',
                        zBottom: 370,
                        zTop: 555,
                        riserLine2D: [[15175, 9370], [16175, 8750]],
                        riserNormal: [0.527, 0.85, 0],
                        treadPolygon2D: [[15175, 9370], [16175, 8750], [16175, 8360], [15675, 8360]]
                    },
                    {
                        stepNumber: 4,
                        kind: 'winder',
                        zBottom: 555,
                        zTop: 740,
                        riserLine2D: [[15175, 9370], [15675, 8360]],
                        riserNormal: [0.896, 0.444, 0],
                        treadPolygon2D: [[15175, 9370], [15675, 8360], [15175, 8360]]
                    }
                ],
                walkingLine3D: [
                    [15675, 9640, 0],
                    [15675, 9505, 185],
                    [15675, 8865, 555],
                    [15175, 8865, 740],
                    [11910, 8865, 3330]
                ]
            };

            const plankH = Number(spec.plankThicknessMm) || 40;
            const riserH = Number(spec.riserHeightMm) || 185;
            const exactTreadD = (spec.xPivot - spec.xMin) / (spec.straightTreadsCount || 13);
            const treadD = Math.round(exactTreadD * 100) / 100;
            const waistH = Number(spec.waistSlabThicknessMm) || 160;
            const balH = Number(spec.balustradeHeightMm) || 900;
            const balThick = Number(spec.balustradeThicknessMm) || 60;

            function buildExtrudedPolygonFaces(poly2D, z0, z1) {
                const topLoop = poly2D.map(p => [p[0], p[1], z1]);
                const botLoop = poly2D.map(p => [p[0], p[1], z0]);
                const sideQuads = [];
                for (let i = 0; i < poly2D.length; i++) {
                    const a = poly2D[i];
                    const b = poly2D[(i + 1) % poly2D.length];
                    const dx = b[0] - a[0];
                    const dy = b[1] - a[1];
                    const len = Math.hypot(dx, dy) || 1;
                    const normal = [
                        Math.round((dy / len) * 1000) / 1000,
                        Math.round((-dx / len) * 1000) / 1000,
                        0
                    ];
                    sideQuads.push({
                        loop3D: [
                            [a[0], a[1], z0],
                            [b[0], b[1], z0],
                            [b[0], b[1], z1],
                            [a[0], a[1], z1]
                        ],
                        normal
                    });
                }
                return { topLoop, botLoop, sideQuads };
            }

            if (spec.id === 'STAIRS_BASEMENT' || spec.stairId === 'basement_staircase') {
                const zBase = Number(spec.zBottom); // -2470
                const zGround = Number(spec.zTop);  // 0
                const xMin = Number(spec.xMin) || 4205;
                const xPivot = Number(spec.xPivot) || 5495;
                const xMax = Number(spec.xMax) || 6315;
                const yMin = Number(spec.yMin) || 4770;
                const yPivot = Number(spec.yPivot) || 5210;
                const yMax = Number(spec.yMax) || 6070;
                const lowerTreadD = Number(spec.treadDepthMm) || 215;
                const upperTreadD = Number(spec.upperTreadDepthMm) || 220;

                const bSteps3D = [];

                // 1. Lower 6 Straight Treads (Steps 1..6) climbing West (+X) from X = 4,205 to X = 5,495 mm
                for (let k = 0; k < 6; k++) {
                    const stepNum = k + 1;
                    const xEast = xMin + k * lowerTreadD;
                    const xWest = xMin + (k + 1) * lowerTreadD;
                    const zBottom = zBase + k * riserH;
                    const zTop = zBase + (k + 1) * riserH;
                    const zConcreteBottom = zBottom - plankH;
                    const zConcreteTop = zTop - plankH;
                    const poly2D = [
                        [xEast, yPivot],
                        [xWest, yPivot],
                        [xWest, yMax],
                        [xEast, yMax]
                    ];
                    const plank = buildExtrudedPolygonFaces(poly2D, zConcreteTop, zTop);
                    const riserQuad3D = {
                        loop3D: [
                            [xEast, yMax, zBottom],
                            [xEast, yPivot, zBottom],
                            [xEast, yPivot, zConcreteTop],
                            [xEast, yMax, zConcreteTop]
                        ],
                        normal: [-1, 0, 0]
                    };
                    const concreteFaces3D = [
                        {
                            loop3D: [
                                [xEast, yPivot, Math.max(zBase, zConcreteBottom)],
                                [xWest, yPivot, zConcreteTop],
                                [xEast, yPivot, zConcreteTop]
                            ],
                            normal: [0, -1, 0]
                        },
                        {
                            loop3D: [
                                [xEast, yMax, Math.max(zBase, zConcreteBottom)],
                                [xEast, yMax, zConcreteTop],
                                [xWest, yMax, zConcreteTop]
                            ],
                            normal: [0, 1, 0]
                        }
                    ];
                    bSteps3D.push({
                        stepNumber: stepNum,
                        kind: 'straight_lower',
                        xEast,
                        xWest,
                        zBottom,
                        zTop,
                        zConcreteBottom: Math.max(zBase, zConcreteBottom),
                        zConcreteTop,
                        riserLine2D: [[xEast, yPivot], [xEast, yMax]],
                        riserNormal: [-1, 0, 0],
                        treadPolygon2D: poly2D,
                        treadLoop3D: plank.topLoop,
                        plankBottomLoop3D: plank.botLoop,
                        plankSideQuads3D: plank.sideQuads,
                        riserQuad3D,
                        concreteFaces3D
                    });
                }

                // 2. 4 Winder Turn Treads (Steps 7..10) in 82 × 90 cm SW Corner (X = 5,495..6,315, Y = 5,210..6,070)
                const winderDefs = [
                    {
                        stepNumber: 7,
                        riserLine2D: [[xPivot, yPivot], [xPivot, yMax]],
                        riserNormal: [-1, 0, 0],
                        treadPolygon2D: [[xPivot, yPivot], [5980, yMax], [xPivot, yMax]]
                    },
                    {
                        stepNumber: 8,
                        riserLine2D: [[xPivot, yPivot], [5980, yMax]],
                        riserNormal: [-0.871, 0.491, 0],
                        treadPolygon2D: [[xPivot, yPivot], [xMax, yMax], [5980, yMax]]
                    },
                    {
                        stepNumber: 9,
                        riserLine2D: [[xPivot, yPivot], [xMax, yMax]],
                        riserNormal: [-0.723, 0.691, 0],
                        treadPolygon2D: [[xPivot, yPivot], [xMax, 5640], [xMax, yMax]]
                    },
                    {
                        stepNumber: 10,
                        riserLine2D: [[xPivot, yPivot], [xMax, 5640]],
                        riserNormal: [-0.464, 0.886, 0],
                        treadPolygon2D: [[xPivot, yPivot], [xMax, yPivot], [xMax, 5640]]
                    }
                ];

                winderDefs.forEach((wd, idx) => {
                    const stepNum = wd.stepNumber;
                    const zBottom = zBase + (stepNum - 1) * riserH;
                    const zTop = zBase + stepNum * riserH;
                    const zConcreteTop = zTop - plankH;
                    const zConcreteBottom = zBottom - waistH;
                    const plank = buildExtrudedPolygonFaces(wd.treadPolygon2D, zConcreteTop, zTop);
                    const r1 = wd.riserLine2D[0];
                    const r2 = wd.riserLine2D[1];
                    const riserQuad3D = {
                        loop3D: [
                            [r2[0], r2[1], zBottom],
                            [r1[0], r1[1], zBottom],
                            [r1[0], r1[1], zConcreteTop],
                            [r2[0], r2[1], zConcreteTop]
                        ],
                        normal: wd.riserNormal
                    };
                    const concreteFaces3D = [];
                    const poly = wd.treadPolygon2D;
                    if (poly.length >= 3) {
                        const pA = poly[1];
                        const pB = poly[2];
                        concreteFaces3D.push({
                            loop3D: [
                                [pB[0], pB[1], zConcreteBottom],
                                [pA[0], pA[1], zConcreteBottom],
                                [pA[0], pA[1], zConcreteTop],
                                [pB[0], pB[1], zConcreteTop]
                            ],
                            normal: idx < 2 ? [0, 1, 0] : [1, 0, 0]
                        });
                    }
                    bSteps3D.push({
                        stepNumber: stepNum,
                        kind: 'winder',
                        zBottom,
                        zTop,
                        zConcreteBottom,
                        zConcreteTop,
                        riserLine2D: wd.riserLine2D,
                        riserNormal: wd.riserNormal,
                        treadPolygon2D: wd.treadPolygon2D,
                        treadLoop3D: plank.topLoop,
                        plankBottomLoop3D: plank.botLoop,
                        plankSideQuads3D: plank.sideQuads,
                        riserQuad3D,
                        concreteFaces3D
                    });
                });

                // 3. Upper 2 Straight Treads (Steps 11..12) climbing North (-Y) from Y = 5,210 to Y = 4,770 mm
                for (let m = 0; m < 2; m++) {
                    const stepNum = 11 + m;
                    const ySouth = yPivot - m * upperTreadD;
                    const yNorth = yPivot - (m + 1) * upperTreadD;
                    const zBottom = zBase + (stepNum - 1) * riserH;
                    const zTop = zBase + stepNum * riserH;
                    const zConcreteBottom = zBottom - plankH;
                    const zConcreteTop = zTop - plankH;
                    const poly2D = [
                        [xPivot, yNorth],
                        [xMax, yNorth],
                        [xMax, ySouth],
                        [xPivot, ySouth]
                    ];
                    const plank = buildExtrudedPolygonFaces(poly2D, zConcreteTop, zTop);
                    const riserQuad3D = {
                        loop3D: [
                            [xPivot, ySouth, zBottom],
                            [xMax, ySouth, zBottom],
                            [xMax, ySouth, zConcreteTop],
                            [xPivot, ySouth, zConcreteTop]
                        ],
                        normal: [0, 1, 0]
                    };
                    const concreteFaces3D = [
                        {
                            loop3D: [
                                [xPivot, ySouth, zConcreteBottom],
                                [xPivot, yNorth, zConcreteTop],
                                [xPivot, ySouth, zConcreteTop]
                            ],
                            normal: [-1, 0, 0]
                        },
                        {
                            loop3D: [
                                [xMax, ySouth, zConcreteBottom],
                                [xMax, ySouth, zConcreteTop],
                                [xMax, yNorth, zConcreteTop]
                            ],
                            normal: [1, 0, 0]
                        }
                    ];
                    bSteps3D.push({
                        stepNumber: stepNum,
                        kind: 'straight_upper',
                        yNorth,
                        ySouth,
                        zBottom,
                        zTop,
                        zConcreteBottom,
                        zConcreteTop,
                        riserLine2D: [[xPivot, ySouth], [xMax, ySouth]],
                        riserNormal: [0, 1, 0],
                        treadPolygon2D: poly2D,
                        treadLoop3D: plank.topLoop,
                        plankBottomLoop3D: plank.botLoop,
                        plankSideQuads3D: plank.sideQuads,
                        riserQuad3D,
                        concreteFaces3D
                    });
                }

                // 4. Final Arrival Riser 13 at Y = 4,770 mm (Z = -190 -> 0 mm)
                const zRiser13Bot = zGround - riserH; // -190
                const bTopRiser3D = {
                    stepNumber: 13,
                    kind: 'arrival_riser',
                    y: yMin,
                    zBottom: zRiser13Bot,
                    zTop: zGround,
                    riserLine2D: [[xPivot, yMin], [xMax, yMin]],
                    riserNormal: [0, 1, 0],
                    loop3D: [
                        [xPivot, yMin, zRiser13Bot],
                        [xMax, yMin, zRiser13Bot],
                        [xMax, yMin, zGround],
                        [xPivot, yMin, zGround]
                    ]
                };

                // 5. Monolithic Reinforced Concrete Waist Slab (lower flight + winder + upper flight)
                const zLowerStartTop = zBase + riserH - plankH; // -2320
                const zLowerStartBot = zBase; // -2470
                const zLowerEndTop = zBase + 6 * riserH - plankH; // -1370
                const zLowerEndBot = zLowerEndTop - waistH; // -1530
                const zTurnTop = zBase + 10 * riserH - plankH; // -610
                const zTurnBot = zTurnTop - waistH; // -770
                const zUpperEndTop = zGround - riserH - plankH; // -230
                const zUpperEndBot = zUpperEndTop - waistH; // -390

                const bWaistSlab3D = {
                    thicknessMm: waistH,
                    zEastTop: zLowerStartTop,
                    zEastBot: zLowerStartBot,
                    zWestTop: zLowerEndTop,
                    zWestBot: zLowerEndBot,
                    faces3D: [
                        // Lower flight sloped soffit (X = 4205..5495, Y = 5210..6070)
                        {
                            id: 'lower_soffit',
                            normal: [0.66, 0, -0.75],
                            loop3D: [
                                [xMin, yPivot, zLowerStartBot],
                                [xMin, yMax, zLowerStartBot],
                                [xPivot, yMax, zLowerEndBot],
                                [xPivot, yPivot, zLowerEndBot]
                            ]
                        },
                        // Lower flight North cheek (Y = 5210)
                        {
                            id: 'lower_north',
                            normal: [0, -1, 0],
                            loop3D: [
                                [xMin, yPivot, zLowerStartBot],
                                [xPivot, yPivot, zLowerEndBot],
                                [xPivot, yPivot, zLowerEndTop],
                                [xMin, yPivot, zLowerStartTop]
                            ]
                        },
                        // Lower flight South cheek (Y = 6070)
                        {
                            id: 'lower_south',
                            normal: [0, 1, 0],
                            loop3D: [
                                [xMin, yMax, zLowerStartBot],
                                [xMin, yMax, zLowerStartTop],
                                [xPivot, yMax, zLowerEndTop],
                                [xPivot, yMax, zLowerEndBot]
                            ]
                        },
                        // Winder corner sloped soffit (X = 5495..6315, Y = 5210..6070)
                        {
                            id: 'turn_soffit',
                            normal: [0.45, 0.45, -0.77],
                            loop3D: [
                                [xPivot, yPivot, zLowerEndBot],
                                [xPivot, yMax, zLowerEndBot],
                                [xMax, yMax, zTurnBot],
                                [xMax, yPivot, zTurnBot]
                            ]
                        },
                        // Upper flight sloped soffit (X = 5495..6315, Y = 4770..5210)
                        {
                            id: 'upper_soffit',
                            normal: [0, -0.65, -0.76],
                            loop3D: [
                                [xPivot, yPivot, zTurnBot],
                                [xMax, yPivot, zTurnBot],
                                [xMax, yMin, zUpperEndBot],
                                [xPivot, yMin, zUpperEndBot]
                            ]
                        },
                        // Upper flight East cheek (X = 5495, Y = 4770..5210)
                        {
                            id: 'upper_east',
                            normal: [-1, 0, 0],
                            loop3D: [
                                [xPivot, yPivot, zTurnBot],
                                [xPivot, yMin, zUpperEndBot],
                                [xPivot, yMin, zUpperEndTop],
                                [xPivot, yPivot, zTurnTop]
                            ]
                        },
                        // Upper flight West cheek (X = 6315, Y = 4770..5210)
                        {
                            id: 'upper_west',
                            normal: [1, 0, 0],
                            loop3D: [
                                [xMax, yPivot, zTurnBot],
                                [xMax, yPivot, zTurnTop],
                                [xMax, yMin, zUpperEndTop],
                                [xMax, yMin, zUpperEndBot]
                            ]
                        }
                    ]
                };

                const bFootprint2D = [
                    [xMax, yMin],
                    [xPivot, yMin],
                    [xPivot, yPivot],
                    [xMin, yPivot],
                    [xMin, yMax],
                    [xMax, yMax]
                ];

                return {
                    id: 'STAIRS_BASEMENT',
                    stairId: 'basement_staircase',
                    name: spec.name || 'STAIRS_BASEMENT — Spiżarnia Basement Staircase (13×19,46×21,5)',
                    cadSpecLabel: spec.cadSpecLabel || '13×19,46×21,5',
                    balustradeLabel: spec.balustradeLabel || 'wejście do piwnicy',
                    floor: 'basement',
                    connectsFloors: ['basement', 'ground'],
                    category: 'staircase',
                    rooms: spec.rooms || '-1 Piwnica -> 0.14 Spiżarnia',
                    southWallId: 'BW_SOUTH',
                    westWallId: 'GW_13',
                    eastWallId: 'GW_14',
                    x1: xMin,
                    x2: xMax,
                    y1: yMin,
                    y2: yMax,
                    xMin,
                    xPivot,
                    xTurnMid: spec.xTurnMid || 5905,
                    xMax,
                    yMin,
                    yPivot,
                    yTurnMid: spec.yTurnMid || 5640,
                    yMax,
                    zBottom: zBase,
                    zTop: zGround,
                    flightWidthMm: yMax - yPivot,
                    turnWidthMm: xMax - xPivot,
                    riserCount: 13,
                    treadCount: 12,
                    turnStepsCount: 4,
                    straightTreadsCount: 8,
                    straightRisersCount: 9,
                    riserHeightMm: riserH,
                    treadDepthMm: lowerTreadD,
                    plankThicknessMm: plankH,
                    waistSlabThicknessMm: waistH,
                    balustradeHeightMm: 0,
                    balustradeThicknessMm: 0,
                    planCutLine2D: spec.planCutLine2D || [[5150, 5210], [5495, 6070]],
                    footprint2D: bFootprint2D,
                    steps3D: bSteps3D,
                    topRiser3D: bTopRiser3D,
                    waistSlab3D: bWaistSlab3D,
                    balustrade3D: null,
                    walkingLine3D: spec.walkingLine3D,
                    materials: rawStair.materials || {}
                };
            }

            const steps3D = [];

            // A. 4 Turn Steps (1 Straight Entry + 3 Winder Steps in 1,000 × 1,280 mm West Bay)
            const zSlabWestTop = 4 * riserH - plankH; // 700 mm
            const zSlabWestBot = zSlabWestTop - waistH; // 507 mm
            (spec.turnSteps2D || []).forEach(ts => {
                const zTop = Number(ts.zTop);
                const zBottom = Number(ts.zBottom);
                const zConcreteTop = zTop - plankH;
                const poly2D = ts.treadPolygon2D;

                const plank = buildExtrudedPolygonFaces(poly2D, zConcreteTop, zTop);

                const r1 = ts.riserLine2D[0];
                const r2 = ts.riserLine2D[1];
                const riserQuad3D = {
                    loop3D: [
                        [r1[0], r1[1], zBottom],
                        [r2[0], r2[1], zBottom],
                        [r2[0], r2[1], zConcreteTop],
                        [r1[0], r1[1], zConcreteTop]
                    ],
                    normal: ts.riserNormal || [0, 1, 0]
                };

                // Only exterior non-riser vertical faces of the turn block (no internal step-to-step partitions or z=zConcreteTop cap)
                const concreteFaces3D = [];
                if (ts.stepNumber === 1) {
                    // West hallway cheek face (X = 15,175, Y = 9,370..9,640) + East wall face (X = 16,175)
                    concreteFaces3D.push({
                        loop3D: [[15175, 9370, 0], [15175, 9640, 0], [15175, 9640, zConcreteTop], [15175, 9370, zConcreteTop]],
                        normal: [-1, 0, 0]
                    });
                    concreteFaces3D.push({
                        loop3D: [[16175, 9640, 0], [16175, 9370, 0], [16175, 9370, zConcreteTop], [16175, 9640, zConcreteTop]],
                        normal: [1, 0, 0]
                    });
                } else if (ts.stepNumber === 2) {
                    concreteFaces3D.push({
                        loop3D: [[16175, 9370, 0], [16175, 8750, 0], [16175, 8750, zConcreteTop], [16175, 9370, zConcreteTop]],
                        normal: [1, 0, 0]
                    });
                } else if (ts.stepNumber === 3) {
                    concreteFaces3D.push({
                        loop3D: [[16175, 8750, 0], [16175, 8360, 0], [16175, 8360, zConcreteTop], [16175, 8750, zConcreteTop]],
                        normal: [1, 0, 0]
                    });
                    concreteFaces3D.push({
                        loop3D: [[16175, 8360, 0], [15675, 8360, 0], [15675, 8360, zConcreteTop], [16175, 8360, zConcreteTop]],
                        normal: [0, -1, 0]
                    });
                } else if (ts.stepNumber === 4) {
                    concreteFaces3D.push({
                        loop3D: [[15675, 8360, 0], [15175, 8360, 0], [15175, 8360, zConcreteTop], [15675, 8360, zConcreteTop]],
                        normal: [0, -1, 0]
                    });
                    // West under-stair face below waist slab soffit (Z = 0 .. zSlabWestBot)
                    concreteFaces3D.push({
                        loop3D: [[15175, 8360, 0], [15175, 9370, 0], [15175, 9370, zSlabWestBot], [15175, 8360, zSlabWestBot]],
                        normal: [-1, 0, 0]
                    });
                }

                steps3D.push({
                    stepNumber: ts.stepNumber,
                    kind: ts.kind,
                    zBottom,
                    zTop,
                    zConcreteBottom: 0,
                    zConcreteTop,
                    riserLine2D: ts.riserLine2D,
                    riserNormal: ts.riserNormal || [0, 1, 0],
                    treadPolygon2D: poly2D,
                    treadLoop3D: plank.topLoop,
                    plankBottomLoop3D: plank.botLoop,
                    plankSideQuads3D: plank.sideQuads,
                    riserQuad3D,
                    concreteFaces3D
                });
            });

            // B. 13 Straight Flight Treads (Steps 5 to 17) going East (-X) from X = 15,175 to X = 11,910 mm
            const yNorth = spec.yMin; // 8360
            const ySouth = spec.yPivot; // 9370
            for (let k = 0; k < spec.straightTreadsCount; k++) {
                const stepNum = 5 + k;
                const xWest = Math.round((spec.xPivot - k * exactTreadD) * 10) / 10;
                const xEast = (k === spec.straightTreadsCount - 1)
                    ? spec.xMin
                    : Math.round((spec.xPivot - (k + 1) * exactTreadD) * 10) / 10;
                const zBottom = (stepNum - 1) * riserH;
                const zTop = stepNum * riserH;
                const zConcreteBottom = zBottom - plankH;
                const zConcreteTop = zTop - plankH;

                const poly2D = [
                    [xWest, yNorth],
                    [xWest, ySouth],
                    [xEast, ySouth],
                    [xEast, yNorth]
                ];

                const plank = buildExtrudedPolygonFaces(poly2D, zConcreteTop, zTop);
                const riserQuad3D = {
                    loop3D: [
                        [xWest, yNorth, zBottom],
                        [xWest, ySouth, zBottom],
                        [xWest, ySouth, zConcreteTop],
                        [xWest, yNorth, zConcreteTop]
                    ],
                    normal: [1, 0, 0]
                };

                // Triangular concrete step wedge cheek faces sitting atop the sloped waist slab
                // (Excludes internal top face under oak plank and front riser face already in riserQuad3D)
                const concreteFaces3D = [
                    // North vertical triangular cheek face (against GW_7)
                    {
                        loop3D: [
                            [xWest, yNorth, zConcreteBottom],
                            [xWest, yNorth, zConcreteTop],
                            [xEast, yNorth, zConcreteTop]
                        ],
                        normal: [0, -1, 0]
                    },
                    // South vertical triangular cheek face (facing hallway)
                    {
                        loop3D: [
                            [xWest, ySouth, zConcreteBottom],
                            [xEast, ySouth, zConcreteTop],
                            [xWest, ySouth, zConcreteTop]
                        ],
                        normal: [0, 1, 0]
                    }
                ];

                steps3D.push({
                    stepNumber: stepNum,
                    kind: 'straight',
                    xWest,
                    xEast,
                    zBottom,
                    zTop,
                    zConcreteBottom,
                    zConcreteTop,
                    riserLine2D: [[xWest, yNorth], [xWest, ySouth]],
                    riserNormal: [1, 0, 0],
                    treadPolygon2D: poly2D,
                    treadLoop3D: plank.topLoop,
                    plankBottomLoop3D: plank.botLoop,
                    plankSideQuads3D: plank.sideQuads,
                    riserQuad3D,
                    concreteFaces3D
                });
            }

            // C. Final Arrival Riser 18 at X = 11,910 mm (Z = 3,145 -> 3,330 mm)
            const zLastConcrete = (spec.riserCount - 1) * riserH - plankH; // 3,105 mm
            const topRiser3D = {
                stepNumber: spec.riserCount,
                kind: 'arrival_riser',
                x: spec.xMin,
                zBottom: (spec.riserCount - 1) * riserH,
                zTop: spec.zTop,
                riserLine2D: [[spec.xMin, yNorth], [spec.xMin, ySouth]],
                riserNormal: [1, 0, 0],
                loop3D: [
                    [spec.xMin, yNorth, (spec.riserCount - 1) * riserH],
                    [spec.xMin, ySouth, (spec.riserCount - 1) * riserH],
                    [spec.xMin, ySouth, spec.zTop],
                    [spec.xMin, yNorth, spec.zTop]
                ]
            };

            // D. Monolithic Reinforced Concrete Waist Slab under straight flight
            // Runs from X = 15,175 (zTop = 700, zBot = 507) to X = 11,910 (zTop = 3,105, zBot = 2,912)
            const zSlabEastTop = zLastConcrete; // 3,105 mm
            const zSlabEastBot = zSlabEastTop - waistH; // 2,912 mm

            const waistSlab3D = {
                thicknessMm: waistH,
                zWestTop: zSlabWestTop,
                zWestBot: zSlabWestBot,
                zEastTop: zSlabEastTop,
                zEastBot: zSlabEastBot,
                faces3D: [
                    // Sloped soffit (underside ceiling face)
                    {
                        id: 'soffit',
                        normal: [0.566, 0, -0.824],
                        loop3D: [
                            [spec.xPivot, yNorth, zSlabWestBot],
                            [spec.xPivot, ySouth, zSlabWestBot],
                            [spec.xMin, ySouth, zSlabEastBot],
                            [spec.xMin, yNorth, zSlabEastBot]
                        ]
                    },
                    // North face (against GW_7)
                    {
                        id: 'north',
                        normal: [0, -1, 0],
                        loop3D: [
                            [spec.xPivot, yNorth, zSlabWestBot],
                            [spec.xMin, yNorth, zSlabEastBot],
                            [spec.xMin, yNorth, zSlabEastTop],
                            [spec.xPivot, yNorth, zSlabWestTop]
                        ]
                    },
                    // South face (visible in hallway)
                    {
                        id: 'south',
                        normal: [0, 1, 0],
                        loop3D: [
                            [spec.xPivot, ySouth, zSlabWestBot],
                            [spec.xPivot, ySouth, zSlabWestTop],
                            [spec.xMin, ySouth, zSlabEastTop],
                            [spec.xMin, ySouth, zSlabEastBot]
                        ]
                    },
                    // East arrival end cap at X = 11,910
                    {
                        id: 'east',
                        normal: [-1, 0, 0],
                        loop3D: [
                            [spec.xMin, yNorth, zSlabEastBot],
                            [spec.xMin, ySouth, zSlabEastBot],
                            [spec.xMin, ySouth, zSlabEastTop],
                            [spec.xMin, yNorth, zSlabEastTop]
                        ]
                    }
                ]
            };

            // E. 3D Balustrade (h = 900 mm along open South edge Y = 9,310..9,370, X = 11,910..15,175)
            const yBalNorth = ySouth - balThick; // 9310
            const yBalSouth = ySouth;            // 9370
            const yBalMid = (yBalNorth + yBalSouth) / 2; // 9340
            const zRailWestTop = 4 * riserH + balH; // 740 + 900 = 1640
            const zRailWestBot = zRailWestTop - 50; // 1590
            const zRailEastTop = spec.zTop + balH;  // 3330 + 900 = 4230
            const zRailEastBot = zRailEastTop - 50; // 4180

            const balustrade3D = {
                heightMm: balH,
                thicknessMm: balThick,
                yMin: yBalNorth,
                yMax: yBalSouth,
                xMin: spec.xMin,
                xMax: spec.xPivot,
                planLoop2D: [
                    [spec.xMin, yBalNorth],
                    [spec.xPivot, yBalNorth],
                    [spec.xPivot, yBalSouth],
                    [spec.xMin, yBalSouth]
                ],
                handrailFaces3D: [
                    // Top of handrail
                    {
                        normal: [0, 0, 1],
                        loop3D: [
                            [spec.xPivot, yBalNorth, zRailWestTop],
                            [spec.xMin, yBalNorth, zRailEastTop],
                            [spec.xMin, yBalSouth, zRailEastTop],
                            [spec.xPivot, yBalSouth, zRailWestTop]
                        ]
                    },
                    // Bottom of handrail
                    {
                        normal: [0, 0, -1],
                        loop3D: [
                            [spec.xPivot, yBalNorth, zRailWestBot],
                            [spec.xPivot, yBalSouth, zRailWestBot],
                            [spec.xMin, yBalSouth, zRailEastBot],
                            [spec.xMin, yBalNorth, zRailEastBot]
                        ]
                    },
                    // South face of handrail
                    {
                        normal: [0, 1, 0],
                        loop3D: [
                            [spec.xPivot, yBalSouth, zRailWestBot],
                            [spec.xPivot, yBalSouth, zRailWestTop],
                            [spec.xMin, yBalSouth, zRailEastTop],
                            [spec.xMin, yBalSouth, zRailEastBot]
                        ]
                    },
                    // North face of handrail
                    {
                        normal: [0, -1, 0],
                        loop3D: [
                            [spec.xPivot, yBalNorth, zRailWestBot],
                            [spec.xMin, yBalNorth, zRailEastBot],
                            [spec.xMin, yBalNorth, zRailEastTop],
                            [spec.xPivot, yBalNorth, zRailWestTop]
                        ]
                    },
                    // West end cap of handrail
                    {
                        normal: [1, 0, 0],
                        loop3D: [
                            [spec.xPivot, yBalNorth, zRailWestBot],
                            [spec.xPivot, yBalNorth, zRailWestTop],
                            [spec.xPivot, yBalSouth, zRailWestTop],
                            [spec.xPivot, yBalSouth, zRailWestBot]
                        ]
                    },
                    // East end cap of handrail
                    {
                        normal: [-1, 0, 0],
                        loop3D: [
                            [spec.xMin, yBalNorth, zRailEastBot],
                            [spec.xMin, yBalSouth, zRailEastBot],
                            [spec.xMin, yBalSouth, zRailEastTop],
                            [spec.xMin, yBalNorth, zRailEastTop]
                        ]
                    }
                ],
                glassPanelLoop3D: [
                    [spec.xPivot, yBalMid, 4 * riserH + 80],
                    [spec.xMin, yBalMid, spec.zTop + 80],
                    [spec.xMin, yBalMid, zRailEastBot],
                    [spec.xPivot, yBalMid, zRailWestBot]
                ],
                posts3D: [
                    { x: spec.xPivot - 25, zBot: 5 * riserH, zTop: zRailWestBot },
                    { x: Math.round((spec.xPivot + spec.xMin) / 2), zBot: 11 * riserH, zTop: Math.round((zRailWestBot + zRailEastBot) / 2) },
                    { x: spec.xMin + 25, zBot: 17 * riserH, zTop: zRailEastBot }
                ].map(p => {
                    const postFaces = buildExtrudedPolygonFaces(
                        [
                            [p.x - 18, yBalMid - 18],
                            [p.x + 18, yBalMid - 18],
                            [p.x + 18, yBalMid + 18],
                            [p.x - 18, yBalMid + 18]
                        ],
                        p.zBot,
                        p.zTop
                    );
                    return postFaces.sideQuads;
                })
            };

            const footprint2D = [
                [spec.xPivot, spec.yMax],
                [spec.xMax, spec.yMax],
                [spec.xMax, spec.yMin],
                [spec.xMin, spec.yMin],
                [spec.xMin, spec.yPivot],
                [spec.xPivot, spec.yPivot]
            ];

            return {
                id: spec.id || 'STAIRS_1',
                stairId: spec.stairId || 'main_staircase',
                name: spec.name,
                cadSpecLabel: spec.cadSpecLabel || '18×18,5×27',
                balustradeLabel: spec.balustradeLabel || 'balustrada h=90',
                floor: spec.floor || 'ground',
                category: 'staircase',
                rooms: spec.rooms || '0.07 Komunikacja -> 1.06 Korytarz',
                northWallId: spec.northWallId || 'GW_7',
                westWallId: spec.westWallId || 'GW_5',
                underStairDoorId: spec.underStairDoorId || 'D_GW7_2',
                x1: spec.xMin,
                x2: spec.xMax,
                y1: spec.yMin,
                y2: spec.yMax,
                xMin: spec.xMin,
                xPivot: spec.xPivot,
                xTurnMid: spec.xTurnMid || 15675,
                xMax: spec.xMax,
                yMin: spec.yMin,
                yPivot: spec.yPivot,
                yMax: spec.yMax,
                zBottom: spec.zBottom,
                zTop: spec.zTop,
                flightWidthMm: spec.flightWidthMm,
                turnWidthMm: spec.turnWidthMm,
                riserCount: spec.riserCount,
                treadCount: spec.treadCount,
                turnStepsCount: spec.turnStepsCount,
                straightTreadsCount: spec.straightTreadsCount,
                straightRisersCount: spec.straightRisersCount,
                riserHeightMm: riserH,
                treadDepthMm: treadD,
                plankThicknessMm: plankH,
                waistSlabThicknessMm: waistH,
                balustradeHeightMm: balH,
                balustradeThicknessMm: balThick,
                planCutLine2D: spec.planCutLine2D,
                footprint2D,
                steps3D,
                topRiser3D,
                waistSlab3D,
                balustrade3D,
                walkingLine3D: spec.walkingLine3D,
                materials: rawStair.materials || {}
            };
        },

        getStairs3D: function () {
            return [
                this.compileStair3D('main_staircase'),
                this.compileStair3D('basement_staircase')
            ];
        },

        getStair3DById: function (id) {
            if (!id || id === 'STAIRS_1' || id === 'main_staircase') {
                return this.compileStair3D('main_staircase');
            }
            if (id === 'STAIRS_BASEMENT' || id === 'basement_staircase') {
                return this.compileStair3D('basement_staircase');
            }
            return null;
        },

        /**
         * Intersect the 3D Staircase solid (turn block + sloped waist slab + steps)
         * with a horizontal cut plane Z = zSlice, returning the exact 2D polygons
         * sliced at that elevation (used by both objects_3d.html slice plane and 2D floor plans).
         */
        sliceStair3DAtElevation: function (stairOrId, zSlice) {
            const st = (stairOrId && stairOrId.steps3D) ? stairOrId : this.compileStair3D(stairOrId);
            const polygons2D = [];

            if (st.id === 'STAIRS_BASEMENT') {
                st.steps3D.forEach(step => {
                    const zMinStep = (step.zConcreteBottom !== undefined) ? step.zConcreteBottom : (step.zBottom - 160);
                    if (zSlice >= zMinStep && zSlice <= step.zTop) {
                        polygons2D.push(step.treadPolygon2D.map(p => [p[0], p[1]]));
                    }
                });
                return { zSlice, polygons2D };
            }

            // 1. Check 4 turn steps (each extends from Z = 0 to step.zTop)
            st.steps3D.forEach(step => {
                if (step.stepNumber <= 4) {
                    if (zSlice >= 0 && zSlice <= step.zTop) {
                        polygons2D.push(step.treadPolygon2D.map(p => [p[0], p[1]]));
                    }
                } else {
                    // Straight step + waist slab interval at step's X span [xEast, xWest]
                    const tWest = (st.xPivot - step.xWest) / (st.xPivot - st.xMin);
                    const tEast = (st.xPivot - step.xEast) / (st.xPivot - st.xMin);
                    const zSoffitWest = st.waistSlab3D.zWestBot + tWest * (st.waistSlab3D.zEastBot - st.waistSlab3D.zWestBot);
                    const zSoffitEast = st.waistSlab3D.zWestBot + tEast * (st.waistSlab3D.zEastBot - st.waistSlab3D.zWestBot);
                    const zMinStep = Math.min(zSoffitWest, zSoffitEast);
                    if (zSlice >= zMinStep && zSlice <= step.zTop) {
                        polygons2D.push(step.treadPolygon2D.map(p => [p[0], p[1]]));
                    }
                }
            });

            return {
                zSlice,
                polygons2D
            };
        },

        /**
         * Project the 3D Staircase onto the 2D Floor Plan for 'basement', 'ground' (Parter),
         * or 'first' (Piętro) using standard architectural 2D section conventions.
         */
        projectStairTo2DPlan: function (stairOrId, options) {
            const opts = options || {};
            const floor = opts.floor || 'ground';
            const st = (stairOrId && stairOrId.steps3D) ? stairOrId : this.compileStair3D(stairOrId);

            if (st.id === 'STAIRS_BASEMENT') {
                const solidRisers2D = [];
                const dashedRisers2D = [];
                const solidTreads2D = [];
                const dashedTreads2D = [];

                if (floor === 'ground') {
                    // Looking down from Ground Floor (0.14 Spiżarnia) into the basement stairwell opening:
                    // all 12 treads and 13 risers are visible and drawn with SOLID lines.
                    st.steps3D.forEach(s => {
                        solidTreads2D.push({
                            stepNumber: s.stepNumber,
                            kind: s.kind,
                            zTop: s.zTop,
                            polygon2D: s.treadPolygon2D
                        });
                        solidRisers2D.push({
                            stepNumber: s.stepNumber,
                            p1: s.riserLine2D[0],
                            p2: s.riserLine2D[1]
                        });
                    });
                    if (st.topRiser3D) {
                        solidRisers2D.push({
                            stepNumber: st.topRiser3D.stepNumber,
                            p1: st.topRiser3D.riserLine2D[0],
                            p2: st.topRiser3D.riserLine2D[1]
                        });
                    }
                } else {
                    // Basement floor ('basement'): Steps 1..5 solid, Steps 6..13 dashed above cut line
                    st.steps3D.forEach(s => {
                        if (s.stepNumber <= 5) {
                            solidTreads2D.push({ stepNumber: s.stepNumber, kind: s.kind, zTop: s.zTop, polygon2D: s.treadPolygon2D });
                            solidRisers2D.push({ stepNumber: s.stepNumber, p1: s.riserLine2D[0], p2: s.riserLine2D[1] });
                        } else {
                            dashedTreads2D.push({ stepNumber: s.stepNumber, kind: s.kind, zTop: s.zTop, polygon2D: s.treadPolygon2D });
                            dashedRisers2D.push({ stepNumber: s.stepNumber, p1: s.riserLine2D[0], p2: s.riserLine2D[1] });
                        }
                    });
                    if (st.topRiser3D) {
                        dashedRisers2D.push({
                            stepNumber: st.topRiser3D.stepNumber,
                            p1: st.topRiser3D.riserLine2D[0],
                            p2: st.topRiser3D.riserLine2D[1]
                        });
                    }
                }

                const yMidLower = Math.round((st.yPivot + st.yMax) / 2); // 5640
                const xMidUpper = Math.round((st.xPivot + st.xMax) / 2); // 5905

                return {
                    stair3D: st,
                    floor,
                    footprint2D: st.footprint2D,
                    turnBoxPolygon2D: [
                        [st.xPivot, st.yMax],
                        [st.xMax, st.yMax],
                        [st.xMax, st.yMin],
                        [st.xPivot, st.yMin]
                    ],
                    fullStraightPolygon2D: [
                        [st.xMin, st.yPivot],
                        [st.xPivot, st.yPivot],
                        [st.xPivot, st.yMax],
                        [st.xMin, st.yMax]
                    ],
                    groundSolidStraightPolygon2D: st.footprint2D,
                    groundDashedStraightPolygon2D: [],
                    cutLine2D: floor === 'basement' ? st.planCutLine2D : null,
                    solidTreads2D,
                    dashedTreads2D,
                    solidRisers2D,
                    dashedRisers2D,
                    balustradeLoop2D: null,
                    walkingLine: {
                        startCircle2D: [st.xMin, yMidLower],
                        solidPoints2D: [
                            [st.xMin, yMidLower],
                            [xMidUpper, yMidLower],
                            [xMidUpper, st.yMin]
                        ],
                        dashedPoints2D: [],
                        arrowTip2D: [xMidUpper, st.yMin],
                        arrowDir: 'north'
                    },
                    labels: {
                        cadSpec: st.cadSpecLabel,
                        balustrade: st.balustradeLabel,
                        specPos2D: [5150, 5600],
                        balustradePos2D: [5905, 4960]
                    }
                };
            }

            // Diagonal cut line on Ground Floor: X(y) from (13690, 8360) to (13420, 9370)
            const cutP1 = st.planCutLine2D[0]; // [13690, 8360]
            const cutP2 = st.planCutLine2D[1]; // [13420, 9370]
            function cutXAtY(y) {
                const t = (y - cutP1[1]) / ((cutP2[1] - cutP1[1]) || 1);
                return cutP1[0] + t * (cutP2[0] - cutP1[0]);
            }

            const turnSteps = st.steps3D.filter(s => s.stepNumber <= 4);
            const straightSteps = st.steps3D.filter(s => s.stepNumber >= 5);

            const solidRisers2D = [];
            const dashedRisers2D = [];
            const solidTreads2D = [];
            const dashedTreads2D = [];

            // 1. Turn steps (1..4) are always below the cut plane -> solid on both floors
            turnSteps.forEach(s => {
                solidTreads2D.push({
                    stepNumber: s.stepNumber,
                    kind: s.kind,
                    zTop: s.zTop,
                    polygon2D: s.treadPolygon2D
                });
                solidRisers2D.push({
                    stepNumber: s.stepNumber,
                    p1: s.riserLine2D[0],
                    p2: s.riserLine2D[1]
                });
            });

            // 2. Straight steps (5..17) + Riser 18
            const allStraightRisersX = straightSteps.map(s => ({
                stepNumber: s.stepNumber,
                x: s.xWest,
                xEast: s.xEast,
                zTop: s.zTop,
                polygon2D: s.treadPolygon2D
            }));
            allStraightRisersX.push({
                stepNumber: st.topRiser3D.stepNumber,
                x: st.topRiser3D.x,
                xEast: st.topRiser3D.x,
                zTop: st.topRiser3D.zTop,
                polygon2D: null
            });

            const yN = st.yMin;   // 8360
            const yS = st.yPivot; // 9370
            const xCutNorth = cutXAtY(yN); // 13690
            const xCutSouth = cutXAtY(yS); // 13420

            allStraightRisersX.forEach(item => {
                const x = item.x;
                if (floor === 'first') {
                    solidRisers2D.push({ stepNumber: item.stepNumber, p1: [x, yN], p2: [x, yS] });
                    if (item.polygon2D) {
                        solidTreads2D.push({ stepNumber: item.stepNumber, kind: 'straight', zTop: item.zTop, polygon2D: item.polygon2D });
                    }
                    return;
                }

                // Ground floor: compare riser X against diagonal cut line [xCutNorth=13690 at yN .. xCutSouth=13420 at yS]
                if (x >= xCutNorth) {
                    // Completely West of (below) cut line -> solid
                    solidRisers2D.push({ stepNumber: item.stepNumber, p1: [x, yN], p2: [x, yS] });
                    if (item.polygon2D && item.xEast >= xCutSouth) {
                        solidTreads2D.push({ stepNumber: item.stepNumber, kind: 'straight', zTop: item.zTop, polygon2D: item.polygon2D });
                    }
                } else if (x <= xCutSouth) {
                    // Completely East of (above) cut line -> dashed
                    dashedRisers2D.push({ stepNumber: item.stepNumber, p1: [x, yN], p2: [x, yS] });
                    if (item.polygon2D) {
                        dashedTreads2D.push({ stepNumber: item.stepNumber, kind: 'straight', zTop: item.zTop, polygon2D: item.polygon2D });
                    }
                } else {
                    // Intersects diagonal cut line at yCross (e.g. Riser 10 at X = 13,555 crosses at Y = 8,865)
                    const tCross = (x - cutP1[0]) / ((cutP2[0] - cutP1[0]) || 1);
                    const yCross = Math.round(cutP1[1] + tCross * (cutP2[1] - cutP1[1]));
                    // North segment [yN .. yCross] is above cut line (dashed); South segment [yCross .. yS] is below cut line (solid)
                    dashedRisers2D.push({ stepNumber: item.stepNumber, p1: [x, yN], p2: [x, yCross] });
                    solidRisers2D.push({ stepNumber: item.stepNumber, p1: [x, yCross], p2: [x, yS] });
                }
            });

            // Polygon for the solid lower portion of the straight flight on Ground Floor (from X = 15,175 to the diagonal cut line)
            const groundSolidStraightPolygon2D = [
                [st.xPivot, yN],
                [xCutNorth, yN],
                [xCutSouth, yS],
                [st.xPivot, yS]
            ];
            // Polygon for the dashed upper portion of the straight flight on Ground Floor (from the diagonal cut line to X = 11,665)
            const groundDashedStraightPolygon2D = [
                [xCutNorth, yN],
                [st.xMin, yN],
                [st.xMin, yS],
                [xCutSouth, yS]
            ];

            const yCenter = Math.round((yN + yS) / 2); // 8865
            const xCutMid = Math.round(cutXAtY(yCenter)); // 13555
            const xTurnCenter = st.xTurnMid; // 15675

            return {
                stair3D: st,
                floor,
                footprint2D: st.footprint2D,
                turnBoxPolygon2D: [
                    [st.xPivot, st.yMax],
                    [st.xMax, st.yMax],
                    [st.xMax, st.yMin],
                    [st.xPivot, st.yMin]
                ],
                fullStraightPolygon2D: [
                    [st.xMin, yN],
                    [st.xPivot, yN],
                    [st.xPivot, yS],
                    [st.xMin, yS]
                ],
                groundSolidStraightPolygon2D,
                groundDashedStraightPolygon2D,
                cutLine2D: floor === 'ground' ? [cutP1, cutP2] : null,
                solidTreads2D,
                dashedTreads2D,
                solidRisers2D,
                dashedRisers2D,
                balustradeLoop2D: st.balustrade3D.planLoop2D,
                walkingLine: {
                    startCircle2D: [xTurnCenter, st.yMax],
                    solidPoints2D: floor === 'ground'
                        ? [[xTurnCenter, st.yMax], [xTurnCenter, yCenter], [xCutMid, yCenter]]
                        : [[xTurnCenter, st.yMax], [xTurnCenter, yCenter], [st.xMin, yCenter]],
                    dashedPoints2D: floor === 'ground'
                        ? [[xCutMid, yCenter], [st.xMin, yCenter]]
                        : [],
                    arrowTip2D: floor === 'ground'
                        ? [xCutMid, yCenter]
                        : [st.xMin, yCenter]
                },
                labels: {
                    cadSpec: st.cadSpecLabel,
                    balustrade: st.balustradeLabel,
                    specPos2D: [14450, yN + 250],
                    balustradePos2D: [13950, yS + 230]
                }
            };
        },

        // =====================================================================
        // 3D MONOLITHIC FLOOR SLAB B-REP COMPILER (FLOOR_UPPER)
        // =====================================================================
        compileFloor3D: function (floorObjOrId) {
            const rawFloors = (wallsData && Array.isArray(wallsData.floors)) ? wallsData.floors : [];
            const raw = (typeof floorObjOrId === 'object' && floorObjOrId)
                ? floorObjOrId
                : (rawFloors.find(f => f.id === floorObjOrId) || rawFloors[0] || {
                    id: 'FLOOR_UPPER',
                    name: 'FLOOR_UPPER — Upper Floor Slab (Strop nad parterem +2.96..+3.33 m)',
                    floor: 'first',
                    category: 'floor',
                    zBottom: 2960,
                    zTop: 3330,
                    thickness: 370,
                    rooms: '1.01 Sypialnia, 1.02 & 1.03 Łazienka, 1.04 & 1.05 Pokój, 1.06 Korytarz (Walkway & Landing), 1.08 Garderoba',
                    specs: 'Single monolithic 12-vertex orthogonal slab • Z = 2,960..3,330 mm (370 mm = 20 cm RC slab + 17 cm insulation/screed/oak finish) • Inside 38 cm exterior walls; excludes High Living Room, High Hall, and Stairwell',
                    footprint2D: [
                        [20325, 3170],
                        [6495, 3170],
                        [6495, 6270],
                        [6315, 6270],
                        [6315, 11200],
                        [10695, 11200],
                        [10695, 9370],
                        [11910, 9370],
                        [11910, 8360],
                        [15535, 8360],
                        [15535, 11200],
                        [20325, 11200]
                    ],
                    excludedVoids: []
                });

            const poly2D = raw.footprint2D || [];
            const holes2D = Array.isArray(raw.holes2D) ? raw.holes2D : [];
            const zBot = (raw.zBottom !== undefined && raw.zBottom !== null) ? Number(raw.zBottom) : 2960;
            const zTop = (raw.zTop !== undefined && raw.zTop !== null) ? Number(raw.zTop) : 3330;
            const thick = (raw.thickness !== undefined && raw.thickness !== null) ? Number(raw.thickness) : (zTop - zBot);

            const topLoop3D = poly2D.map(p => [p[0], p[1], zTop]);
            const bottomLoop3D = poly2D.slice().reverse().map(p => [p[0], p[1], zBot]);
            const holeLoops3D = [];

            // Vertical perimeter faces around the slab outer boundary
            const sideQuads3D = [];
            for (let i = 0; i < poly2D.length; i++) {
                const a = poly2D[i];
                const b = poly2D[(i + 1) % poly2D.length];
                const dx = b[0] - a[0];
                const dy = b[1] - a[1];
                const len = Math.hypot(dx, dy) || 1;
                const normal = [
                    Math.round((-dy / len) * 1000) / 1000,
                    Math.round((dx / len) * 1000) / 1000,
                    0
                ];
                sideQuads3D.push({
                    edgeIndex: i,
                    lengthMm: Math.round(len),
                    normal,
                    loop3D: [
                        [a[0], a[1], zBot],
                        [b[0], b[1], zBot],
                        [b[0], b[1], zTop],
                        [a[0], a[1], zTop]
                    ]
                });
            }

            // Vertical interior reveal faces around each stairwell/void hole in holes2D
            holes2D.forEach((hole, hIdx) => {
                const hPoly = Array.isArray(hole) ? hole : (hole.polygon2D || []);
                if (hPoly.length < 3) return;
                holeLoops3D.push({
                    id: hole.id || `HOLE_${hIdx + 1}`,
                    topLoop3D: hPoly.map(p => [p[0], p[1], zTop]),
                    bottomLoop3D: hPoly.slice().reverse().map(p => [p[0], p[1], zBot])
                });
                for (let i = 0; i < hPoly.length; i++) {
                    const a = hPoly[i];
                    const b = hPoly[(i + 1) % hPoly.length];
                    const dx = b[0] - a[0];
                    const dy = b[1] - a[1];
                    const len = Math.hypot(dx, dy) || 1;
                    // Inward normal pointing into the hole opening
                    const normal = [
                        Math.round((dy / len) * 1000) / 1000,
                        Math.round((-dx / len) * 1000) / 1000,
                        0
                    ];
                    sideQuads3D.push({
                        edgeIndex: poly2D.length + i,
                        isHoleEdge: true,
                        holeId: hole.id || `HOLE_${hIdx + 1}`,
                        lengthMm: Math.round(len),
                        normal,
                        loop3D: [
                            [b[0], b[1], zBot],
                            [a[0], a[1], zBot],
                            [a[0], a[1], zTop],
                            [b[0], b[1], zTop]
                        ]
                    });
                }
            });

            // Rectilinear 2D cell decomposition of the non-convex orthogonal footprint minus holes2D
            function pointInPoly2D(x, y, loop) {
                let inside = false;
                for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
                    const xi = loop[i][0], yi = loop[i][1];
                    const xj = loop[j][0], yj = loop[j][1];
                    const intersect = ((yi > y) !== (yj > y)) &&
                        (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi);
                    if (intersect) inside = !inside;
                }
                return inside;
            }

            const xSet = new Set();
            const ySet = new Set();
            poly2D.forEach(p => {
                xSet.add(p[0]);
                ySet.add(p[1]);
            });
            holes2D.forEach(hole => {
                const hPoly = Array.isArray(hole) ? hole : (hole.polygon2D || []);
                hPoly.forEach(p => {
                    xSet.add(p[0]);
                    ySet.add(p[1]);
                });
            });
            const xCoords = Array.from(xSet).sort((a, b) => a - b);
            const yCoords = Array.from(ySet).sort((a, b) => a - b);

            const cells2D = [];
            const topCellQuads3D = [];
            const bottomCellQuads3D = [];
            let totalAreaMm2 = 0;

            for (let i = 0; i + 1 < xCoords.length; i++) {
                const x0 = xCoords[i];
                const x1 = xCoords[i + 1];
                if (x1 - x0 < 1) continue;
                const xm = (x0 + x1) / 2;
                for (let j = 0; j + 1 < yCoords.length; j++) {
                    const y0 = yCoords[j];
                    const y1 = yCoords[j + 1];
                    if (y1 - y0 < 1) continue;
                    const ym = (y0 + y1) / 2;
                    if (!pointInPoly2D(xm, ym, poly2D)) continue;
                    let insideHole = false;
                    for (let h = 0; h < holes2D.length; h++) {
                        const hPoly = Array.isArray(holes2D[h]) ? holes2D[h] : (holes2D[h].polygon2D || []);
                        if (hPoly.length >= 3 && pointInPoly2D(xm, ym, hPoly)) {
                            insideHole = true;
                            break;
                        }
                    }
                    if (insideHole) continue;

                    const areaMm2 = (x1 - x0) * (y1 - y0);
                    totalAreaMm2 += areaMm2;
                    cells2D.push({ x0, y0, x1, y1, areaM2: Math.round((areaMm2 / 1e6) * 100) / 100 });
                    topCellQuads3D.push([
                        [x0, y0, zTop],
                        [x1, y0, zTop],
                        [x1, y1, zTop],
                        [x0, y1, zTop]
                    ]);
                    bottomCellQuads3D.push([
                        [x0, y1, zBot],
                        [x1, y1, zBot],
                        [x1, y0, zBot],
                        [x0, y0, zBot]
                    ]);
                }
            }

            const xs = poly2D.map(p => p[0]);
            const ys = poly2D.map(p => p[1]);

            const xMin = Math.min.apply(null, xs);
            const xMax = Math.max.apply(null, xs);
            const yMin = Math.min.apply(null, ys);
            const yMax = Math.max.apply(null, ys);

            return {
                id: raw.id || 'FLOOR_UPPER',
                name: raw.name || 'FLOOR_UPPER — Upper Floor Slab (+2.96..+3.33 m)',
                floor: raw.floor || 'first',
                category: raw.category || 'floor',
                parentGroup: raw.parentGroup || null,
                layerIndex: (raw.layerIndex !== undefined && raw.layerIndex !== null) ? Number(raw.layerIndex) : null,
                layerRole: raw.layerRole || null,
                materialLabel: raw.materialLabel || '',
                zBottom: zBot,
                zTop,
                thickness: thick,
                x1: xMin,
                x2: xMax,
                y1: yMin,
                y2: yMax,
                xMin,
                xMax,
                yMin,
                yMax,
                areaM2: Math.round((totalAreaMm2 / 1e6) * 100) / 100,
                rooms: raw.rooms || '',
                specs: raw.specs || '',
                footprint2D: poly2D,
                holes2D,
                holeLoops3D,
                excludedVoids: raw.excludedVoids || [],
                topLoop3D,
                bottomLoop3D,
                sideQuads3D,
                cells2D,
                topCellQuads3D,
                bottomCellQuads3D
            };
        },

        getFloors3D: function () {
            const rawFloors = (wallsData && Array.isArray(wallsData.floors)) ? wallsData.floors : [];
            if (rawFloors.length === 0) {
                return [
                    this.compileFloor3D('FLOOR_BASEMENT'),
                    this.compileFloor3D('FLOOR_LOWER'),
                    this.compileFloor3D('FLOOR_UPPER'),
                    this.compileFloor3D('ROOF_GYM'),
                    this.compileFloor3D('ROOF_GARAGE'),
                    this.compileFloor3D('ROOF_UPPER')
                ];
            }
            return rawFloors.map(f => this.compileFloor3D(f));
        },

        getFloorLayersByGroup: function (groupId) {
            if (!groupId) return [];
            return this.getFloors3D()
                .filter(f => f.parentGroup === groupId)
                .sort((a, b) => (a.layerIndex || 0) - (b.layerIndex || 0));
        },

        getFloor3DById: function (id) {
            const floors = this.getFloors3D();
            if (!id) return floors[0] || null;
            const exact = floors.find(f => f.id === id);
            if (exact) return exact;
            // Composite lookup by parentGroup (e.g. 'FLOOR_UPPER' 20+8+7+2 = 37 cm, 'FLOOR_LOWER' 20+13+7+2 = 42 cm)
            const groupLayers = floors
                .filter(f => f.parentGroup === id)
                .sort((a, b) => (a.layerIndex || 0) - (b.layerIndex || 0));
            if (groupLayers.length > 0) {
                const topLayer = groupLayers[groupLayers.length - 1];
                const zBottom = Math.min.apply(null, groupLayers.map(l => l.zBottom));
                const zTop = Math.max.apply(null, groupLayers.map(l => l.zTop));
                const groupLabel = id === 'FLOOR_LOWER'
                    ? 'Composite Lower Floor Assembly'
                    : (id === 'FLOOR_UPPER' ? 'Composite Upper Floor Assembly' : 'Composite Floor Assembly');
                const composite = this.compileFloor3D({
                    id,
                    name: `${id} — ${groupLabel} (${(zTop - zBottom) / 10} cm: ${groupLayers.map(l => `${l.thickness / 10} cm ${l.layerRole || ''}`).join(' + ')})`,
                    floor: topLayer.floor,
                    category: topLayer.category,
                    zBottom,
                    zTop,
                    thickness: zTop - zBottom,
                    rooms: topLayer.rooms,
                    specs: groupLayers.map(l => `${l.thickness / 10} cm ${l.materialLabel || l.layerRole}`).join(' + '),
                    footprint2D: topLayer.footprint2D,
                    holes2D: topLayer.holes2D,
                    excludedVoids: topLayer.excludedVoids
                });
                composite.layers = groupLayers;
                return composite;
            }
            return null;
        },

        getRoofs3D: function () {
            return this.getFloors3D().filter(f => f.category === 'roof');
        },

        getRoof3DById: function (id) {
            const roofs = this.getRoofs3D();
            if (!id) return roofs[0] || null;
            return roofs.find(r => r.id === id) || null;
        },

        sliceFloor3DAtElevation: function (floorObjOrId, zSlice) {
            const fl = (floorObjOrId && floorObjOrId.footprint2D && floorObjOrId.topLoop3D)
                ? floorObjOrId
                : this.compileFloor3D(floorObjOrId);
            if (!fl || zSlice < fl.zBottom || zSlice > fl.zTop) {
                return { zSlice, polygons2D: [] };
            }
            const polys = [fl.footprint2D];
            (fl.holes2D || []).forEach(h => {
                const hp = Array.isArray(h) ? h : (h.polygon2D || []);
                if (hp.length >= 3) polys.push(hp);
            });
            return {
                zSlice,
                polygons2D: polys
            };
        },

        // =====================================================================
        // 3D FURNITURE & CABINET B-REP COMPILER (Skeleton + Fronts)
        // =====================================================================
        compileFurniture3D: function (furnObjOrId) {
            const rawList = (furnitureData && Array.isArray(furnitureData.furniture)) ? furnitureData.furniture : [];
            const raw = (typeof furnObjOrId === 'object' && furnObjOrId)
                ? furnObjOrId
                : (rawList.find(item => item.id === furnObjOrId || (Array.isArray(item.aliasIds) && item.aliasIds.includes(furnObjOrId))) || rawList[0]);
            if (!raw) return null;

            function compileBoxPart3D(part, partGroup) {
                const x0 = Number(part.x0), x1 = Number(part.x1);
                const y0 = Number(part.y0), y1 = Number(part.y1);
                const z0 = Number(part.z0), z1 = Number(part.z1);

                const faces3D = Array.isArray(part.faces3D) ? part.faces3D : [
                    // Front (South +Y)
                    {
                        side: 'south',
                        normal: [0, 1, 0],
                        loop3D: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]
                    },
                    // Back (North -Y)
                    {
                        side: 'north',
                        normal: [0, -1, 0],
                        loop3D: [[x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1]]
                    },
                    // West (+X)
                    {
                        side: 'west',
                        normal: [1, 0, 0],
                        loop3D: [[x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1]]
                    },
                    // East (-X)
                    {
                        side: 'east',
                        normal: [-1, 0, 0],
                        loop3D: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]
                    },
                    // Top (+Z)
                    {
                        side: 'top',
                        normal: [0, 0, 1],
                        loop3D: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]
                    },
                    // Bottom (-Z)
                    {
                        side: 'bottom',
                        normal: [0, 0, -1],
                        loop3D: [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]]
                    }
                ];

                return {
                    id: part.id,
                    name: part.name || part.id,
                    group: partGroup, // 'skeleton' | 'fronts'
                    role: part.role || partGroup,
                    material: part.material || 'carcass_melamine',
                    colorRgb: Array.isArray(part.colorRgb) ? part.colorRgb : [0.90, 0.87, 0.80],
                    wireColorRgba: Array.isArray(part.wireColorRgba) ? part.wireColorRgba : null,
                    isReflectiveGlass: !!part.isReflectiveGlass,
                    x0, x1, y0, y1, z0, z1,
                    widthMm: x1 - x0,
                    depthMm: y1 - y0,
                    heightMm: z1 - z0,
                    footprint2D: Array.isArray(part.footprint2D) ? part.footprint2D : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
                    slicePolygons2D: Array.isArray(part.slicePolygons2D) ? part.slicePolygons2D : null,
                    wireframeLines3D: Array.isArray(part.wireframeLines3D) ? part.wireframeLines3D : null,
                    faces3D
                };
            }

            let activeMatSpec = null;
            if (typeof MaterialStore !== 'undefined' && typeof MaterialStore.getMaterialSpec === 'function') {
                activeMatSpec = MaterialStore.getMaterialSpec(raw.id);
            } else if (typeof globalThis !== 'undefined' && globalThis.MaterialStore && typeof globalThis.MaterialStore.getMaterialSpec === 'function') {
                activeMatSpec = globalThis.MaterialStore.getMaterialSpec(raw.id);
            } else if (typeof require === 'function') {
                try {
                    const ms = require('./material-store.js');
                    if (ms && typeof ms.getMaterialSpec === 'function') {
                        activeMatSpec = ms.getMaterialSpec(raw.id);
                    }
                } catch (_e) { /* ignore */ }
            }

            const skeletonParts3D = (raw.skeleton || []).map(p => {
                const compiled = compileBoxPart3D(p, 'skeleton');
                if (activeMatSpec && compiled.role === 'backsplash_glass') {
                    compiled.material = activeMatSpec.id;
                    compiled.materialLabel = activeMatSpec.technicalName || activeMatSpec.name;
                    compiled.colorRgb = activeMatSpec.colorRgb.slice();
                    compiled.edgeColorRgb = Array.isArray(activeMatSpec.edgeColorRgb) ? activeMatSpec.edgeColorRgb.slice() : [0.32, 0.82, 0.92];
                    compiled.wireColorRgba = Array.isArray(activeMatSpec.wireColorRgba) ? activeMatSpec.wireColorRgba.slice() : null;
                    compiled.isReflectiveGlass = true;

                    // Add diamond-polished inner chamfer bevel loop on the West Wall glass pane if not already custom-defined
                    if (!Array.isArray(p.wireframeLines3D) || p.wireframeLines3D.length === 0) {
                        const fx = compiled.x0 - 0.3;
                        const bev = 10;
                        const yA = compiled.y0 + bev;
                        const yB = compiled.y1 - bev;
                        const zA = compiled.z0 + bev;
                        const zB = compiled.z1 - bev;
                        compiled.wireframeLines3D = [
                            [[fx, yA, zA], [fx, yB, zA], [fx, yB, zB], [fx, yA, zB], [fx, yA, zA]]
                        ];
                    } else if (raw.id === 'KITCHEN_SPLASHBACK_GLASS_NORTH' && WindowStore && typeof WindowStore.get === 'function') {
                        try {
                            const winO1 = WindowStore.get('O1');
                            if (winO1 && Number.isFinite(Number(winO1.x)) && Number.isFinite(Number(winO1.width))) {
                                const x0 = Number(raw.x1) || 8335;
                                const x3 = Number(raw.x2) || 11910;
                                const x1 = Math.max(x0 + 40, Math.min(x3 - 100, Number(winO1.x)));
                                const x2 = Math.max(x1 + 100, Math.min(x3 - 40, Number(winO1.x) + Number(winO1.width)));
                                const y0 = 3170;
                                const y1 = 3175;
                                const z0 = 900;
                                const z1 = Math.max(z0 + 50, Math.min(1450, Number(winO1.sill) || 1100));
                                const z2 = 1500;
                                const b = 14;
                                compiled.faces3D = [
                                    { side: 'south_east_wing', normal: [0, 1, 0], noWireframe: true, loop3D: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z2], [x0, y1, z2]] },
                                    { side: 'south_window_sill', normal: [0, 1, 0], noWireframe: true, loop3D: [[x1, y1, z0], [x2, y1, z0], [x2, y1, z1], [x1, y1, z1]] },
                                    { side: 'south_west_wing', normal: [0, 1, 0], noWireframe: true, loop3D: [[x2, y1, z0], [x3, y1, z0], [x3, y1, z2], [x2, y1, z2]] },
                                    { side: 'north_east_wing', normal: [0, -1, 0], noWireframe: true, loop3D: [[x1, y0, z0], [x0, y0, z0], [x0, y0, z2], [x1, y0, z2]] },
                                    { side: 'north_window_sill', normal: [0, -1, 0], noWireframe: true, loop3D: [[x2, y0, z0], [x1, y0, z0], [x1, y0, z1], [x2, y0, z1]] },
                                    { side: 'north_west_wing', normal: [0, -1, 0], noWireframe: true, loop3D: [[x3, y0, z0], [x2, y0, z0], [x2, y0, z2], [x3, y0, z2]] },
                                    { side: 'bottom', normal: [0, 0, -1], noWireframe: true, loop3D: [[x0, y0, z0], [x3, y0, z0], [x3, y1, z0], [x0, y1, z0]] },
                                    { side: 'east_outer', normal: [-1, 0, 0], noWireframe: true, loop3D: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z2], [x0, y0, z2]] },
                                    { side: 'top_east', normal: [0, 0, 1], noWireframe: true, loop3D: [[x0, y1, z2], [x1, y1, z2], [x1, y0, z2], [x0, y0, z2]] },
                                    { side: 'notch_east', normal: [1, 0, 0], noWireframe: true, loop3D: [[x1, y1, z1], [x1, y0, z1], [x1, y0, z2], [x1, y1, z2]] },
                                    { side: 'top_sill', normal: [0, 0, 1], noWireframe: true, loop3D: [[x1, y1, z1], [x2, y1, z1], [x2, y0, z1], [x1, y0, z1]] },
                                    { side: 'notch_west', normal: [-1, 0, 0], noWireframe: true, loop3D: [[x2, y0, z1], [x2, y1, z1], [x2, y1, z2], [x2, y0, z2]] },
                                    { side: 'top_west', normal: [0, 0, 1], noWireframe: true, loop3D: [[x2, y1, z2], [x3, y1, z2], [x3, y0, z2], [x2, y0, z2]] },
                                    { side: 'west_outer', normal: [1, 0, 0], noWireframe: true, loop3D: [[x3, y1, z0], [x3, y0, z0], [x3, y0, z2], [x3, y1, z2]] }
                                ];
                                compiled.wireframeLines3D = [
                                    [[x0, y1 + 0.2, z0], [x3, y1 + 0.2, z0], [x3, y1 + 0.2, z2], [x2, y1 + 0.2, z2], [x2, y1 + 0.2, z1], [x1, y1 + 0.2, z1], [x1, y1 + 0.2, z2], [x0, y1 + 0.2, z2], [x0, y1 + 0.2, z0]],
                                    [[x0 + b, y1 + 0.3, z0 + b], [x3 - b, y1 + 0.3, z0 + b], [x3 - b, y1 + 0.3, z2 - b], [x2 + b, y1 + 0.3, z2 - b], [x2 + b, y1 + 0.3, z1 - b], [x1 - b, y1 + 0.3, z1 - b], [x1 - b, y1 + 0.3, z2 - b], [x0 + b, y1 + 0.3, z2 - b], [x0 + b, y1 + 0.3, z0 + b]]
                                ];
                            }
                        } catch (_e) { /* ignore */ }
                    }
                } else if (activeMatSpec && compiled.role === 'worktop') {
                    compiled.material = activeMatSpec.id;
                    compiled.materialLabel = activeMatSpec.technicalName || activeMatSpec.name;
                    compiled.colorRgb = activeMatSpec.colorRgb.slice();
                    compiled.wireColorRgba = Array.isArray(activeMatSpec.wireColorRgba) ? activeMatSpec.wireColorRgba.slice() : null;
                }
                return compiled;
            });
            const frontParts3D = (raw.fronts || []).map(p => compileBoxPart3D(p, 'fronts'));

            const xMin = Number(raw.x1);
            const xMax = Number(raw.x2);
            const yMin = Number(raw.y1);
            const yMax = Number(raw.y2);
            const zBot = Number(raw.zBottom || 0);
            const zTop = Number(raw.zTop || 870);

            const footprint2D = Array.isArray(raw.footprint2D) ? raw.footprint2D : [
                [xMin, yMin],
                [xMax, yMin],
                [xMax, yMax],
                [xMin, yMax]
            ];

            const cornerVertices3D = [
                [xMin, yMin, zBot],
                [xMax, yMin, zBot],
                [xMax, yMax, zBot],
                [xMin, yMax, zBot],
                [xMin, yMin, zTop],
                [xMax, yMin, zTop],
                [xMax, yMax, zTop],
                [xMin, yMax, zTop]
            ];

            return {
                id: raw.id,
                aliasIds: Array.isArray(raw.aliasIds) ? raw.aliasIds : [],
                name: raw.name || raw.id,
                shortName: raw.shortName || raw.name || raw.id,
                category: raw.category || 'cabinet',
                subtype: raw.subtype || 'base_cabinet',
                floor: raw.floor || 'ground',
                room: raw.room || '0.13 Kuchnia',
                hostWallId: raw.hostWallId || 'EW_NORTH_RECESSED',
                viewId: raw.viewId || 'kitchen_north_wall',
                x1: xMin,
                x2: xMax,
                y1: yMin,
                y2: yMax,
                xMin,
                xMax,
                yMin,
                yMax,
                zBottom: zBot,
                zTop,
                widthMm: raw.widthMm || (xMax - xMin),
                depthMm: raw.depthMm || (yMax - yMin),
                carcassDepthMm: raw.carcassDepthMm !== undefined ? raw.carcassDepthMm : 580,
                frontThicknessMm: raw.frontThicknessMm !== undefined ? raw.frontThicknessMm : 20,
                plinthHeightMm: raw.plinthHeightMm !== undefined ? raw.plinthHeightMm : 150,
                bodyHeightMm: raw.bodyHeightMm !== undefined ? raw.bodyHeightMm : 720,
                heightMm: raw.heightMm || (zTop - zBot),
                boardThicknessMm: raw.boardThicknessMm || 18,
                normal: raw.normal || [0, 1, 0],
                specs: raw.specs || '',
                description: raw.description || '',
                footprint2D,
                cornerVertices3D,
                skeletonParts3D,
                frontParts3D
            };
        },

        getFurniture3D: function () {
            const rawList = (furnitureData && Array.isArray(furnitureData.furniture)) ? furnitureData.furniture : [];
            const fixedList = rawList.map(item => this.compileFurniture3D(item)).filter(Boolean);
            let roomFurnList = [];
            if (typeof RoomFurnitureStore !== 'undefined' && typeof RoomFurnitureStore.getAllCompiled3D === 'function') {
                roomFurnList = RoomFurnitureStore.getAllCompiled3D();
            } else if (typeof globalThis !== 'undefined' && globalThis.RoomFurnitureStore && typeof globalThis.RoomFurnitureStore.getAllCompiled3D === 'function') {
                roomFurnList = globalThis.RoomFurnitureStore.getAllCompiled3D();
            } else if (typeof require === 'function') {
                try {
                    const rfs = require('./room-furniture-store.js');
                    if (rfs && typeof rfs.getAllCompiled3D === 'function') {
                        roomFurnList = rfs.getAllCompiled3D();
                    }
                } catch (_e) { /* ignore */ }
            }
            return fixedList.concat(roomFurnList);
        },

        getFurniture3DById: function (id) {
            const list = this.getFurniture3D();
            if (!id) return list[0] || null;
            return list.find(item => item.id === id || (Array.isArray(item.aliasIds) && item.aliasIds.includes(id))) || null;
        },

        sliceFurniture3DAtElevation: function (furnObjOrId, zSlice, options) {
            const opts = options || {};
            const includeFronts = opts.includeFronts !== false;
            const includeSkeleton = opts.includeSkeleton !== false;
            const furn = (furnObjOrId && Array.isArray(furnObjOrId.skeletonParts3D))
                ? furnObjOrId
                : this.compileFurniture3D(furnObjOrId);
            if (!furn || zSlice < furn.zBottom || zSlice > furn.zTop) {
                return { zSlice, polygons2D: [] };
            }
            const polygons2D = [];
            if (includeSkeleton) {
                furn.skeletonParts3D.forEach(part => {
                    if (zSlice >= part.z0 && zSlice <= part.z1) {
                        if (Array.isArray(part.slicePolygons2D)) {
                            part.slicePolygons2D.forEach(poly => polygons2D.push(poly));
                        } else if (Array.isArray(part.footprint2D)) {
                            polygons2D.push(part.footprint2D);
                        } else if (part.x0 !== undefined && part.x1 !== undefined) {
                            polygons2D.push([[part.x0, part.y0], [part.x1, part.y0], [part.x1, part.y1], [part.x0, part.y1]]);
                        }
                    }
                });
            }
            if (includeFronts) {
                furn.frontParts3D.forEach(part => {
                    if (zSlice >= part.z0 && zSlice <= part.z1) {
                        if (Array.isArray(part.slicePolygons2D)) {
                            part.slicePolygons2D.forEach(poly => polygons2D.push(poly));
                        } else if (Array.isArray(part.footprint2D)) {
                            polygons2D.push(part.footprint2D);
                        } else if (part.x0 !== undefined && part.x1 !== undefined) {
                            polygons2D.push([[part.x0, part.y0], [part.x1, part.y0], [part.x1, part.y1], [part.x0, part.y1]]);
                        }
                    }
                });
            }
            return {
                zSlice,
                polygons2D
            };
        },

        getSockets3D: function (options) {
            if (typeof SocketStore !== 'undefined' && typeof SocketStore.getAllCompiled3D === 'function') {
                return SocketStore.getAllCompiled3D(options);
            }
            if (typeof globalThis !== 'undefined' && globalThis.SocketStore && typeof globalThis.SocketStore.getAllCompiled3D === 'function') {
                return globalThis.SocketStore.getAllCompiled3D(options);
            }
            if (typeof require === 'function') {
                try {
                    const ss = require('./socket-store.js');
                    if (ss && typeof ss.getAllCompiled3D === 'function') {
                        return ss.getAllCompiled3D(options);
                    }
                } catch (_e) { /* ignore */ }
            }
            return [];
        },

        getSocket3DById: function (id, options) {
            const list = this.getSockets3D(options);
            if (!id) return list[0] || null;
            return list.find(item => item.id === id || item.socketId === id || (Array.isArray(item.memberIds) && item.memberIds.includes(id))) || null;
        },

        getPipes3D: function () {
            if (typeof PipeStore !== 'undefined' && typeof PipeStore.getAllCompiled3D === 'function') {
                return PipeStore.getAllCompiled3D();
            }
            if (typeof globalThis !== 'undefined' && globalThis.PipeStore && typeof globalThis.PipeStore.getAllCompiled3D === 'function') {
                return globalThis.PipeStore.getAllCompiled3D();
            }
            if (typeof require === 'function') {
                try {
                    const ps = require('./pipe-store.js');
                    if (ps && typeof ps.getAllCompiled3D === 'function') {
                        return ps.getAllCompiled3D();
                    }
                } catch (_e) { /* ignore */ }
            }
            return [];
        },

        getPipe3DById: function (id) {
            const list = this.getPipes3D();
            if (!id) return list[0] || null;
            return list.find(item => item.id === id) || null;
        }
    };

    return WallService;
}));
