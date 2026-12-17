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
    const ALLOWED_SEWAGE_DIAMETERS = [50, 75, 110, 160];
    const ALLOWED_WATER_DIAMETERS = [16, 20, 25, 32];
    const ALLOWED_DIAMETERS = [16, 20, 25, 32, 50, 75, 110, 160];
    const ALLOWED_SEGMENT_SYSTEMS = ['sewage', 'cold_water', 'hot_water', 'recirculation'];
    const ALLOWED_PIPE_SYSTEMS = ['sewage', 'cold_water', 'hot_water', 'recirculation', 'water_bundle'];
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

    const FALLBACK_SYSTEMS = {
        sewage: {
            id: 'sewage', name: 'Sewage (PVC-U / KG Orange)', shortName: 'Sewage (PVC-U)', code: 'KAN', icon: '🟠', isWater: false,
            materialId: 'pvc_u_kg_orange', colorHex: '#ea580c', colorRgb: [0.92, 0.35, 0.05], highlightHex: '#fed7aa', borderHex: '#7c2d12',
            socketColorHex: '#c2410c', socketColorRgb: [0.78, 0.27, 0.04], gasketColorHex: '#1e293b', gasketColorRgb: [0.12, 0.16, 0.22],
            sleeveColorHex: '#e11d48', sleeveColorRgb: [0.88, 0.15, 0.28], diameters: ALLOWED_SEWAGE_DIAMETERS, defaultDiameterMm: 110, defaultSlopePct: 2
        },
        cold_water: {
            id: 'cold_water', name: 'Cold Water (ZW — PEX/PP-R Blue)', shortName: 'Cold Water', code: 'ZW', icon: '🔵', isWater: true,
            materialId: 'pex_ppr_cold_blue', colorHex: '#2563eb', colorRgb: [0.15, 0.44, 0.95], highlightHex: '#bfdbfe', borderHex: '#1e3a8a',
            socketColorHex: '#1d4ed8', socketColorRgb: [0.11, 0.32, 0.84], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#0284c7', sleeveColorRgb: [0.06, 0.56, 0.86], diameters: ALLOWED_WATER_DIAMETERS, defaultDiameterMm: 20, defaultSlopePct: 0
        },
        hot_water: {
            id: 'hot_water', name: 'Hot Water (CWU — PEX/PP-R Red)', shortName: 'Hot Water', code: 'CWU', icon: '🔴', isWater: true,
            materialId: 'pex_ppr_hot_red', colorHex: '#dc2626', colorRgb: [0.89, 0.17, 0.19], highlightHex: '#fecaca', borderHex: '#7f1d1d',
            socketColorHex: '#b91c1c', socketColorRgb: [0.73, 0.11, 0.13], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#e11d48', sleeveColorRgb: [0.88, 0.15, 0.28], diameters: ALLOWED_WATER_DIAMETERS, defaultDiameterMm: 20, defaultSlopePct: 0
        },
        recirculation: {
            id: 'recirculation', name: 'Recirculation / Warm Return (CWU-C Violet)', shortName: 'Recirculation', code: 'CYRK', icon: '🟣', isWater: true,
            materialId: 'pex_ppr_recirc_violet', colorHex: '#9333ea', colorRgb: [0.60, 0.23, 0.94], highlightHex: '#e9d5ff', borderHex: '#4c1d95',
            socketColorHex: '#7e22ce', socketColorRgb: [0.49, 0.14, 0.82], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#a855f7', sleeveColorRgb: [0.66, 0.33, 0.96], diameters: ALLOWED_WATER_DIAMETERS, defaultDiameterMm: 16, defaultSlopePct: 0
        }
    };

    const SYSTEM_CATALOG = (initialPipesData && initialPipesData.systems) ? initialPipesData.systems : FALLBACK_SYSTEMS;
    const TRIPLE_SLOT_SPEC = (initialPipesData && initialPipesData.tripleSlotSpec) ? initialPipesData.tripleSlotSpec : {
        pitchMm: 60, marginMm: 26, frameThicknessMm: 8, sleeveColorHex: '#db2777', sleeveColorRgb: [0.86, 0.20, 0.49],
        defaultColdDn: 20, defaultHotDn: 20, defaultRecircDn: 16
    };

    function getSystemSpec(sysId) {
        return SYSTEM_CATALOG[sysId] || FALLBACK_SYSTEMS[sysId] || SYSTEM_CATALOG.sewage || FALLBACK_SYSTEMS.sewage;
    }

    const MATERIAL_SPEC = (initialPipesData && initialPipesData.material) ? initialPipesData.material : FALLBACK_SYSTEMS.sewage;

    const DIAMETER_CATALOG = (initialPipesData && initialPipesData.diameters) ? initialPipesData.diameters : {
        16: { dn: 16, outerMm: 16, socketOuterMm: 22, socketLengthMm: 26, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 16 mm (PEX/PP-R)' },
        20: { dn: 20, outerMm: 20, socketOuterMm: 27, socketLengthMm: 30, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 20 mm (PEX/PP-R)' },
        25: { dn: 25, outerMm: 25, socketOuterMm: 33, socketLengthMm: 34, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 25 mm (PEX/PP-R)' },
        32: { dn: 32, outerMm: 32, socketOuterMm: 42, socketLengthMm: 40, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 32 mm (PEX/PP-R)' },
        50: { dn: 50, outerMm: 50, socketOuterMm: 58, socketLengthMm: 48, recommendedSlopePct: 2.0, systemGroup: 'sewage', label: 'Ø 50 mm (DN 50)' },
        75: { dn: 75, outerMm: 75, socketOuterMm: 86, socketLengthMm: 54, recommendedSlopePct: 2.0, systemGroup: 'sewage', label: 'Ø 75 mm (DN 75)' },
        110: { dn: 110, outerMm: 110, socketOuterMm: 124, socketLengthMm: 64, recommendedSlopePct: 2.0, systemGroup: 'sewage', label: 'Ø 110 mm (DN 110)' },
        160: { dn: 160, outerMm: 160, socketOuterMm: 178, socketLengthMm: 78, recommendedSlopePct: 1.5, systemGroup: 'sewage', label: 'Ø 160 mm (DN 160)' }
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

    function sanitizeSegmentSystem(sysId, fallbackSys) {
        if (ALLOWED_SEGMENT_SYSTEMS.includes(sysId)) return sysId;
        if (ALLOWED_SEGMENT_SYSTEMS.includes(fallbackSys)) return fallbackSys;
        return 'sewage';
    }

    function sanitizeDiameter(dn, sysId) {
        const spec = getSystemSpec(sysId);
        const allowed = Array.isArray(spec.diameters) && spec.diameters.length > 0 ? spec.diameters : ALLOWED_DIAMETERS;
        const n = Number(dn);
        if (allowed.includes(n)) return n;
        let best = spec.defaultDiameterMm || allowed[0];
        let bestDiff = Infinity;
        allowed.forEach(d => {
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

    function normalizeSegment(seg, idx, parentSystem) {
        if (!seg || typeof seg !== 'object') return null;
        const p1 = sanitizePoint3D(seg.p1);
        const p2 = sanitizePoint3D(seg.p2);
        if (!p1 || !p2) return null;
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
        if (len < 5) return null;

        const system = sanitizeSegmentSystem(seg.system, parentSystem);
        const diameterMm = sanitizeDiameter(seg.diameterMm, system);
        const kind = ALLOWED_KINDS.includes(seg.kind) ? seg.kind : 'branch';
        const id = sanitizeText(seg.id, 48) || `SEG_${idx + 1}`;
        const label = sanitizeText(seg.label, 140);
        const out = { id, system, p1, p2, diameterMm, kind, label };

        if (seg.slotGroupId) {
            out.slotGroupId = sanitizeText(String(seg.slotGroupId), 48);
            out.slotAxis = (seg.slotAxis === 'x' || seg.slotAxis === 'y') ? seg.slotAxis : 'y';
            out.slotPitchMm = clampNum(seg.slotPitchMm, 35, 120, TRIPLE_SLOT_SPEC.pitchMm);
        }
        return out;
    }

    function normalizePipeItem(item) {
        if (!item || typeof item !== 'object') return null;
        const id = sanitizeText(item.id, 64);
        if (!id) return null;
        const pipeSystem = ALLOWED_PIPE_SYSTEMS.includes(item.system) ? item.system : 'sewage';
        const fallbackSegSys = pipeSystem === 'water_bundle' ? 'cold_water' : pipeSystem;
        const rawSegs = Array.isArray(item.segments) ? item.segments : [];
        const segments = rawSegs.map((s, i) => normalizeSegment(s, i, fallbackSegSys)).filter(Boolean);
        if (segments.length === 0) return null;

        const floor = ALLOWED_FLOORS.includes(item.floor) ? item.floor : 'first';
        const primarySpec = getSystemSpec(segments[0].system);
        return {
            id,
            name: sanitizeText(item.name, 120) || id,
            system: pipeSystem,
            roomId: sanitizeText(item.roomId, 32) || '1.02',
            floor,
            material: pipeSystem === 'water_bundle' ? 'pex_ppr_water' : primarySpec.materialId,
            colorHex: primarySpec.colorHex,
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

    function buildBoxPart(id, name, role, x0, x1, y0, y1, z0, z1, colorRgb, wireColorRgba) {
        const faces3D = [
            { normal: [0, 0, 1], loop3D: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], noWireframe: true },
            { normal: [0, 0, -1], loop3D: [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]], noWireframe: true },
            { normal: [0, -1, 0], loop3D: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], noWireframe: true },
            { normal: [0, 1, 0], loop3D: [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], noWireframe: true },
            { normal: [-1, 0, 0], loop3D: [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]], noWireframe: true },
            { normal: [1, 0, 0], loop3D: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], noWireframe: true }
        ];
        return {
            id, name, role, colorRgb,
            wireColorRgba: wireColorRgba || [0.98, 0.44, 0.68, 0.95],
            x0: Math.round(x0), x1: Math.round(x1),
            y0: Math.round(y0), y1: Math.round(y1),
            z0: Math.round(z0), z1: Math.round(z1),
            faces3D,
            wireframeLines3D: [
                [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]],
                [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]]
            ]
        };
    }

    /**
     * Build a 4-walled hollow rectangular sleeve framing a 3-pipe concrete slab slot opening.
     * Leaves the interior clear so Cold (Blue), Hot (Red), and Recirculation (Violet) pipes
     * visibly pass side-by-side through the single 3-pipe floor opening.
     */
    function buildRectangularSlotSleeveParts(idPrefix, label, cx, cy, xSpan, ySpan, z0, z1) {
        const hx = xSpan * 0.5;
        const hy = ySpan * 0.5;
        const wallT = TRIPLE_SLOT_SPEC.frameThicknessMm || 8;
        const col = TRIPLE_SLOT_SPEC.sleeveColorRgb || [0.86, 0.20, 0.49];
        const wire = [0.98, 0.52, 0.74, 0.96];
        const ix0 = Math.round(cx - hx), ix1 = Math.round(cx + hx);
        const iy0 = Math.round(cy - hy), iy1 = Math.round(cy + hy);
        const ox0 = ix0 - wallT, ox1 = ix1 + wallT;
        const oy0 = iy0 - wallT, oy1 = iy1 + wallT;

        const recessPart = {
            id: `${idPrefix}_VOID`,
            name: `${label} (Slab Cutout Recess)`,
            role: 'pipe_floor_penetration',
            colorRgb: [0.06, 0.08, 0.12],
            wireColorRgba: wire,
            x0: ix0, x1: ix1, y0: iy0, y1: iy1, z0: CONCRETE_Z_BOT - 2, z1: CONCRETE_Z_TOP + 2,
            faces3D: [
                { normal: [0, 0, 1], loop3D: [[ix0, iy0, CONCRETE_Z_TOP + 2], [ix1, iy0, CONCRETE_Z_TOP + 2], [ix1, iy1, CONCRETE_Z_TOP + 2], [ix0, iy1, CONCRETE_Z_TOP + 2]], noWireframe: true },
                { normal: [0, 0, -1], loop3D: [[ix0, iy1, CONCRETE_Z_BOT - 2], [ix1, iy1, CONCRETE_Z_BOT - 2], [ix1, iy0, CONCRETE_Z_BOT - 2], [ix0, iy0, CONCRETE_Z_BOT - 2]], noWireframe: true }
            ],
            wireframeLines3D: [
                [[ix0, iy0, z1], [ix1, iy0, z1], [ix1, iy1, z1], [ix0, iy1, z1], [ix0, iy0, z1]],
                [[ix0, iy0, z0], [ix1, iy0, z0], [ix1, iy1, z0], [ix0, iy1, z0], [ix0, iy0, z0]]
            ]
        };

        return [
            recessPart,
            buildBoxPart(`${idPrefix}_N`, `${label} (North Rim)`, 'pipe_floor_penetration', ox0, ox1, oy0, iy0, z0, z1, col, wire),
            buildBoxPart(`${idPrefix}_S`, `${label} (South Rim)`, 'pipe_floor_penetration', ox0, ox1, iy1, oy1, z0, z1, col, wire),
            buildBoxPart(`${idPrefix}_E`, `${label} (East Rim)`, 'pipe_floor_penetration', ox0, ix0, iy0, iy1, z0, z1, col, wire),
            buildBoxPart(`${idPrefix}_W`, `${label} (West Rim)`, 'pipe_floor_penetration', ix1, ox1, iy0, iy1, z0, z1, col, wire)
        ];
    }

    /**
     * Sweep a continuous smooth cylindrical tube along an ordered 3D polyline.
     * Used when a Hot Water (or Recirculation) pipe arches over an intersecting Cold Water pipe.
     */
    function buildCurvedTubePart(id, name, role, points3D, radiusMm, colorRgb, sides) {
        if (!Array.isArray(points3D) || points3D.length < 2 || radiusMm < 1) return null;
        const nSides = sides || 14;
        const nPts = points3D.length;

        // Horizontal run direction in XY (constant sideways binormal eliminates twist along the vertical arch)
        const first = points3D[0];
        const last = points3D[nPts - 1];
        const hdx = last[0] - first[0];
        const hdy = last[1] - first[1];
        const hLen = Math.hypot(hdx, hdy);
        const sideVec = hLen > 1e-3 ? [-hdy / hLen, hdx / hLen, 0] : [1, 0, 0];

        const rings = [];
        const ringNormals = [];
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;

        for (let k = 0; k < nPts; k++) {
            const pPrev = points3D[Math.max(0, k - 1)];
            const pNext = points3D[Math.min(nPts - 1, k + 1)];
            const tang = normalizeVec3([pNext[0] - pPrev[0], pNext[1] - pPrev[1], pNext[2] - pPrev[2]]);
            const upVec = normalizeVec3(cross3(tang, sideVec));
            const center = points3D[k];
            const ring = [];
            const rNorms = [];

            for (let i = 0; i < nSides; i++) {
                const ang = (i / nSides) * Math.PI * 2;
                const ca = Math.cos(ang);
                const sa = Math.sin(ang);
                const nx = sideVec[0] * ca + upVec[0] * sa;
                const ny = sideVec[1] * ca + upVec[1] * sa;
                const nz = sideVec[2] * ca + upVec[2] * sa;
                const pt = [
                    Math.round((center[0] + nx * radiusMm) * 10) / 10,
                    Math.round((center[1] + ny * radiusMm) * 10) / 10,
                    Math.round((center[2] + nz * radiusMm) * 10) / 10
                ];
                ring.push(pt);
                rNorms.push([nx, ny, nz]);
                if (pt[0] < x0) x0 = pt[0];
                if (pt[0] > x1) x1 = pt[0];
                if (pt[1] < y0) y0 = pt[1];
                if (pt[1] > y1) y1 = pt[1];
                if (pt[2] < z0) z0 = pt[2];
                if (pt[2] > z1) z1 = pt[2];
            }
            rings.push(ring);
            ringNormals.push(rNorms);
        }

        const faces3D = [];
        for (let k = 0; k < nPts - 1; k++) {
            const rA = rings[k], rB = rings[k + 1];
            const nA = ringNormals[k], nB = ringNormals[k + 1];
            for (let i = 0; i < nSides; i++) {
                const next = (i + 1) % nSides;
                const fn = normalizeVec3([
                    nA[i][0] + nA[next][0] + nB[next][0] + nB[i][0],
                    nA[i][1] + nA[next][1] + nB[next][1] + nB[i][1],
                    nA[i][2] + nA[next][2] + nB[next][2] + nB[i][2]
                ]);
                faces3D.push({
                    normal: fn,
                    vertexNormals3D: [nA[i], nA[next], nB[next], nB[i]],
                    loop3D: [rA[i], rA[next], rB[next], rB[i]],
                    noWireframe: true
                });
            }
        }

        // Start & end caps
        const startAxis = normalizeVec3([points3D[1][0] - points3D[0][0], points3D[1][1] - points3D[0][1], points3D[1][2] - points3D[0][2]]);
        const endAxis = normalizeVec3([points3D[nPts - 1][0] - points3D[nPts - 2][0], points3D[nPts - 1][1] - points3D[nPts - 2][1], points3D[nPts - 1][2] - points3D[nPts - 2][2]]);
        faces3D.push({ normal: [-startAxis[0], -startAxis[1], -startAxis[2]], loop3D: rings[0].slice().reverse(), noWireframe: true });
        faces3D.push({ normal: endAxis, loop3D: rings[nPts - 1].slice(), noWireframe: true });

        return {
            id, name, role, colorRgb,
            wireColorRgba: [0.85, 0.2, 0.2, 0.85],
            x0: Math.round(x0), x1: Math.round(x1),
            y0: Math.round(y0), y1: Math.round(y1),
            z0: Math.round(z0), z1: Math.round(z1),
            faces3D,
            wireframeLines3D: []
        };
    }

    /**
     * Detect XY crossings where an upper water pipe (Hot Water or Recirculation) intersects
     * a Cold Water pipe at a colliding elevation. Cold Water stays on the bottom; Hot/Recirc
     * arches smoothly OVER Cold Water.
     */
    function findHotOverColdCrossovers(hotSeg, hotSys, allColdSegs) {
        if (hotSys !== 'hot_water' && hotSys !== 'recirculation') return [];
        const h1 = hotSeg.p1, h2 = hotSeg.p2;
        const hdx = h2[0] - h1[0], hdy = h2[1] - h1[1], hdz = h2[2] - h1[2];
        const hLen = Math.hypot(hdx, hdy);
        if (hLen < 45) return [];

        const rHot = hotSeg.diameterMm * 0.5;
        const rawCrossings = [];

        allColdSegs.forEach(entry => {
            const cSeg = entry.seg;
            const c1 = cSeg.p1, c2 = cSeg.p2;
            const cdx = c2[0] - c1[0], cdy = c2[1] - c1[1], cdz = c2[2] - c1[2];
            const cLen = Math.hypot(cdx, cdy);
            if (cLen < 30) return;

            const denom = hdx * cdy - hdy * cdx;
            if (Math.abs(denom) < 1e-4) return; // Parallel

            const tHot = ((c1[0] - h1[0]) * cdy - (c1[1] - h1[1]) * cdx) / denom;
            const tCold = ((c1[0] - h1[0]) * hdy - (c1[1] - h1[1]) * hdx) / denom;
            if (tHot <= 0.015 || tHot >= 0.985 || tCold < -0.02 || tCold > 1.02) return;

            const tColdClamped = Math.max(0, Math.min(1, tCold));
            const ix = h1[0] + tHot * hdx;
            const iy = h1[1] + tHot * hdy;
            const zHot = h1[2] + tHot * hdz;
            const zCold = c1[2] + tColdClamped * cdz;
            const rCold = cSeg.diameterMm * 0.5;

            // Require clear gap of 10 mm between outer pipe walls so Hot passes cleanly over Cold
            const zRequired = zCold + rCold + rHot + 10;
            // Skip if already well above Cold, or on a completely different floor well below Cold
            if (zHot >= zRequired - 0.5) return;
            if (zHot + rHot + 4 <= zCold - rCold) return;

            const liftMm = Math.round(zRequired - zHot);
            const sinTheta = Math.max(0.35, Math.abs(denom) / (hLen * cLen));
            const coldProjHalf = (rCold + 10) / sinTheta;
            const halfSpanMm = Math.round(Math.min(Math.max(coldProjHalf + liftMm * 1.4, 72), 150));
            const sCross = tHot * hLen;

            rawCrossings.push({
                sCross,
                sStart: Math.max(4, sCross - halfSpanMm),
                sEnd: Math.min(hLen - 4, sCross + halfSpanMm),
                flatHalf: Math.min(rCold * 0.75, Math.max(4, Math.min(sCross - 4, hLen - 4 - sCross) * 0.3)),
                x: Math.round(ix),
                y: Math.round(iy),
                zBase: Math.round(zHot),
                zCold: Math.round(zCold),
                zApex: Math.round(zRequired),
                liftMm,
                halfSpanMm,
                coldPipeId: entry.pipeId,
                coldSegId: cSeg.id,
                coldDiameterMm: cSeg.diameterMm
            });
        });

        rawCrossings.sort((a, b) => a.sCross - b.sCross);
        // Keep bridges non-overlapping if two Cold pipes cross close together
        for (let i = 0; i + 1 < rawCrossings.length; i++) {
            const cur = rawCrossings[i];
            const nxt = rawCrossings[i + 1];
            if (cur.sEnd > nxt.sStart - 4) {
                const mid = 0.5 * (cur.sCross + nxt.sCross);
                cur.sEnd = Math.max(cur.sCross + cur.flatHalf + 4, mid);
                nxt.sStart = Math.min(nxt.sCross - nxt.flatHalf - 4, mid);
            }
        }
        return rawCrossings;
    }

    /**
     * Build a smooth C1-tangent 3D centerline polyline with raised-cosine overpass arcs
     * peaking directly over every intersecting Cold Water pipe.
     */
    function buildCenterlineWithCrossovers(seg, crossovers) {
        const p1 = seg.p1, p2 = seg.p2;
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = p2[2] - p1[2];
        const hLen = Math.hypot(dx, dy);
        if (hLen < 1 || !crossovers || crossovers.length === 0) return [p1.slice(), p2.slice()];

        const pts = [];
        function pushAt(s, extraZ) {
            const t = Math.max(0, Math.min(1, s / hLen));
            const pt = [
                Math.round((p1[0] + t * dx) * 10) / 10,
                Math.round((p1[1] + t * dy) * 10) / 10,
                Math.round((p1[2] + t * dz + extraZ) * 10) / 10
            ];
            if (pts.length > 0) {
                const prev = pts[pts.length - 1];
                if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) < 1.5) return;
            }
            pts.push(pt);
        }

        pushAt(0, 0);
        const rampSteps = 6;
        crossovers.forEach(cr => {
            const sUpEnd = Math.max(cr.sStart + 2, cr.sCross - cr.flatHalf);
            const sDnStart = Math.min(cr.sEnd - 2, cr.sCross + cr.flatHalf);

            // Smooth cosine ramp-up to crest
            pushAt(cr.sStart, 0);
            for (let k = 1; k <= rampSteps; k++) {
                const u = k / rampSteps;
                const s = cr.sStart + u * (sUpEnd - cr.sStart);
                const lift = cr.liftMm * 0.5 * (1 - Math.cos(Math.PI * u));
                pushAt(s, lift);
            }
            // Level crest right over Cold Water pipe center
            pushAt(cr.sCross, cr.liftMm);
            if (sDnStart > sUpEnd + 1) {
                pushAt(sDnStart, cr.liftMm);
            }
            // Smooth cosine ramp-down back to pipe plane
            for (let k = 1; k <= rampSteps; k++) {
                const u = k / rampSteps;
                const s = sDnStart + u * (cr.sEnd - sDnStart);
                const lift = cr.liftMm * 0.5 * (1 + Math.cos(Math.PI * u));
                pushAt(s, lift);
            }
        });
        pushAt(hLen, 0);
        return pts;
    }

    function compilePipe3D(pipe, allPipesContext) {
        if (!pipe || !Array.isArray(pipe.segments) || pipe.segments.length === 0) return null;

        // Collect all non-vertical Cold Water segments across ALL pipes so Hot/Recirc can arch over them
        const contextPipes = Array.isArray(allPipesContext) && allPipesContext.length > 0 ? allPipesContext : [pipe];
        const allColdSegs = [];
        contextPipes.forEach(cp => {
            if (!cp || !Array.isArray(cp.segments)) return;
            const fallbackSys = cp.system === 'water_bundle' ? 'cold_water' : (cp.system || 'sewage');
            cp.segments.forEach(s => {
                const sSys = sanitizeSegmentSystem(s.system, fallbackSys);
                if (sSys !== 'cold_water') return;
                const hL = Math.hypot(s.p2[0] - s.p1[0], s.p2[1] - s.p1[1]);
                if (hL >= 30) {
                    allColdSegs.push({ pipeId: cp.id, seg: s });
                }
            });
        });

        const skeletonParts3D = [];
        const compiledSegments = [];
        const nodeMap = Object.create(null);
        const penetrations = [];
        const slotPenGroups = Object.create(null);
        const lengthByDn = Object.create(null);
        const lengthBySystem = Object.create(null);
        const lengthBySystemDn = Object.create(null);

        let xMin = Infinity, xMax = -Infinity;
        let yMin = Infinity, yMax = -Infinity;
        let zMin = Infinity, zMax = -Infinity;
        let totalLengthMm = 0;

        function expandBounds(part) {
            if (!part) return;
            if (part.x0 < xMin) xMin = part.x0;
            if (part.x1 > xMax) xMax = part.x1;
            if (part.y0 < yMin) yMin = part.y0;
            if (part.y1 > yMax) yMax = part.y1;
            if (part.z0 < zMin) zMin = part.z0;
            if (part.z1 > zMax) zMax = part.z1;
        }

        function registerNode(pt, dn, sysId) {
            const key = `${sysId}_${Math.round(pt[0])}_${Math.round(pt[1])}_${Math.round(pt[2])}`;
            if (!nodeMap[key]) {
                nodeMap[key] = { pt: pt.slice(), count: 0, maxDn: dn, system: sysId };
            }
            nodeMap[key].count += 1;
            if (dn > nodeMap[key].maxDn) nodeMap[key].maxDn = dn;
        }

        pipe.segments.forEach((seg, idx) => {
            const segSys = sanitizeSegmentSystem(seg.system, pipe.system === 'water_bundle' ? 'cold_water' : pipe.system);
            const sysSpec = getSystemSpec(segSys);
            const analysis = analyzeSegmentClearance(seg);
            const dnSpec = DIAMETER_CATALOG[seg.diameterMm] || DIAMETER_CATALOG[sysSpec.defaultDiameterMm] || DIAMETER_CATALOG[110];
            const outerR = (dnSpec.outerMm || seg.diameterMm) * 0.5;
            const socketR = (dnSpec.socketOuterMm || (seg.diameterMm + 8)) * 0.5;
            const socketLen = Math.min(dnSpec.socketLengthMm || 34, analysis.totalLenMm * 0.35);

            // Detect Hot/Recirculation intersections over Cold Water -> smooth arched overpass!
            const crossovers = (!analysis.isVertical) ? findHotOverColdCrossovers(seg, segSys, allColdSegs) : [];
            const centerline3D = crossovers.length > 0 ? buildCenterlineWithCrossovers(seg, crossovers) : null;

            // Adjust segment length and outer Z clearance to reflect any crossover arch rise
            let segActualLenMm = analysis.totalLenMm;
            if (centerline3D && centerline3D.length >= 2) {
                let polyLen = 0;
                for (let k = 0; k + 1 < centerline3D.length; k++) {
                    polyLen += Math.hypot(
                        centerline3D[k + 1][0] - centerline3D[k][0],
                        centerline3D[k + 1][1] - centerline3D[k][1],
                        centerline3D[k + 1][2] - centerline3D[k][2]
                    );
                }
                segActualLenMm = Math.round(polyLen);
                const maxApexOuter = Math.max(...crossovers.map(c => Math.round(c.zApex + outerR)));
                if (maxApexOuter > analysis.zOuterMax) {
                    analysis.zOuterMax = maxApexOuter;
                    if (!analysis.penetratesUpperConcrete && analysis.zOuterMin >= CONCRETE_Z_TOP - 1) {
                        if (analysis.zOuterMax <= INSULATION_Z_TOP + 1) {
                            analysis.layerStatus = 'inside_insulation';
                            analysis.layerBadge = 'Fits inside 8 cm Insulation (+3.16..+3.24 m, incl. crossover arc)';
                            analysis.layerSeverity = 'ok';
                        } else if (analysis.zOuterMax <= SCREED_Z_TOP + 1) {
                            const screedCoverMm = Math.round(SCREED_Z_TOP - analysis.zOuterMax);
                            analysis.layerStatus = 'inside_screed';
                            analysis.layerBadge = `Crossover arc enters 7 cm Screed (${screedCoverMm} mm cover left)`;
                            analysis.layerSeverity = screedCoverMm < 20 ? 'warn' : 'ok';
                        } else if (analysis.zOuterMax <= FLOORING_Z_TOP + 1) {
                            analysis.layerStatus = 'breaches_flooring';
                            analysis.layerBadge = 'Crossover arc enters 2 cm Flooring (+3.31..+3.33 m)';
                            analysis.layerSeverity = 'danger';
                        }
                    }
                }
            }

            totalLengthMm += segActualLenMm;
            lengthByDn[seg.diameterMm] = (lengthByDn[seg.diameterMm] || 0) + segActualLenMm;
            lengthBySystem[segSys] = (lengthBySystem[segSys] || 0) + segActualLenMm;
            const sysDnKey = `${segSys}:${seg.diameterMm}`;
            lengthBySystemDn[sysDnKey] = (lengthBySystemDn[sysDnKey] || 0) + segActualLenMm;

            registerNode(seg.p1, seg.diameterMm, segSys);
            registerNode(seg.p2, seg.diameterMm, segSys);

            // 1. Main Pipe Barrel (smooth curved arch tube when crossing over Cold Water, or straight cylinder)
            const barrelPart = (centerline3D && centerline3D.length > 2)
                ? buildCurvedTubePart(
                    `${pipe.id}_${seg.id}_BARREL`,
                    `${sysSpec.shortName} Ø${seg.diameterMm} Overpass Arc (${segActualLenMm} mm)`,
                    'pipe_pvc_barrel',
                    centerline3D,
                    outerR,
                    sysSpec.colorRgb,
                    14
                )
                : buildCylinderPart(
                    `${pipe.id}_${seg.id}_BARREL`,
                    `${sysSpec.shortName} Ø${seg.diameterMm} (${segActualLenMm} mm)`,
                    'pipe_pvc_barrel',
                    seg.p1,
                    seg.p2,
                    outerR,
                    sysSpec.colorRgb,
                    14,
                    true
                );
            if (barrelPart) {
                barrelPart.segmentId = seg.id;
                barrelPart.system = segSys;
                barrelPart.diameterMm = seg.diameterMm;
                skeletonParts3D.push(barrelPart);
                expandBounds(barrelPart);
            }

            // 2. Socket Bell Hub / Press Coupling + Seal Ring near p2 (aligned with end tangent)
            if (analysis.totalLenMm >= 65) {
                const endPrev = (centerline3D && centerline3D.length >= 2)
                    ? centerline3D[centerline3D.length - 2]
                    : seg.p1;
                const endSegLen = Math.hypot(seg.p2[0] - endPrev[0], seg.p2[1] - endPrev[1], seg.p2[2] - endPrev[2]);
                const effSocketLen = Math.min(socketLen, Math.max(12, endSegLen * 0.85));
                const axis = normalizeVec3([
                    seg.p2[0] - endPrev[0],
                    seg.p2[1] - endPrev[1],
                    seg.p2[2] - endPrev[2]
                ]);
                const bellStart = [
                    seg.p2[0] - axis[0] * effSocketLen,
                    seg.p2[1] - axis[1] * effSocketLen,
                    seg.p2[2] - axis[2] * effSocketLen
                ];
                const bellPart = buildCylinderPart(
                    `${pipe.id}_${seg.id}_SOCKET`,
                    `${sysSpec.shortName} Ø${seg.diameterMm} Fitting`,
                    'pipe_pvc_socket',
                    bellStart,
                    seg.p2,
                    socketR,
                    sysSpec.socketColorRgb,
                    14,
                    true
                );
                if (bellPart) {
                    bellPart.segmentId = seg.id;
                    bellPart.system = segSys;
                    skeletonParts3D.push(bellPart);
                }

                // Seal ring lip (dark EPDM for sewage, metallic press ring for water)
                const ringThick = sysSpec.isWater ? 5 : 8;
                const gasketEnd = [
                    bellStart[0] + axis[0] * ringThick,
                    bellStart[1] + axis[1] * ringThick,
                    bellStart[2] + axis[2] * ringThick
                ];
                const gasketPart = buildCylinderPart(
                    `${pipe.id}_${seg.id}_GASKET`,
                    `${sysSpec.isWater ? 'Press Ring' : 'EPDM Seal'} Ø${seg.diameterMm}`,
                    'pipe_pvc_gasket',
                    bellStart,
                    gasketEnd,
                    socketR + 1.2,
                    sysSpec.gasketColorRgb,
                    14,
                    false
                );
                if (gasketPart) {
                    gasketPart.segmentId = seg.id;
                    gasketPart.system = segSys;
                    skeletonParts3D.push(gasketPart);
                }
            }

            // 3. Automatic Concrete Slab Penetration (Z = 2,960..3,160 mm)
            if (analysis.penetratesUpperConcrete && analysis.penetrationPt) {
                const px = analysis.penetrationPt[0];
                const py = analysis.penetrationPt[1];
                if (seg.slotGroupId) {
                    if (!slotPenGroups[seg.slotGroupId]) {
                        slotPenGroups[seg.slotGroupId] = {
                            slotGroupId: seg.slotGroupId,
                            slotAxis: seg.slotAxis || 'y',
                            items: []
                        };
                    }
                    slotPenGroups[seg.slotGroupId].items.push({
                        segmentId: seg.id,
                        system: segSys,
                        diameterMm: seg.diameterMm,
                        x: px,
                        y: py
                    });
                } else {
                    const padR = sysSpec.isWater ? 10 : 12;
                    const sleevePart = buildCylinderPart(
                        `${pipe.id}_${seg.id}_PENETRATION_SLEEVE`,
                        `Concrete Floor Penetration Collar Ø${seg.diameterMm + padR * 2}`,
                        'pipe_floor_penetration',
                        [px, py, CONCRETE_Z_BOT - 8],
                        [px, py, CONCRETE_Z_TOP + 8],
                        outerR + padR,
                        sysSpec.sleeveColorRgb,
                        16,
                        true
                    );
                    if (sleevePart) {
                        sleevePart.segmentId = seg.id;
                        sleevePart.system = segSys;
                        skeletonParts3D.push(sleevePart);
                        expandBounds(sleevePart);
                    }
                    penetrations.push({
                        kind: 'circular_core',
                        segmentId: seg.id,
                        system: segSys,
                        x: px,
                        y: py,
                        zBottom: CONCRETE_Z_BOT,
                        zTop: CONCRETE_Z_TOP,
                        diameterMm: seg.diameterMm,
                        coreDrillMm: seg.diameterMm + padR * 2
                    });
                }
            }

            compiledSegments.push({
                ...seg,
                system: segSys,
                colorHex: sysSpec.colorHex,
                borderHex: sysSpec.borderHex,
                highlightHex: sysSpec.highlightHex,
                systemName: sysSpec.shortName,
                systemIcon: sysSpec.icon,
                isWater: !!sysSpec.isWater,
                index: idx,
                ...analysis,
                totalLenMm: segActualLenMm,
                crossovers,
                crossoverCount: crossovers.length
            });
        });

        // 3b. Emit single rectangular concrete slot opening sleeve for every 3-pipe water slot group
        Object.keys(slotPenGroups).forEach(slotKey => {
            const grp = slotPenGroups[slotKey];
            if (!grp || grp.items.length === 0) return;
            const xs = grp.items.map(it => it.x);
            const ys = grp.items.map(it => it.y);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            const maxDn = Math.max(...grp.items.map(it => it.diameterMm));
            const margin = TRIPLE_SLOT_SPEC.marginMm || 26;
            const cx = Math.round(0.5 * (minX + maxX));
            const cy = Math.round(0.5 * (minY + maxY));

            const rawSpanX = (maxX - minX) + maxDn + margin * 2;
            const rawSpanY = (maxY - minY) + maxDn + margin * 2;
            const xSpan = Math.max(76, Math.ceil(rawSpanX / 10) * 10);
            const ySpan = Math.max(76, Math.ceil(rawSpanY / 10) * 10);
            const slotLengthMm = Math.max(xSpan, ySpan);
            const slotWidthMm = Math.min(xSpan, ySpan);
            const slotLabel = `${grp.items.length}-Pipe Water Slot ${slotLengthMm}×${slotWidthMm} mm`;

            const frameParts = buildRectangularSlotSleeveParts(
                `${pipe.id}_${slotKey}_SLOT`,
                slotLabel,
                cx, cy, xSpan, ySpan,
                CONCRETE_Z_BOT - 8,
                CONCRETE_Z_TOP + 8
            );
            frameParts.forEach(fp => {
                fp.slotGroupId = slotKey;
                fp.segmentId = grp.items[0].segmentId;
                skeletonParts3D.push(fp);
                expandBounds(fp);
            });

            penetrations.push({
                kind: 'triple_water_slot',
                slotGroupId: slotKey,
                segmentId: grp.items[0].segmentId,
                segmentIds: grp.items.map(it => it.segmentId),
                systems: grp.items.map(it => it.system),
                diametersMm: grp.items.map(it => it.diameterMm),
                pipeCount: grp.items.length,
                x: cx,
                y: cy,
                xSpanMm: xSpan,
                ySpanMm: ySpan,
                slotAxis: grp.slotAxis,
                slotLengthMm,
                slotWidthMm,
                zBottom: CONCRETE_Z_BOT,
                zTop: CONCRETE_Z_TOP,
                diameterMm: maxDn,
                coreDrillMm: slotLengthMm,
                label: slotLabel
            });
        });

        // 4. Spherical Elbow / Tee Joint Hubs at shared same-system endpoints AND same-system mid-segment T-junctions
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

        pipe.segments.forEach((segA, idxA) => {
            const sysA = sanitizeSegmentSystem(segA.system, pipe.system === 'water_bundle' ? 'cold_water' : pipe.system);
            [segA.p1, segA.p2].forEach(endPt => {
                pipe.segments.forEach((segB, idxB) => {
                    if (idxA === idxB) return;
                    const sysB = sanitizeSegmentSystem(segB.system, pipe.system === 'water_bundle' ? 'cold_water' : pipe.system);
                    if (sysA !== sysB) return;
                    const res = pointToSegDist3D(endPt, segB.p1, segB.p2);
                    if (res.dist <= (segB.diameterMm * 0.5 + 8)) {
                        const k = `${sysA}_${Math.round(endPt[0])}_${Math.round(endPt[1])}_${Math.round(endPt[2])}`;
                        if (!nodeMap[k]) {
                            nodeMap[k] = { pt: endPt.slice(), count: 3, maxDn: Math.max(segA.diameterMm, segB.diameterMm), system: sysA };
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
                const sysSpec = getSystemSpec(node.system);
                const dnSpec = DIAMETER_CATALOG[node.maxDn] || DIAMETER_CATALOG[sysSpec.defaultDiameterMm] || DIAMETER_CATALOG[110];
                const hubR = ((dnSpec.socketOuterMm || (node.maxDn + 10)) * 0.5) + 1;
                const hubPart = buildJointHubPart(
                    `${pipe.id}_JOINT_${idx + 1}`,
                    `${sysSpec.shortName} ${node.count === 2 ? 'Elbow' : 'Tee'} Ø${node.maxDn}`,
                    'pipe_pvc_fitting',
                    node.pt,
                    hubR,
                    sysSpec.socketColorRgb
                );
                if (hubPart) {
                    hubPart.system = node.system;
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

        const pipeSys = ALLOWED_PIPE_SYSTEMS.includes(pipe.system) ? pipe.system : 'sewage';
        const hasWater = compiledSegments.some(s => s.isWater);
        const primarySpec = getSystemSpec(compiledSegments[0].system);

        return {
            id: pipe.id,
            name: pipe.name,
            shortName: pipe.name,
            system: pipeSys,
            isWaterPipe: hasWater,
            systemIcon: pipeSys === 'water_bundle' ? '💧' : primarySpec.icon,
            category: hasWater ? 'water_pipe' : 'sewage_pipe',
            isPipe: true,
            isRoomFurniture: true, // Enables seamless 3D rendering in objects_3d.html & walkthrough_3d.html
            room: pipe.roomId,
            roomId: pipe.roomId,
            floor: pipe.floor,
            hostWallId: 'FLOOR_UPPER_CONCRETE',
            normal: [0, 0, 1],
            material: pipeSys === 'water_bundle' ? 'pex_ppr_water' : primarySpec.materialId,
            materialLabel: pipeSys === 'water_bundle'
                ? 'Domestic Water 3-Line Bundle (Cold Blue / Hot Red / Recirc Violet)'
                : primarySpec.name,
            colorHex: primarySpec.colorHex,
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
            lengthBySystem,
            lengthBySystemDn,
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
        ALLOWED_SEWAGE_DIAMETERS,
        ALLOWED_WATER_DIAMETERS,
        ALLOWED_SEGMENT_SYSTEMS,
        UPPER_SLAB_FOOTPRINT,
        CONCRETE_Z_BOT,
        CONCRETE_Z_TOP,
        INSULATION_Z_TOP,
        SCREED_Z_TOP,
        FLOORING_Z_TOP,

        getSystemSpec: getSystemSpec,

        getCatalog: function () {
            return {
                systems: SYSTEM_CATALOG,
                tripleSlotSpec: TRIPLE_SLOT_SPEC,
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
            const parentSys = list[idx].system === 'water_bundle' ? 'cold_water' : (list[idx].system || 'sewage');
            const seg = normalizeSegment(segmentObj, list[idx].segments.length, parentSys);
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
            const cur = list[pIdx].segments[sIdx];
            const updatedSeg = normalizeSegment(Object.assign({}, cur, patch, { id: segId }), sIdx, cur.system);
            if (!updatedSeg) return null;
            list[pIdx].segments[sIdx] = updatedSeg;
            this.saveAll(list);
            return updatedSeg;
        },

        /**
         * Add a 3-pipe domestic water vertical floor drop (Cold Blue, Hot Red, Recirculation Violet)
         * sharing a single rectangular concrete slab slot opening through FLOOR_UPPER_CONCRETE.
         */
        addTripleWaterDrop: function (opts) {
            const o = opts || {};
            const cx = Math.round(Number(o.x) || 12920);
            const cy = Math.round(Number(o.y) || 3500);
            const zTop = Math.round(Number(o.zTop) || 3200);
            const zBot = Math.round(Number(o.zBottom !== undefined ? o.zBottom : 2860));
            const axis = (o.slotAxis === 'x' || o.slotAxis === 'y') ? o.slotAxis : 'y';
            const pitch = clampNum(o.pitchMm, 35, 120, TRIPLE_SLOT_SPEC.pitchMm);
            const coldDn = sanitizeDiameter(o.coldDn || TRIPLE_SLOT_SPEC.defaultColdDn, 'cold_water');
            const hotDn = sanitizeDiameter(o.hotDn || TRIPLE_SLOT_SPEC.defaultHotDn, 'hot_water');
            const recircDn = sanitizeDiameter(o.recircDn || TRIPLE_SLOT_SPEC.defaultRecircDn, 'recirculation');
            const suffix = Date.now().toString(36).slice(-5);
            const slotGroupId = `SLOT_W_${suffix}`;

            const offsets = [-pitch, 0, pitch];
            const specs = [
                { key: 'COLD', system: 'cold_water', dn: coldDn, title: 'Cold Water' },
                { key: 'HOT', system: 'hot_water', dn: hotDn, title: 'Hot Water' },
                { key: 'RECIRC', system: 'recirculation', dn: recircDn, title: 'Recirculation' }
            ];

            const newSegs = specs.map((sp, i) => {
                const off = offsets[i];
                const px = axis === 'x' ? cx + off : cx;
                const py = axis === 'y' ? cy + off : cy;
                return {
                    id: `W_${sp.key}_${suffix}`,
                    system: sp.system,
                    p1: [px, py, zTop],
                    p2: [px, py, zBot],
                    diameterMm: sp.dn,
                    kind: 'floor_penetration',
                    slotGroupId,
                    slotAxis: axis,
                    slotPitchMm: pitch,
                    label: `${sp.title} Ø${sp.dn} drop (3-pipe slot)`
                };
            });

            if (o.pipeId) {
                const existing = this.getById(o.pipeId);
                if (existing) {
                    const list = this.getAll();
                    const idx = list.findIndex(p => p.id === o.pipeId);
                    newSegs.forEach(s => {
                        const norm = normalizeSegment(s, list[idx].segments.length, s.system);
                        if (norm) list[idx].segments.push(norm);
                    });
                    if (list[idx].system !== 'water_bundle') list[idx].system = 'water_bundle';
                    this.saveAll(list);
                    return { pipeId: o.pipeId, slotGroupId, segments: newSegs };
                }
            }

            const roomCode = sanitizeText(o.roomId || '1.02', 24);
            const seq = this.getAll().length + 1;
            const pipeId = `PIPE_WATER_${roomCode.replace(/[^A-Za-z0-9]/g, '_')}_${seq}`;
            const created = this.addPipe({
                id: pipeId,
                name: `${o.roomName || roomCode} — 3-Pipe Water Drop (Cold / Hot / Recirc)`,
                system: 'water_bundle',
                roomId: roomCode,
                floor: o.floor || 'first',
                segments: newSegs
            });
            return created ? { pipeId: created.id, slotGroupId, segments: created.segments } : null;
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
            const all = this.getAll();
            return all.map(p => compilePipe3D(p, all)).filter(Boolean);
        },

        subscribe: function (listener) {
            return PersistenceService.subscribe(ENTITY_TYPE, listener);
        }
    };

    return PipeStore;
}));
