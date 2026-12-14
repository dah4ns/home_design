/**
 * pipe-store.js
 * Reactive data access layer and 3D B-Rep geometry compiler for Plastic Sewage Pipes ('pipes').
 * Backed by PersistenceService (js/persistence.js) and seeded from data/pipes.js.
 *
 * Generates smooth cylindrical 3D PVC-U pipe meshes, socket bells (kielichy), EPDM seal collars,
 * spherical joint hubs/elbows, and automatic concrete-floor penetration sleeves for pipes
 * passing through FLOOR_UPPER_CONCRETE (Z = 2,960..3,160 mm).
 */
(function (root, factory) {
    if (typeof module === 'object' && typeof module.exports === 'object') {
        module.exports = factory(
            require('./persistence.js'),
            require('../data/pipes.js')
        );
    } else {
        root.PipeStore = factory(
            root.PersistenceService,
            root.DEFAULT_PIPES_DATA || root.BUILDING_PIPES_DATA
        );
    }
}(typeof self !== 'undefined' ? self : this, function (PersistenceService, initialPipesData) {
    'use strict';

    const ENTITY_TYPE = 'pipes';
    const ALLOWED_DIAMETERS = [50, 75, 110, 160];
    const ALLOWED_KINDS = ['branch', 'riser', 'floor_penetration', 'collector'];
    const ALLOWED_FLOORS = ['basement', 'ground', 'first', 'all'];

    // Canonical FLOOR_UPPER 12-vertex footprint (matches data/walls.js)
    const UPPER_SLAB_FOOTPRINT = [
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
    ];

    const CONCRETE_Z_BOT = 2960;
    const CONCRETE_Z_TOP = 3160;
    const INSULATION_Z_TOP = 3240;
    const SCREED_Z_TOP = 3310;
    const FLOORING_Z_TOP = 3330;

    const MATERIAL_SPEC = (initialPipesData && initialPipesData.material) ? initialPipesData.material : {
        id: 'pvc_u_kg_orange',
        name: 'PVC-U / PP Sewage Plastic (KG Orange)',
        shortName: 'Orange PVC-U',
        colorHex: '#ea580c',
        colorRgb: [0.92, 0.35, 0.05],
        socketColorHex: '#c2410c',
        socketColorRgb: [0.78, 0.27, 0.04],
        gasketColorHex: '#1e293b',
        gasketColorRgb: [0.12, 0.16, 0.22],
        sleeveColorHex: '#e11d48',
        sleeveColorRgb: [0.88, 0.15, 0.28]
    };

    const DIAMETER_CATALOG = (initialPipesData && initialPipesData.diameters) ? initialPipesData.diameters : {
        50: { dn: 50, outerMm: 50, socketOuterMm: 58, socketLengthMm: 48, recommendedSlopePct: 2.0, label: 'Ø 50 mm (DN 50)', usage: 'Sink / shower / basin' },
        75: { dn: 75, outerMm: 75, socketOuterMm: 86, socketLengthMm: 54, recommendedSlopePct: 2.0, label: 'Ø 75 mm (DN 75)', usage: 'Multi-fixture branch' },
        110: { dn: 110, outerMm: 110, socketOuterMm: 124, socketLengthMm: 64, recommendedSlopePct: 2.0, label: 'Ø 110 mm (DN 110)', usage: 'WC / vertical stack' },
        160: { dn: 160, outerMm: 160, socketOuterMm: 178, socketLengthMm: 78, recommendedSlopePct: 1.5, label: 'Ø 160 mm (DN 160)', usage: 'Main house collector' }
    };

    const UPPER_FLOOR_LAYERS = (initialPipesData && Array.isArray(initialPipesData.upperFloorLayers))
        ? initialPipesData.upperFloorLayers
        : [];

    const ROOM_SCOPES = (initialPipesData && Array.isArray(initialPipesData.roomScopes))
        ? initialPipesData.roomScopes
        : [];

    const DEFAULT_PIPES = Array.isArray(initialPipesData && (initialPipesData.defaultPipes || initialPipesData.pipes))
        ? (initialPipesData.defaultPipes || initialPipesData.pipes)
        : [];

    function clampNum(val, min, max, fallback) {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.max(min, Math.min(max, Math.round(n)));
    }

    function sanitizeDiameter(dn) {
        const n = Number(dn);
        if (ALLOWED_DIAMETERS.includes(n)) return n;
        // Snap to closest valid DN
        let best = 110;
        let bestDiff = Infinity;
        ALLOWED_DIAMETERS.forEach(d => {
            const diff = Math.abs(d - n);
            if (diff < bestDiff) {
                bestDiff = diff;
                best = d;
            }
        });
        return best;
    }

    function sanitizePoint3D(pt) {
        if (!Array.isArray(pt) || pt.length < 3) return null;
        const x = clampNum(pt[0], -5000, 26000, NaN);
        const y = clampNum(pt[1], -5000, 26000, NaN);
        const z = clampNum(pt[2], -3500, 7000, NaN);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
        return [x, y, z];
    }

    function sanitizeText(str, maxLen) {
        if (typeof str !== 'string') return '';
        return str.replace(/[\u0000-\u001f]/g, '').trim().slice(0, maxLen || 120);
    }

    function normalizeSegment(seg, idx) {
        if (!seg || typeof seg !== 'object') return null;
        const p1 = sanitizePoint3D(seg.p1);
        const p2 = sanitizePoint3D(seg.p2);
        if (!p1 || !p2) return null;
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
        if (len < 5) return null;

        const diameterMm = sanitizeDiameter(seg.diameterMm);
        const kind = ALLOWED_KINDS.includes(seg.kind) ? seg.kind : 'branch';
        const id = sanitizeText(seg.id, 48) || `SEG_${idx + 1}`;
        const label = sanitizeText(seg.label, 140);

        return { id, p1, p2, diameterMm, kind, label };
    }

    function normalizePipeItem(item) {
        if (!item || typeof item !== 'object') return null;
        const id = sanitizeText(item.id, 64);
        if (!id) return null;
        const rawSegs = Array.isArray(item.segments) ? item.segments : [];
        const segments = rawSegs.map((s, i) => normalizeSegment(s, i)).filter(Boolean);
        if (segments.length === 0) return null;

        const floor = ALLOWED_FLOORS.includes(item.floor) ? item.floor : 'first';
        return {
            id,
            name: sanitizeText(item.name, 120) || id,
            roomId: sanitizeText(item.roomId, 32) || '1.02',
            floor,
            material: 'pvc_u_kg_orange',
            colorHex: MATERIAL_SPEC.colorHex,
            segments
        };
    }

    if (!PersistenceService) {
        throw new Error('PipeStore requires PersistenceService (js/persistence.js) to be loaded first.');
    }

    PersistenceService.registerType(ENTITY_TYPE, {
        collectionKind: 'list',
        defaults: DEFAULT_PIPES,
        filePath: 'data/pipes.js',
        normalizeItem: normalizePipeItem,
        metadata: (initialPipesData && initialPipesData.metadata) || {
            isDefaultSeed: false,
            entityType: ENTITY_TYPE
        }
    });

    // =========================================================================
    // GEOMETRY HELPERS: POINT-IN-SLAB, LAYER CLEARANCE, 3D CYLINDERS & HUBS
    // =========================================================================
    function pointInPoly2D(x, y, poly) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            const xi = poly[i][0], yi = poly[i][1];
            const xj = poly[j][0], yj = poly[j][1];
            const intersect = ((yi > y) !== (yj > y)) &&
                (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function analyzeSegmentClearance(seg) {
        const dx = seg.p2[0] - seg.p1[0];
        const dy = seg.p2[1] - seg.p1[1];
        const dz = seg.p2[2] - seg.p1[2];
        const horizLenMm = Math.hypot(dx, dy);
        const totalLenMm = Math.hypot(dx, dy, dz);
        const radius = seg.diameterMm * 0.5;
        const zCenterMin = Math.min(seg.p1[2], seg.p2[2]);
        const zCenterMax = Math.max(seg.p1[2], seg.p2[2]);
        const zOuterMin = zCenterMin - radius;
        const zOuterMax = zCenterMax + radius;
        const isVertical = horizLenMm < 15 && Math.abs(dz) >= 15;
        const slopePct = horizLenMm >= 10
            ? Math.round((Math.abs(dz) / horizLenMm) * 1000) / 10
            : 0;

        // Check if segment passes through FLOOR_UPPER_CONCRETE (2,960..3,160 mm) inside FLOOR_UPPER footprint
        let penetratesUpperConcrete = false;
        let penetrationPt = null;
        if (zCenterMin < CONCRETE_Z_TOP && zCenterMax > CONCRETE_Z_BOT) {
            const zMidConcrete = 0.5 * (CONCRETE_Z_BOT + CONCRETE_Z_TOP);
            const t = Math.abs(dz) > 1
                ? Math.max(0, Math.min(1, (zMidConcrete - seg.p1[2]) / dz))
                : 0.5;
            const px = seg.p1[0] + t * dx;
            const py = seg.p1[1] + t * dy;
            if (pointInPoly2D(px, py, UPPER_SLAB_FOOTPRINT)) {
                // True vertical/steep pass-through crosses concrete slab thickness (or clips concrete)
                if (zCenterMin <= CONCRETE_Z_BOT + 5 && zCenterMax >= CONCRETE_Z_TOP - 5) {
                    penetratesUpperConcrete = true;
                    penetrationPt = [Math.round(px), Math.round(py), CONCRETE_Z_TOP];
                } else if (zOuterMin < CONCRETE_Z_TOP - 1 && zOuterMax > CONCRETE_Z_BOT + 1) {
                    penetratesUpperConcrete = true;
                    penetrationPt = [Math.round(px), Math.round(py), Math.round(Math.max(CONCRETE_Z_BOT, Math.min(CONCRETE_Z_TOP, seg.p1[2] + t * dz)))];
                }
            }
        }

        // Layer occupancy status for first-floor horizontal/sloped runs
        let layerStatus = 'ground_zone';
        let layerBadge = 'Ground / Sub-slab Zone';
        let layerSeverity = 'info'; // 'ok' | 'warn' | 'danger' | 'penetration' | 'info'

        if (penetratesUpperConcrete) {
            layerStatus = 'concrete_penetration';
            layerBadge = `Floor Penetration (through 20 cm Concrete +2.96..+3.16 m)`;
            layerSeverity = 'penetration';
        } else if (zOuterMin >= CONCRETE_Z_TOP - 1 && zOuterMax <= INSULATION_Z_TOP + 1) {
            layerStatus = 'inside_insulation';
            layerBadge = `Fits inside 8 cm Insulation (+3.16..+3.24 m)`;
            layerSeverity = 'ok';
        } else if (zOuterMin >= CONCRETE_Z_TOP - 1 && zOuterMax <= SCREED_Z_TOP + 1) {
            const screedCoverMm = Math.round(SCREED_Z_TOP - zOuterMax);
            layerStatus = 'inside_screed';
            layerBadge = `Enters 7 cm Screed (${screedCoverMm} mm cover left below flooring)`;
            layerSeverity = screedCoverMm < 20 ? 'warn' : 'ok';
        } else if (zOuterMin >= CONCRETE_Z_TOP - 1 && zOuterMax <= FLOORING_Z_TOP + 1) {
            layerStatus = 'breaches_flooring';
            layerBadge = `Enters 2 cm Flooring Layer (+3.31..+3.33 m)`;
            layerSeverity = 'danger';
        } else if (zOuterMin >= FLOORING_Z_TOP - 1) {
            layerStatus = 'above_first_floor';
            layerBadge = isVertical ? 'First Floor Vertical Riser / Wall Stub' : 'Wall-Chased / Above First Floor (+3.33 m)';
            layerSeverity = 'info';
        } else if (zCenterMin < CONCRETE_Z_BOT && zOuterMax <= CONCRETE_Z_BOT + 1 && zCenterMax >= 2780) {
            layerStatus = 'below_concrete_soffit';
            layerBadge = 'Below 20 cm Concrete Soffit (Ceiling Void +2.80..+2.96 m)';
            layerSeverity = 'ok';
        } else if (zCenterMax < 0) {
            layerStatus = 'sub_slab_or_basement';
            layerBadge = 'Sub-Slab / Basement (-1 Piwnica)';
            layerSeverity = 'info';
        }

        return {
            horizLenMm: Math.round(horizLenMm),
            totalLenMm: Math.round(totalLenMm),
            isVertical,
            slopePct,
            zOuterMin: Math.round(zOuterMin),
            zOuterMax: Math.round(zOuterMax),
            penetratesUpperConcrete,
            penetrationPt,
            layerStatus,
            layerBadge,
            layerSeverity
        };
    }

    function normalizeVec3(v) {
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
    }

    function cross3(a, b) {
        return [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0]
        ];
    }

    function buildBasis(axisUnit) {
        const ref = Math.abs(axisUnit[2]) < 0.92 ? [0, 0, 1] : [1, 0, 0];
        const u = normalizeVec3(cross3(ref, axisUnit));
        const v = normalizeVec3(cross3(axisUnit, u));
        return { u, v };
    }

    function buildCylinderPart(id, name, role, p1, p2, radiusMm, colorRgb, sides, includeCaps) {
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        const dz = p2[2] - p1[2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1 || radiusMm < 1) return null;

        const axis = [dx / len, dy / len, dz / len];
        const { u, v } = buildBasis(axis);
        const nSides = sides || 14;
        const ring1 = [];
        const ring2 = [];
        const radNormals = [];

        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let i = 0; i < nSides; i++) {
            const ang = (i / nSides) * Math.PI * 2;
            const ca = Math.cos(ang);
            const sa = Math.sin(ang);
            const nx = u[0] * ca + v[0] * sa;
            const ny = u[1] * ca + v[1] * sa;
            const nz = u[2] * ca + v[2] * sa;
            radNormals.push([nx, ny, nz]);

            const a = [
                Math.round((p1[0] + nx * radiusMm) * 10) / 10,
                Math.round((p1[1] + ny * radiusMm) * 10) / 10,
                Math.round((p1[2] + nz * radiusMm) * 10) / 10
            ];
            const b = [
                Math.round((p2[0] + nx * radiusMm) * 10) / 10,
                Math.round((p2[1] + ny * radiusMm) * 10) / 10,
                Math.round((p2[2] + nz * radiusMm) * 10) / 10
            ];
            ring1.push(a);
            ring2.push(b);

            [a, b].forEach(pt => {
                if (pt[0] < x0) x0 = pt[0];
                if (pt[0] > x1) x1 = pt[0];
                if (pt[1] < y0) y0 = pt[1];
                if (pt[1] > y1) y1 = pt[1];
                if (pt[2] < z0) z0 = pt[2];
                if (pt[2] > z1) z1 = pt[2];
            });
        }

        const faces3D = [];
        for (let i = 0; i < nSides; i++) {
            const next = (i + 1) % nSides;
            const midN = normalizeVec3([
                radNormals[i][0] + radNormals[next][0],
                radNormals[i][1] + radNormals[next][1],
                radNormals[i][2] + radNormals[next][2]
            ]);
            faces3D.push({
                normal: midN,
                vertexNormals3D: [radNormals[i], radNormals[next], radNormals[next], radNormals[i]],
                loop3D: [ring1[i], ring1[next], ring2[next], ring2[i]],
                noWireframe: true
            });
        }

        if (includeCaps) {
            const negAxis = [-axis[0], -axis[1], -axis[2]];
            faces3D.push({
                normal: negAxis,
                loop3D: ring1.slice().reverse(),
                noWireframe: true
            });
            faces3D.push({
                normal: axis,
                loop3D: ring2.slice(),
                noWireframe: true
            });
        }

        const wireframeLines3D = (role === 'pipe_floor_penetration')
            ? [ring1.concat([ring1[0]]), ring2.concat([ring2[0]])]
            : [];

        return {
            id,
            name,
            role,
            colorRgb,
            wireColorRgba: role === 'pipe_floor_penetration' ? [0.98, 0.44, 0.52, 0.95] : [0.76, 0.25, 0.05, 0.85],
            x0: Math.round(x0), x1: Math.round(x1),
            y0: Math.round(y0), y1: Math.round(y1),
            z0: Math.round(z0), z1: Math.round(z1),
            faces3D,
            wireframeLines3D
        };
    }

    function buildJointHubPart(id, name, role, center, radiusMm, colorRgb) {
        // Clean smooth faceted sphere (6 lat x 12 lon) for watertight PVC elbow/tee hubs
        const latSegs = 6;
        const lonSegs = 12;
        const faces3D = [];
        const rings = [];

        for (let lat = 0; lat <= latSegs; lat++) {
            const theta = (lat / latSegs) * Math.PI;
            const sinT = Math.sin(theta);
            const cosT = Math.cos(theta);
            const ring = [];
            for (let lon = 0; lon < lonSegs; lon++) {
                const phi = (lon / lonSegs) * Math.PI * 2;
                const nx = sinT * Math.cos(phi);
                const ny = sinT * Math.sin(phi);
                const nz = cosT;
                ring.push({
                    pt: [
                        Math.round((center[0] + nx * radiusMm) * 10) / 10,
                        Math.round((center[1] + ny * radiusMm) * 10) / 10,
                        Math.round((center[2] + nz * radiusMm) * 10) / 10
                    ],
                    n: [nx, ny, nz]
                });
            }
            rings.push(ring);
        }

        for (let lat = 0; lat < latSegs; lat++) {
            for (let lon = 0; lon < lonSegs; lon++) {
                const nextLon = (lon + 1) % lonSegs;
                const a = rings[lat][lon];
                const b = rings[lat][nextLon];
                const c = rings[lat + 1][nextLon];
                const d = rings[lat + 1][lon];
                if (lat === 0) {
                    const fn = normalizeVec3([a.n[0] + c.n[0] + d.n[0], a.n[1] + c.n[1] + d.n[1], a.n[2] + c.n[2] + d.n[2]]);
                    faces3D.push({ normal: fn, vertexNormals3D: [a.n, d.n, c.n], loop3D: [a.pt, d.pt, c.pt], noWireframe: true });
                } else if (lat === latSegs - 1) {
                    const fn = normalizeVec3([a.n[0] + b.n[0] + d.n[0], a.n[1] + b.n[1] + d.n[1], a.n[2] + b.n[2] + d.n[2]]);
                    faces3D.push({ normal: fn, vertexNormals3D: [a.n, d.n, b.n], loop3D: [a.pt, d.pt, b.pt], noWireframe: true });
                } else {
                    const fn = normalizeVec3([a.n[0] + b.n[0] + c.n[0] + d.n[0], a.n[1] + b.n[1] + c.n[1] + d.n[1], a.n[2] + b.n[2] + c.n[2] + d.n[2]]);
                    faces3D.push({ normal: fn, vertexNormals3D: [a.n, d.n, c.n, b.n], loop3D: [a.pt, d.pt, c.pt, b.pt], noWireframe: true });
                }
            }
        }

        return {
            id,
            name,
            role,
            colorRgb,
            x0: Math.round(center[0] - radiusMm), x1: Math.round(center[0] + radiusMm),
            y0: Math.round(center[1] - radiusMm), y1: Math.round(center[1] + radiusMm),
            z0: Math.round(center[2] - radiusMm), z1: Math.round(center[2] + radiusMm),
            faces3D
        };
    }

    function compilePipe3D(pipe) {
        if (!pipe || !Array.isArray(pipe.segments) || pipe.segments.length === 0) return null;

        const skeletonParts3D = [];
        const compiledSegments = [];
        const nodeMap = Object.create(null);
        const penetrations = [];
        const lengthByDn = Object.create(null);

        let xMin = Infinity, xMax = -Infinity;
        let yMin = Infinity, yMax = -Infinity;
        let zMin = Infinity, zMax = -Infinity;
        let totalLengthMm = 0;

        function registerNode(pt, dn) {
            const key = `${Math.round(pt[0])}_${Math.round(pt[1])}_${Math.round(pt[2])}`;
            if (!nodeMap[key]) {
                nodeMap[key] = { pt: pt.slice(), count: 0, maxDn: dn };
            }
            nodeMap[key].count += 1;
            if (dn > nodeMap[key].maxDn) nodeMap[key].maxDn = dn;
        }

        pipe.segments.forEach((seg, idx) => {
            const analysis = analyzeSegmentClearance(seg);
            const dnSpec = DIAMETER_CATALOG[seg.diameterMm] || DIAMETER_CATALOG[110];
            const outerR = (dnSpec.outerMm || seg.diameterMm) * 0.5;
            const socketR = (dnSpec.socketOuterMm || (seg.diameterMm + 10)) * 0.5;
            const socketLen = Math.min(dnSpec.socketLengthMm || 54, analysis.totalLenMm * 0.35);

            totalLengthMm += analysis.totalLenMm;
            lengthByDn[seg.diameterMm] = (lengthByDn[seg.diameterMm] || 0) + analysis.totalLenMm;

            registerNode(seg.p1, seg.diameterMm);
            registerNode(seg.p2, seg.diameterMm);

            // 1. Main Orange PVC-U Pipe Barrel Cylinder
            const barrelPart = buildCylinderPart(
                `${pipe.id}_${seg.id}_BARREL`,
                `PVC-U Ø${seg.diameterMm} (${analysis.totalLenMm} mm)`,
                'pipe_pvc_barrel',
                seg.p1,
                seg.p2,
                outerR,
                MATERIAL_SPEC.colorRgb,
                14,
                true
            );
            if (barrelPart) {
                barrelPart.segmentId = seg.id;
                barrelPart.diameterMm = seg.diameterMm;
                skeletonParts3D.push(barrelPart);
                if (barrelPart.x0 < xMin) xMin = barrelPart.x0;
                if (barrelPart.x1 > xMax) xMax = barrelPart.x1;
                if (barrelPart.y0 < yMin) yMin = barrelPart.y0;
                if (barrelPart.y1 > yMax) yMax = barrelPart.y1;
                if (barrelPart.z0 < zMin) zMin = barrelPart.z0;
                if (barrelPart.z1 > zMax) zMax = barrelPart.z1;
            }

            // 2. Socket Bell Hub (Kielich) + EPDM Gasket Ring near p2
            if (analysis.totalLenMm >= 90) {
                const axis = normalizeVec3([
                    seg.p2[0] - seg.p1[0],
                    seg.p2[1] - seg.p1[1],
                    seg.p2[2] - seg.p1[2]
                ]);
                const bellStart = [
                    seg.p2[0] - axis[0] * socketLen,
                    seg.p2[1] - axis[1] * socketLen,
                    seg.p2[2] - axis[2] * socketLen
                ];
                const bellPart = buildCylinderPart(
                    `${pipe.id}_${seg.id}_SOCKET`,
                    `PVC-U Ø${seg.diameterMm} Socket Bell`,
                    'pipe_pvc_socket',
                    bellStart,
                    seg.p2,
                    socketR,
                    MATERIAL_SPEC.socketColorRgb,
                    14,
                    true
                );
                if (bellPart) {
                    bellPart.segmentId = seg.id;
                    skeletonParts3D.push(bellPart);
                }

                // Thin dark EPDM gasket lip at socket mouth
                const gasketEnd = [
                    bellStart[0] + axis[0] * 8,
                    bellStart[1] + axis[1] * 8,
                    bellStart[2] + axis[2] * 8
                ];
                const gasketPart = buildCylinderPart(
                    `${pipe.id}_${seg.id}_GASKET`,
                    `EPDM Seal Ø${seg.diameterMm}`,
                    'pipe_pvc_gasket',
                    bellStart,
                    gasketEnd,
                    socketR + 1.5,
                    MATERIAL_SPEC.gasketColorRgb,
                    14,
                    false
                );
                if (gasketPart) {
                    gasketPart.segmentId = seg.id;
                    skeletonParts3D.push(gasketPart);
                }
            }

            // 3. Automatic Concrete Slab Penetration Sleeve (Przebicie przez strop Z=2,960..3,160 mm)
            if (analysis.penetratesUpperConcrete && analysis.penetrationPt) {
                const px = analysis.penetrationPt[0];
                const py = analysis.penetrationPt[1];
                const sleevePart = buildCylinderPart(
                    `${pipe.id}_${seg.id}_PENETRATION_SLEEVE`,
                    `Concrete Floor Penetration Collar Ø${seg.diameterMm + 24}`,
                    'pipe_floor_penetration',
                    [px, py, CONCRETE_Z_BOT - 8],
                    [px, py, CONCRETE_Z_TOP + 8],
                    outerR + 12,
                    MATERIAL_SPEC.sleeveColorRgb,
                    16,
                    true
                );
                if (sleevePart) {
                    sleevePart.segmentId = seg.id;
                    skeletonParts3D.push(sleevePart);
                }
                penetrations.push({
                    segmentId: seg.id,
                    x: px,
                    y: py,
                    zBottom: CONCRETE_Z_BOT,
                    zTop: CONCRETE_Z_TOP,
                    diameterMm: seg.diameterMm,
                    coreDrillMm: seg.diameterMm + 24
                });
            }

            compiledSegments.push({
                ...seg,
                index: idx,
                ...analysis
            });
        });

        // 4. Spherical Elbow / Tee Joint Hubs at all shared endpoints (count >= 2) AND mid-segment T-junctions
        let jointCount = 0;
        const hubKeys = Object.create(null);

        function pointToSegDist3D(pt, a, b) {
            const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
            const len2 = abx * abx + aby * aby + abz * abz;
            if (len2 < 1) return { dist: Infinity, t: 0 };
            const t = ((pt[0] - a[0]) * abx + (pt[1] - a[1]) * aby + (pt[2] - a[2]) * abz) / len2;
            if (t <= 0.02 || t >= 0.98) return { dist: Infinity, t };
            const px = a[0] + t * abx, py = a[1] + t * aby, pz = a[2] + t * abz;
            return { dist: Math.hypot(pt[0] - px, pt[1] - py, pt[2] - pz), t };
        }

        // Detect mid-segment T-junctions (where one segment's endpoint meets another segment's barrel)
        pipe.segments.forEach((segA, idxA) => {
            [segA.p1, segA.p2].forEach(endPt => {
                pipe.segments.forEach((segB, idxB) => {
                    if (idxA === idxB) return;
                    const res = pointToSegDist3D(endPt, segB.p1, segB.p2);
                    if (res.dist <= (segB.diameterMm * 0.5 + 8)) {
                        const k = `${Math.round(endPt[0])}_${Math.round(endPt[1])}_${Math.round(endPt[2])}`;
                        if (!nodeMap[k]) {
                            nodeMap[k] = { pt: endPt.slice(), count: 3, maxDn: Math.max(segA.diameterMm, segB.diameterMm) };
                        } else {
                            nodeMap[k].count = Math.max(nodeMap[k].count + 2, 3);
                            nodeMap[k].maxDn = Math.max(nodeMap[k].maxDn, segA.diameterMm, segB.diameterMm);
                        }
                    }
                });
            });
        });

        Object.keys(nodeMap).forEach((key, idx) => {
            const node = nodeMap[key];
            if (node.count >= 2 && !hubKeys[key]) {
                hubKeys[key] = true;
                jointCount += 1;
                const dnSpec = DIAMETER_CATALOG[node.maxDn] || DIAMETER_CATALOG[110];
                const hubR = ((dnSpec.socketOuterMm || (node.maxDn + 12)) * 0.5) + 1;
                const hubPart = buildJointHubPart(
                    `${pipe.id}_JOINT_${idx + 1}`,
                    `PVC-U ${node.count === 2 ? 'Elbow' : 'Tee'} Ø${node.maxDn}`,
                    'pipe_pvc_fitting',
                    node.pt,
                    hubR,
                    MATERIAL_SPEC.socketColorRgb
                );
                if (hubPart) {
                    skeletonParts3D.push(hubPart);
                }
            }
        });

        const footprint2D = [
            [xMin, yMin],
            [xMax, yMin],
            [xMax, yMax],
            [xMin, yMax]
        ];

        return {
            id: pipe.id,
            name: pipe.name,
            shortName: pipe.name,
            category: 'sewage_pipe',
            isPipe: true,
            isRoomFurniture: true, // Enables seamless 3D rendering in objects_3d.html & walkthrough_3d.html
            room: pipe.roomId,
            roomId: pipe.roomId,
            floor: pipe.floor,
            hostWallId: 'FLOOR_UPPER_CONCRETE',
            normal: [0, 0, 1],
            material: MATERIAL_SPEC.id,
            materialLabel: MATERIAL_SPEC.name,
            colorHex: MATERIAL_SPEC.colorHex,
            xMin, xMax, yMin, yMax,
            zBottom: zMin,
            zTop: zMax,
            widthMm: Math.round(xMax - xMin),
            depthMm: Math.round(yMax - yMin),
            heightMm: Math.round(zMax - zMin),
            carcassDepthMm: 0,
            frontThicknessMm: 0,
            plinthHeightMm: 0,
            bodyHeightMm: Math.round(zMax - zMin),
            totalLengthMm: Math.round(totalLengthMm),
            lengthByDn,
            jointCount,
            penetrations,
            segments: compiledSegments,
            footprint2D,
            skeletonParts3D,
            frontParts3D: []
        };
    }

    // =========================================================================
    // PUBLIC STORE API
    // =========================================================================
    const PipeStore = {
        ENTITY_TYPE,
        ALLOWED_DIAMETERS,
        UPPER_SLAB_FOOTPRINT,
        CONCRETE_Z_BOT,
        CONCRETE_Z_TOP,
        INSULATION_Z_TOP,
        SCREED_Z_TOP,
        FLOORING_Z_TOP,

        getCatalog: function () {
            return {
                material: MATERIAL_SPEC,
                diameters: DIAMETER_CATALOG,
                upperFloorLayers: UPPER_FLOOR_LAYERS,
                roomScopes: ROOM_SCOPES
            };
        },

        getAll: function () {
            const list = PersistenceService.getAll(ENTITY_TYPE);
            return Array.isArray(list) ? list : [];
        },

        getById: function (id) {
            return this.getAll().find(p => p.id === id) || null;
        },

        saveAll: function (pipesList) {
            const normalized = (Array.isArray(pipesList) ? pipesList : [])
                .map(normalizePipeItem)
                .filter(Boolean);
            return PersistenceService.saveAll(ENTITY_TYPE, normalized);
        },

        addPipe: function (pipeObj) {
            const norm = normalizePipeItem(pipeObj);
            if (!norm) return null;
            const list = this.getAll();
            list.push(norm);
            this.saveAll(list);
            return norm;
        },

        updatePipe: function (pipeId, patch) {
            const list = this.getAll();
            const idx = list.findIndex(p => p.id === pipeId);
            if (idx === -1) return null;
            const updated = normalizePipeItem(Object.assign({}, list[idx], patch, { id: pipeId }));
            if (!updated) return null;
            list[idx] = updated;
            this.saveAll(list);
            return updated;
        },

        deletePipe: function (pipeId) {
            const list = this.getAll().filter(p => p.id !== pipeId);
            this.saveAll(list);
            return true;
        },

        addSegment: function (pipeId, segmentObj) {
            const list = this.getAll();
            const idx = list.findIndex(p => p.id === pipeId);
            if (idx === -1) return null;
            const seg = normalizeSegment(segmentObj, list[idx].segments.length);
            if (!seg) return null;
            list[idx].segments.push(seg);
            this.saveAll(list);
            return seg;
        },

        updateSegment: function (pipeId, segId, patch) {
            const list = this.getAll();
            const pIdx = list.findIndex(p => p.id === pipeId);
            if (pIdx === -1) return null;
            const sIdx = list[pIdx].segments.findIndex(s => s.id === segId);
            if (sIdx === -1) return null;
            const updatedSeg = normalizeSegment(Object.assign({}, list[pIdx].segments[sIdx], patch, { id: segId }), sIdx);
            if (!updatedSeg) return null;
            list[pIdx].segments[sIdx] = updatedSeg;
            this.saveAll(list);
            return updatedSeg;
        },

        deleteSegment: function (pipeId, segId) {
            const list = this.getAll();
            const pIdx = list.findIndex(p => p.id === pipeId);
            if (pIdx === -1) return false;
            const nextSegs = list[pIdx].segments.filter(s => s.id !== segId);
            if (nextSegs.length === 0) {
                list.splice(pIdx, 1);
            } else {
                list[pIdx].segments = nextSegs;
            }
            this.saveAll(list);
            return true;
        },

        clearAll: function () {
            return PersistenceService.saveAll(ENTITY_TYPE, []);
        },

        resetDefaults: function () {
            return PersistenceService.resetToDefaults(ENTITY_TYPE);
        },

        analyzeSegmentClearance: analyzeSegmentClearance,
        compilePipe3D: compilePipe3D,

        getAllCompiled3D: function () {
            return this.getAll().map(compilePipe3D).filter(Boolean);
        },

        subscribe: function (listener) {
            return PersistenceService.subscribe(ENTITY_TYPE, listener);
        }
    };

    return PipeStore;
}));
