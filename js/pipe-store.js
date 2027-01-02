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
    const VERSIONS_ENTITY_TYPE = 'pipe_versions';
    const ALLOWED_SEWAGE_DIAMETERS = [50, 75, 110, 160];
    const ALLOWED_WATER_DIAMETERS = [16, 20, 25, 32, 40];
    const ALLOWED_RECUP_DIAMETERS = [75, 90, 100, 125, 160, 200, 250];
    const ALLOWED_DIAMETERS = [16, 20, 25, 32, 40, 50, 75, 90, 100, 110, 125, 160, 200, 250];
    const ALLOWED_SEGMENT_SYSTEMS = [
        'sewage',
        'cold_water', 'hot_water', 'recirculation',
        'recup_supply', 'recup_extract', 'recup_intake', 'recup_exhaust'
    ];
    const ALLOWED_PIPE_SYSTEMS = [
        'sewage',
        'cold_water', 'hot_water', 'recirculation', 'water_bundle',
        'recup_supply', 'recup_extract', 'recup_intake', 'recup_exhaust', 'recuperation'
    ];
    const ALLOWED_KINDS = ['branch', 'riser', 'wall_riser', 'wall_run', 'ceiling_run', 'floor_penetration', 'collector'];
    const ALLOWED_PROFILES = ['round', 'oval', 'rect'];
    const ALLOWED_DUCT_TYPES = ['peflex', 'spiro', 'oval', 'rect', 'flex_iso'];
    const ALLOWED_FLOORS = ['basement', 'ground', 'first', 'all'];
    const UPPER_CEILING_Z = 6300;
    const UPRIGHT_FITTING_TYPES = new Set(['reducer', 'recup_damper', 'recup_wye_y', 'recup_split_90', 'recup_slot_diffuser', 'recup_manifold_flat', 'tee_90', 'wye_45', 'recup_oval_round']);

    const FALLBACK_FITTINGS_CATALOG = [
        { id: 'elbow_88_floor', name: '88° Floor ↓→↘', shortName: '88° Floor', category: 'vertical', angleDeg: 88, isVertical: true, hasSecondaryDn: false, description: 'Vertical from floor (jastrych) bending 88° into 2% decline' },
        { id: 'elbow_88_drop', name: '88° Drop ↘→↓', shortName: '88° ↓', category: 'vertical', angleDeg: 88, isVertical: true, hasSecondaryDn: false, description: 'Incoming 2% decline bending 88° vertical down' },
        { id: 'elbow_90_down', name: '90° Down ↓', shortName: '90° ↓', category: 'vertical', angleDeg: 90, isVertical: true, hasSecondaryDn: false, description: 'Horizontal-to-vertical 90° down' },
        { id: 'elbow_90_up', name: '90° Up ↑', shortName: '90° ↑', category: 'vertical', angleDeg: 90, isVertical: true, hasSecondaryDn: false, description: 'Horizontal-to-vertical 90° up' },
        { id: 'elbow_45_down', name: '45° Down ↓', shortName: '45° ↓', category: 'vertical', angleDeg: 45, isVertical: true, hasSecondaryDn: false, description: '45° vertical drop elbow' },
        { id: 'elbow_45_up', name: '45° Up ↑', shortName: '45° ↑', category: 'vertical', angleDeg: 45, isVertical: true, hasSecondaryDn: false, description: '45° vertical rise elbow' },
        { id: 'elbow_15', name: '15° Elbow', shortName: '15°', category: 'horizontal', angleDeg: 15, isVertical: false, hasSecondaryDn: false, description: 'Gentle 15° horizontal bend' },
        { id: 'elbow_30', name: '30° Elbow', shortName: '30°', category: 'horizontal', angleDeg: 30, isVertical: false, hasSecondaryDn: false, description: '30° horizontal bend' },
        { id: 'elbow_45', name: '45° Elbow', shortName: '45°', category: 'horizontal', angleDeg: 45, isVertical: false, hasSecondaryDn: false, description: 'Standard 45° elbow' },
        { id: 'elbow_67', name: '67.5° Elbow', shortName: '67.5°', category: 'horizontal', angleDeg: 67.5, isVertical: false, hasSecondaryDn: false, description: '67.5° sanitary bend' },
        { id: 'elbow_88_horiz', name: '88° Elbow', shortName: '88°', category: 'horizontal', angleDeg: 88, isVertical: false, hasSecondaryDn: false, description: '87.5° / 88° sanitary horizontal elbow' },
        { id: 'elbow_90', name: '90° Elbow', shortName: '90°', category: 'horizontal', angleDeg: 90, isVertical: false, hasSecondaryDn: false, description: '90° tight horizontal elbow' },
        { id: 'sweep_90', name: '90° Sweep', shortName: '90° Sweep', category: 'horizontal', angleDeg: 90, isVertical: false, hasSecondaryDn: false, description: 'Long-radius 90° hydraulic sweep' },
        { id: 'offset_2x45', name: '2×45° S-Offset', shortName: '2×45°', category: 'horizontal', angleDeg: 45, isVertical: false, hasSecondaryDn: false, description: 'Double 45° parallel S-offset' },
        { id: 'u_bend_180', name: '180° U-Bend', shortName: '180° U', category: 'horizontal', angleDeg: 180, isVertical: false, hasSecondaryDn: false, description: '180° U-return bend' },
        { id: 'wye_45', name: '45° Wye (Y)', shortName: '45° Wye', category: 'branch', angleDeg: 45, isVertical: false, hasSecondaryDn: true, description: '45° lateral Y-branch' },
        { id: 'tee_90', name: '90° Tee', shortName: '90° Tee', category: 'branch', angleDeg: 90, isVertical: false, hasSecondaryDn: true, description: '90° perpendicular tee' },
        { id: 'recup_split_90', name: 'Straight + 90° Split', shortName: 'Split 90°', category: 'branch', angleDeg: 90, isVertical: false, hasSecondaryDn: true, description: 'One duct goes straight on, one leaves at 90° (trójnik wentylacyjny 90°)' },
        { id: 'recup_slot_diffuser', name: 'Slot Diffuser 4×75', shortName: 'Slot 4×75', category: 'diffuser', angleDeg: 0, isVertical: false, wallMountable: true, hasSecondaryDn: false, description: 'Straight-through PE-FLEX box 500×145×90 mm with 4× Ø75 at the back, closed by a 530 mm two-slot diffuser (Skrzynka rozprężna 4-75 przelotowa + nawiewnik szczelinowy)' },
        { id: 'recup_manifold_flat', name: 'Flat Box 8×75 (200×90)', shortName: 'Flat Box 8×75', category: 'equipment', angleDeg: 0, isVertical: false, hasSecondaryDn: false, description: 'Flat galvanised distribution box 349×181×93 mm: rectangular 200×90 inlet, 8× Ø75 outlets, 4 in front and 2 on each side (Rozdzielacz płaski 8x75/200x90)' },
        { id: 'recup_anemostat_3', name: 'Anemostat 3×75', shortName: 'Anemostat 3×75', category: 'diffuser', angleDeg: 0, isVertical: true, hasSecondaryDn: false, description: 'Ceiling anemostat Ø125 on a flat PE-FLEX box with 3× Ø75, 60 mm body; hangs under the ceiling (100 mm in total) or lies on the slab for the room below (Skrzynka rozprężna 3x75/125)' },
        { id: 'cross_45', name: 'Double 45° Y', shortName: '2×45° Y', category: 'branch', angleDeg: 45, isVertical: false, hasSecondaryDn: true, description: 'Symmetrical double 45° Y-cross' },
        { id: 'cross_90', name: '90° Cross', shortName: '90° Cross', category: 'branch', angleDeg: 90, isVertical: false, hasSecondaryDn: true, description: '4-way 90° cross fitting' },
        { id: 'p_trap', name: 'P-Trap Siphon', shortName: 'P-Trap', category: 'special', angleDeg: 180, isVertical: true, hasSecondaryDn: false, description: 'U-trap + 90° outlet siphon' },
        { id: 'cleanout', name: 'Cleanout Tee', shortName: 'Cleanout', category: 'special', angleDeg: 45, isVertical: false, hasSecondaryDn: false, description: 'Inspection access tee with cap' },
        { id: 'reducer', name: 'Reducer', shortName: 'Reducer', category: 'special', angleDeg: 0, isVertical: false, hasSecondaryDn: true, description: 'Eccentric diameter reducer' },
        { id: 'water_shutoff_valve', name: 'Shut-Off Valve', shortName: 'Shut-Off', category: 'valve', trades: ['water'], angleDeg: 0, isVertical: false, inlinePipeMountable: true, hasSecondaryDn: false, description: 'Inline brass ball shut-off valve — click onto any existing water pipe' }
    ];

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

    const LOWER_CONCRETE_Z_BOT = -420;
    const LOWER_CONCRETE_Z_TOP = -220;
    const LOWER_INSULATION_Z_TOP = -90;
    const LOWER_SCREED_Z_TOP = -20;
    const LOWER_FLOORING_Z_TOP = 0;

    const CONCRETE_Z_BOT = 2960;
    const CONCRETE_Z_TOP = 3160;
    const INSULATION_Z_TOP = 3240;
    const SCREED_Z_TOP = 3310;
    const FLOORING_Z_TOP = 3330;

    const FALLBACK_SYSTEMS = {
        sewage: {
            id: 'sewage', trade: 'sewage', name: 'Sewage (PVC-U / KG Orange)', shortName: 'Sewage (PVC-U)', code: 'KAN', icon: '🟠', isWater: false, isRecuperation: false,
            materialId: 'pvc_u_kg_orange', colorHex: '#ea580c', colorRgb: [0.92, 0.35, 0.05], highlightHex: '#fed7aa', borderHex: '#7c2d12',
            socketColorHex: '#c2410c', socketColorRgb: [0.78, 0.27, 0.04], gasketColorHex: '#1e293b', gasketColorRgb: [0.12, 0.16, 0.22],
            sleeveColorHex: '#e11d48', sleeveColorRgb: [0.88, 0.15, 0.28], diameters: ALLOWED_SEWAGE_DIAMETERS, defaultDiameterMm: 110, defaultSlopePct: 2
        },
        cold_water: {
            id: 'cold_water', trade: 'water', name: 'Cold Water (ZW — PEX/PP-R Blue)', shortName: 'Cold Water', code: 'ZW', icon: '🔵', isWater: true, isRecuperation: false,
            materialId: 'pex_ppr_cold_blue', colorHex: '#2563eb', colorRgb: [0.15, 0.44, 0.95], highlightHex: '#bfdbfe', borderHex: '#1e3a8a',
            socketColorHex: '#1d4ed8', socketColorRgb: [0.11, 0.32, 0.84], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#0284c7', sleeveColorRgb: [0.06, 0.56, 0.86], diameters: ALLOWED_WATER_DIAMETERS, defaultDiameterMm: 20, defaultSlopePct: 0
        },
        hot_water: {
            id: 'hot_water', trade: 'water', name: 'Hot Water (CWU — PEX/PP-R Red)', shortName: 'Hot Water', code: 'CWU', icon: '🔴', isWater: true, isRecuperation: false,
            materialId: 'pex_ppr_hot_red', colorHex: '#dc2626', colorRgb: [0.89, 0.17, 0.19], highlightHex: '#fecaca', borderHex: '#7f1d1d',
            socketColorHex: '#b91c1c', socketColorRgb: [0.73, 0.11, 0.13], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#e11d48', sleeveColorRgb: [0.88, 0.15, 0.28], diameters: ALLOWED_WATER_DIAMETERS, defaultDiameterMm: 20, defaultSlopePct: 0
        },
        recirculation: {
            id: 'recirculation', trade: 'water', name: 'Recirculation / Warm Return (CWU-C Violet)', shortName: 'Recirculation', code: 'CYRK', icon: '🟣', isWater: true, isRecuperation: false,
            materialId: 'pex_ppr_recirc_violet', colorHex: '#9333ea', colorRgb: [0.60, 0.23, 0.94], highlightHex: '#e9d5ff', borderHex: '#4c1d95',
            socketColorHex: '#7e22ce', socketColorRgb: [0.49, 0.14, 0.82], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.76, 0.80, 0.86],
            sleeveColorHex: '#a855f7', sleeveColorRgb: [0.66, 0.33, 0.96], diameters: ALLOWED_WATER_DIAMETERS, defaultDiameterMm: 16, defaultSlopePct: 0
        },
        recup_supply: {
            id: 'recup_supply', trade: 'recuperation', name: 'Supply Air (Nawiew — SUP Cyan)', shortName: 'Supply (SUP)', code: 'SUP', icon: '🩵', isWater: false, isRecuperation: true,
            materialId: 'hvac_duct_supply', colorHex: '#06b6d4', colorRgb: [0.06, 0.72, 0.85], highlightHex: '#a5f3fc', borderHex: '#155e75',
            socketColorHex: '#0891b2', socketColorRgb: [0.08, 0.56, 0.70], gasketColorHex: '#94a3b8', gasketColorRgb: [0.62, 0.67, 0.74],
            sleeveColorHex: '#06b6d4', sleeveColorRgb: [0.06, 0.72, 0.85], diameters: ALLOWED_RECUP_DIAMETERS, defaultDiameterMm: 75, defaultSlopePct: 0
        },
        recup_extract: {
            id: 'recup_extract', trade: 'recuperation', name: 'Extract Air (Wywiew — ETA Gold)', shortName: 'Extract (ETA)', code: 'ETA', icon: '🟡', isWater: false, isRecuperation: true,
            materialId: 'hvac_duct_extract', colorHex: '#eab308', colorRgb: [0.92, 0.72, 0.08], highlightHex: '#fef08a', borderHex: '#854d0e',
            socketColorHex: '#ca8a04', socketColorRgb: [0.78, 0.56, 0.06], gasketColorHex: '#94a3b8', gasketColorRgb: [0.62, 0.67, 0.74],
            sleeveColorHex: '#eab308', sleeveColorRgb: [0.92, 0.72, 0.08], diameters: ALLOWED_RECUP_DIAMETERS, defaultDiameterMm: 75, defaultSlopePct: 0
        },
        recup_intake: {
            id: 'recup_intake', trade: 'recuperation', name: 'Outdoor Fresh Intake (Czerpnia — ODA Emerald)', shortName: 'Intake (ODA)', code: 'ODA', icon: '🟢', isWater: false, isRecuperation: true,
            materialId: 'hvac_duct_intake', colorHex: '#10b981', colorRgb: [0.08, 0.73, 0.51], highlightHex: '#a7f3d0', borderHex: '#065f46',
            socketColorHex: '#059669', socketColorRgb: [0.05, 0.58, 0.40], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.74, 0.78, 0.84],
            sleeveColorHex: '#10b981', sleeveColorRgb: [0.08, 0.73, 0.51], diameters: [125, 160, 200, 250], defaultDiameterMm: 200, defaultSlopePct: 0
        },
        recup_exhaust: {
            id: 'recup_exhaust', trade: 'recuperation', name: 'Exhaust Air (Wyrzut — EHA Bronze)', shortName: 'Exhaust (EHA)', code: 'EHA', icon: '🟤', isWater: false, isRecuperation: true,
            materialId: 'hvac_duct_exhaust', colorHex: '#b45309', colorRgb: [0.72, 0.36, 0.09], highlightHex: '#fde68a', borderHex: '#78350f',
            socketColorHex: '#92400e', socketColorRgb: [0.58, 0.27, 0.06], gasketColorHex: '#cbd5e1', gasketColorRgb: [0.74, 0.78, 0.84],
            sleeveColorHex: '#b45309', sleeveColorRgb: [0.72, 0.36, 0.09], diameters: [125, 160, 200, 250], defaultDiameterMm: 200, defaultSlopePct: 0
        }
    };

    const TRADES_CATALOG = (initialPipesData && Array.isArray(initialPipesData.trades)) ? initialPipesData.trades : [
        { id: 'sewage', name: 'Sewage (Kanalizacja)', shortName: 'Sewage', icon: '🟠', colorHex: '#ea580c', systems: ['sewage'], defaultSystem: 'sewage' },
        { id: 'water', name: 'Water (Woda ZW/CWU)', shortName: 'Water', icon: '💧', colorHex: '#2563eb', systems: ['cold_water', 'hot_water', 'recirculation'], defaultSystem: 'cold_water' },
        { id: 'recuperation', name: 'Recuperation (Rekuperacja MVHR)', shortName: 'Recuperation', icon: '🌀', colorHex: '#06b6d4', systems: ['recup_supply', 'recup_extract', 'recup_intake', 'recup_exhaust'], defaultSystem: 'recup_supply' }
    ];

    const DUCT_PRESETS = (initialPipesData && Array.isArray(initialPipesData.ductPresets)) ? initialPipesData.ductPresets : [];

    const SYSTEM_CATALOG = (initialPipesData && initialPipesData.systems) ? initialPipesData.systems : FALLBACK_SYSTEMS;
    const TRIPLE_SLOT_SPEC = (initialPipesData && initialPipesData.tripleSlotSpec) ? initialPipesData.tripleSlotSpec : {
        pitchMm: 90, minGapMm: 40, marginMm: 42, minLengthMm: 260, minWidthMm: 100, frameThicknessMm: 10,
        sleeveColorHex: '#db2777', sleeveColorRgb: [0.86, 0.20, 0.49],
        defaultColdDn: 20, defaultHotDn: 20, defaultRecircDn: 16
    };

    function getSystemSpec(sysId) {
        return SYSTEM_CATALOG[sysId] || FALLBACK_SYSTEMS[sysId] || SYSTEM_CATALOG.sewage || FALLBACK_SYSTEMS.sewage;
    }

    function getTradeForSystem(sysId) {
        if (sysId === 'water_bundle') return 'water';
        if (sysId === 'recuperation') return 'recuperation';
        const sp = getSystemSpec(sysId);
        if (sp && sp.trade) return sp.trade;
        if (sp && sp.isRecuperation) return 'recuperation';
        if (sp && sp.isWater) return 'water';
        return 'sewage';
    }

    const MATERIAL_SPEC = (initialPipesData && initialPipesData.material) ? initialPipesData.material : FALLBACK_SYSTEMS.sewage;

    const DIAMETER_CATALOG = (initialPipesData && initialPipesData.diameters) ? initialPipesData.diameters : {
        16: { dn: 16, outerMm: 16, socketOuterMm: 22, socketLengthMm: 26, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 16 mm (PEX/PP-R)' },
        20: { dn: 20, outerMm: 20, socketOuterMm: 27, socketLengthMm: 30, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 20 mm (PEX/PP-R)' },
        25: { dn: 25, outerMm: 25, socketOuterMm: 33, socketLengthMm: 34, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 25 mm (PEX/PP-R)' },
        32: { dn: 32, outerMm: 32, socketOuterMm: 42, socketLengthMm: 40, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 32 mm (PEX/PP-R)' },
        40: { dn: 40, outerMm: 40, socketOuterMm: 52, socketLengthMm: 46, recommendedSlopePct: 0, systemGroup: 'water', label: 'Ø 40 mm (PEX/PP-R / Main)' },
        50: { dn: 50, outerMm: 50, socketOuterMm: 58, socketLengthMm: 48, recommendedSlopePct: 2.0, systemGroup: 'sewage', label: 'Ø 50 mm (DN 50)' },
        75: { dn: 75, outerMm: 75, socketOuterMm: 86, socketLengthMm: 54, recommendedSlopePct: 2.0, systemGroup: 'sewage', label: 'Ø 75 mm (DN 75)' },
        110: { dn: 110, outerMm: 110, socketOuterMm: 124, socketLengthMm: 64, recommendedSlopePct: 2.0, systemGroup: 'sewage', label: 'Ø 110 mm (DN 110)' },
        160: { dn: 160, outerMm: 160, socketOuterMm: 178, socketLengthMm: 78, recommendedSlopePct: 1.5, systemGroup: 'sewage', label: 'Ø 160 mm (DN 160)' }
    };

    const LOWER_FLOOR_LAYERS = (initialPipesData && Array.isArray(initialPipesData.lowerFloorLayers))
        ? initialPipesData.lowerFloorLayers
        : [];

    const UPPER_FLOOR_LAYERS = (initialPipesData && Array.isArray(initialPipesData.upperFloorLayers))
        ? initialPipesData.upperFloorLayers
        : [];

    const FITTINGS_CATALOG = (initialPipesData && Array.isArray(initialPipesData.fittingsCatalog) && initialPipesData.fittingsCatalog.length > 0)
        ? initialPipesData.fittingsCatalog
        : FALLBACK_FITTINGS_CATALOG;

    const FITTING_BY_ID = Object.create(null);
    FITTINGS_CATALOG.forEach(f => { FITTING_BY_ID[f.id] = f; });
    const ALLOWED_FITTING_TYPES = FITTINGS_CATALOG.map(f => f.id);

    function getFittingSpec(type) {
        return FITTING_BY_ID[type] || FITTINGS_CATALOG[2] || FALLBACK_FITTINGS_CATALOG[2];
    }

    function getDefaultSecondaryDn(primaryDn, sysId, type) {
        const spec = getSystemSpec(sysId);
        const dns = Array.isArray(spec.diameters) && spec.diameters.length > 0 ? spec.diameters : ALLOWED_SEWAGE_DIAMETERS;
        if (type === 'reducer') {
            const idx = dns.indexOf(primaryDn);
            return idx > 0 ? dns[idx - 1] : dns[0];
        }
        return primaryDn;
    }

    const ROOM_SCOPES = (initialPipesData && Array.isArray(initialPipesData.roomScopes))
        ? initialPipesData.roomScopes
        : [];

    const RECUPERATOR_MODELS = (initialPipesData && Array.isArray(initialPipesData.recuperatorModels))
        ? initialPipesData.recuperatorModels
        : [];

    const RECUPERATOR_MODEL_BY_ID = Object.create(null);
    RECUPERATOR_MODELS.forEach(m => { RECUPERATOR_MODEL_BY_ID[m.id] = m; });

    function getRecuperatorModel(modelId) {
        if (!modelId || typeof modelId !== 'string') return null;
        return RECUPERATOR_MODEL_BY_ID[modelId] || null;
    }

    const HEATPUMP_MODELS = (initialPipesData && Array.isArray(initialPipesData.heatPumpModels))
        ? initialPipesData.heatPumpModels
        : [];

    const HEATPUMP_MODEL_BY_ID = Object.create(null);
    HEATPUMP_MODELS.forEach(m => { HEATPUMP_MODEL_BY_ID[m.id] = m; });

    function getHeatPumpModel(modelId) {
        if (!modelId || typeof modelId !== 'string') return null;
        if (modelId === 'biawar_bast_9030_2fe') return HEATPUMP_MODEL_BY_ID['biawar_bast_9030_1fedc'] || null;
        if (modelId === 'nibe_s1257') return HEATPUMP_MODEL_BY_ID['nibe_s1157_13'] || null;
        return HEATPUMP_MODEL_BY_ID[modelId] || null;
    }

    const WATERSOFTENER_MODELS = (initialPipesData && Array.isArray(initialPipesData.waterSoftenerModels))
        ? initialPipesData.waterSoftenerModels
        : [];

    const WATERSOFTENER_MODEL_BY_ID = Object.create(null);
    WATERSOFTENER_MODELS.forEach(m => { WATERSOFTENER_MODEL_BY_ID[m.id] = m; });

    function getWaterSoftenerModel(modelId) {
        if (!modelId || typeof modelId !== 'string') return null;
        return WATERSOFTENER_MODEL_BY_ID[modelId] || null;
    }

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
        if (!Number.isFinite(n) || n <= 0) return spec.defaultDiameterMm || allowed[0];
        if (allowed.includes(n)) return n;
        // Allow any custom water pipe outer diameter (e.g. 15, 18, 22, 28, 32, 40, 50 mm) cleanly
        if (spec.isWater) {
            return clampNum(n, 10, 110, spec.defaultDiameterMm || 20);
        }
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

    function sanitizeLaggingMm(val, sysId) {
        const spec = getSystemSpec(sysId);
        if (!spec || !spec.isWater) return 0;
        const n = Number(val);
        if (!Number.isFinite(n) || n <= 0) return 0;
        return Math.max(0, Math.min(50, Math.round(n * 10) / 10));
    }

    function getSegmentOuterDiameterMm(seg) {
        if (!seg) return 20;
        const dn = Number(seg.diameterMm) || 20;
        const lag = sanitizeLaggingMm(seg.laggingMm, seg.system);
        return Math.round((dn + 2 * lag) * 10) / 10;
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

    // =========================================================================
    // SEWAGE VERTICAL BOUNDS & INSULATION-LAYER PLACEMENT HELPERS
    // Upper Floor (FLOOR_UPPER): Concrete 2960..3160, Insulation 3160..3240 (8 cm),
    //   Screed 3240..3310 (7 cm), Flooring 3310..3330 (2 cm).
    // Lower Floor (FLOOR_LOWER): Concrete -420..-220, Insulation -220..-90 (13 cm),
    //   Screed -90..-20 (7 cm), Flooring -20..0 (2 cm).
    // Rules enforced symmetrically on BOTH floors:
    //   1. Horizontal sewage pipes default into the thermal insulation layer (resting
    //      on concrete when pipe Ø > insulation thickness, e.g. Ø110/Ø160 on 8 cm upper).
    //   2. Sewage pipes & fittings CANNOT protrude above finished floor level
    //      (3330 mm upper / 0 mm lower), including sockets, gaskets, and hubs.
    //   3. Vertical floor connections (stubs, elbow_88_floor, upward elbows, P-traps)
    //      stop at screed top (3310 mm upper / -20 mm lower), never higher.
    // =========================================================================
    function getSewageSocketMaxRadiusMm(diameterMm) {
        const D = Math.max(12, Number(diameterMm) || 110);
        const dnSpec = DIAMETER_CATALOG[D] || DIAMETER_CATALOG[110];
        const sockR = ((dnSpec && dnSpec.socketOuterMm) ? dnSpec.socketOuterMm : (D + 14)) * 0.5;
        return sockR + 1.4; // includes EPDM seal lip (+1.4 mm on fittings, +1.2 mm on segments)
    }

    function getMaxSewageHorizontalCenterZ(floorZone, diameterMm) {
        const D = Math.max(12, Number(diameterMm) || 110);
        const r = D * 0.5;
        const maxSockR = getSewageSocketMaxRadiusMm(D);
        if (floorZone === 'ground' || floorZone === 'lower') {
            const byFlooring = Math.floor(LOWER_FLOORING_Z_TOP - maxSockR);
            const byScreed = Math.floor(LOWER_SCREED_Z_TOP - r);
            const onConcrete = Math.round(LOWER_CONCRETE_Z_TOP + r);
            return Math.min(byFlooring, Math.max(onConcrete, byScreed));
        }
        const byFlooring = Math.floor(FLOORING_Z_TOP - maxSockR);
        const byScreed = Math.floor(SCREED_Z_TOP - r);
        const onConcrete = Math.round(CONCRETE_Z_TOP + r);
        return Math.min(byFlooring, Math.max(onConcrete, byScreed));
    }

    function getDefaultSewageHorizontalZ(floorZone, diameterMm, slopeDir) {
        const D = Math.max(12, Number(diameterMm) || 110);
        const r = D * 0.5;
        if (floorZone === 'basement') {
            return Math.round(-2470 + r);
        }
        if (floorZone === 'ground' || floorZone === 'lower') {
            const maxZ = getMaxSewageHorizontalCenterZ('ground', D);
            const insThick = LOWER_INSULATION_Z_TOP - LOWER_CONCRETE_Z_TOP; // 130 mm
            if (D <= insThick) {
                const z = (slopeDir === 'up')
                    ? Math.ceil(LOWER_CONCRETE_Z_TOP + r)
                    : Math.floor(LOWER_INSULATION_Z_TOP - r);
                return Math.min(z, maxZ);
            }
            return Math.min(Math.round(LOWER_CONCRETE_Z_TOP + r), maxZ);
        }
        const maxZ = getMaxSewageHorizontalCenterZ('first', D);
        const insThick = INSULATION_Z_TOP - CONCRETE_Z_TOP; // 80 mm
        if (D <= insThick) {
            const z = (slopeDir === 'up')
                ? Math.ceil(CONCRETE_Z_TOP + r)
                : Math.floor(INSULATION_Z_TOP - r);
            return Math.min(z, maxZ);
        }
        return Math.min(Math.round(CONCRETE_Z_TOP + r), maxZ);
    }

    function clampSewageHorizontalZ(zVal, diameterMm, floorHint) {
        const z = Math.round(Number(zVal));
        if (!Number.isFinite(z)) return getDefaultSewageHorizontalZ(floorHint || 'first', diameterMm, 'down');
        const D = Math.max(12, Number(diameterMm) || 110);
        if (z > CONCRETE_Z_BOT) {
            return Math.min(z, getMaxSewageHorizontalCenterZ('first', D));
        }
        if (z >= LOWER_CONCRETE_Z_BOT - 50 && z <= 450) {
            return Math.min(z, getMaxSewageHorizontalCenterZ('ground', D));
        }
        return z;
    }

    function clampSewageSegmentPoints(p1, p2, diameterMm) {
        if (!Array.isArray(p1) || !Array.isArray(p2)) return [p1, p2];
        const a = [p1[0], p1[1], p1[2]];
        const b = [p2[0], p2[1], p2[2]];
        const D = Math.max(12, Number(diameterMm) || 110);
        const horizLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const dzAbs = Math.abs(b[2] - a[2]);
        const isVert = horizLen < 15 && dzAbs >= 15;

        if (isVert) {
            if (a[2] > SCREED_Z_TOP) a[2] = SCREED_Z_TOP;
            if (b[2] > SCREED_Z_TOP) b[2] = SCREED_Z_TOP;
            const minZ = Math.min(a[2], b[2]);
            const maxZ = Math.max(a[2], b[2]);
            if (maxZ > LOWER_SCREED_Z_TOP && maxZ <= 450 && minZ < 450) {
                if (a[2] > LOWER_SCREED_Z_TOP) a[2] = LOWER_SCREED_Z_TOP;
                if (b[2] > LOWER_SCREED_Z_TOP) b[2] = LOWER_SCREED_Z_TOP;
            }
            return [a, b];
        }

        const maxUpper = getMaxSewageHorizontalCenterZ('first', D);
        const maxLower = getMaxSewageHorizontalCenterZ('ground', D);
        if (a[2] > CONCRETE_Z_BOT && a[2] > maxUpper) a[2] = maxUpper;
        if (b[2] > CONCRETE_Z_BOT && b[2] > maxUpper) b[2] = maxUpper;

        const minZ = Math.min(a[2], b[2]);
        const maxZ = Math.max(a[2], b[2]);
        if (minZ >= LOWER_CONCRETE_Z_BOT - 50 && maxZ <= 450) {
            if (a[2] > maxLower) a[2] = maxLower;
            if (b[2] > maxLower) b[2] = maxLower;
        }
        return [a, b];
    }

    function computeFittingLocalTopOffsetsMm(type, diameterMm, secondaryDiameterMm, flip, fitOpts) {
        if (type === 'elbow_88_floor') {
            return { barrelTop: 0, fullTop: 0 };
        }
        const geom = computeFittingLocalGeom(type, diameterMm, secondaryDiameterMm, flip, fitOpts);
        if (!geom) {
            const r = (Math.max(12, Number(diameterMm) || 110)) * 0.5;
            return { barrelTop: r, fullTop: getSewageSocketMaxRadiusMm(diameterMm) };
        }
        let barrelTop = -Infinity;
        let fullTop = -Infinity;

        (geom.branches || []).forEach(br => {
            const pts = br.pts || [];
            const n = pts.length;
            if (n === 0) return;
            for (let k = 0; k < n; k++) {
                const p = pts[k];
                const r = (br.radii && Number.isFinite(br.radii[k])) ? br.radii[k] : ((br.dn || diameterMm || 110) * 0.5);
                const pPrev = pts[Math.max(0, k - 1)];
                const pNext = pts[Math.min(n - 1, k + 1)];
                const tang = normalizeVec3([pNext[0] - pPrev[0], pNext[1] - pPrev[1], pNext[2] - pPrev[2]]);
                const zExt = r * Math.hypot(tang[0], tang[1]);
                const top = p[2] + zExt;
                if (top > barrelTop) barrelTop = top;
                if (top > fullTop) fullTop = top;
            }
        });

        (geom.sockets || []).forEach(sk => {
            const dn = sk.dn || diameterMm || 110;
            const maxSockR = getSewageSocketMaxRadiusMm(dn);
            const dnSpec = DIAMETER_CATALOG[dn] || DIAMETER_CATALOG[110];
            const sockLen = Math.max(12, Math.min((dnSpec && dnSpec.socketLengthMm) || 34, dn * 0.36));
            const d = normalizeVec3(sk.dir || [1, 0, 0]);
            const zExt = maxSockR * Math.hypot(d[0], d[1]);
            const z0 = sk.pt[2] + zExt;
            const z1 = (sk.pt[2] + d[2] * sockLen) + zExt;
            const top = Math.max(z0, z1);
            if (top > fullTop) fullTop = top;
        });

        (geom.caps || []).forEach(cp => {
            const dn = cp.dn || diameterMm || 110;
            const capR = dn * 0.56;
            const capLen = Math.max(14, dn * 0.24);
            const d = normalizeVec3(cp.dir || [0, 0, 1]);
            const zExt = capR * Math.hypot(d[0], d[1]);
            const z0 = cp.pt[2] + zExt;
            const z1 = (cp.pt[2] + d[2] * capLen) + zExt;
            const top = Math.max(z0, z1);
            if (top > barrelTop) barrelTop = top;
            if (top > fullTop) fullTop = top;
        });

        (geom.boxes || []).forEach(bx => {
            if (Number.isFinite(bx.z1)) {
                if (bx.z1 > barrelTop) barrelTop = bx.z1;
                if (bx.z1 > fullTop) fullTop = bx.z1;
            }
        });

        if (!Number.isFinite(barrelTop)) barrelTop = (Math.max(12, Number(diameterMm) || 110)) * 0.5;
        if (!Number.isFinite(fullTop)) fullTop = barrelTop;
        return { barrelTop, fullTop };
    }

    function clampSewageFittingZ(zVal, type, diameterMm, secondaryDiameterMm, flip, fitOpts) {
        const z = Math.round(Number(zVal));
        if (!Number.isFinite(z)) return zVal;
        const D = Math.max(12, Number(diameterMm) || 110);
        const { barrelTop, fullTop } = computeFittingLocalTopOffsetsMm(type, D, secondaryDiameterMm, flip, fitOpts);
        const isFloorMouthFit = (
            type === 'elbow_88_floor' ||
            type === 'elbow_90_up' ||
            type === 'elbow_45_up' ||
            type === 'p_trap' ||
            type === 'cleanout'
        );

        if (z + fullTop > CONCRETE_Z_BOT) {
            if (isFloorMouthFit) {
                return Math.min(z, Math.floor(SCREED_Z_TOP - fullTop));
            }
            const byFlooring = Math.floor(FLOORING_Z_TOP - fullTop);
            const byScreed = Math.floor(SCREED_Z_TOP - barrelTop);
            const onConcrete = Math.round(CONCRETE_Z_TOP + D * 0.5);
            return Math.min(z, Math.min(byFlooring, Math.max(onConcrete, byScreed)));
        }

        if (z >= LOWER_CONCRETE_Z_BOT - 50 && z <= 450) {
            if (isFloorMouthFit) {
                return Math.min(z, Math.floor(LOWER_SCREED_Z_TOP - fullTop));
            }
            const byFlooring = Math.floor(LOWER_FLOORING_Z_TOP - fullTop);
            const byScreed = Math.floor(LOWER_SCREED_Z_TOP - barrelTop);
            const onConcrete = Math.round(LOWER_CONCRETE_Z_TOP + D * 0.5);
            return Math.min(z, Math.min(byFlooring, Math.max(onConcrete, byScreed)));
        }

        return z;
    }

    /**
     * Flexible duct: corner points [x, y, z, bend radius] from p1 to p2. When an end has been moved, its first corner
     * moves along, so the duct still leaves the connection straight. Returns null for anything that is not a valid path.
     */
    function normalizeFlexPath(raw, p1, p2) {
        if (!Array.isArray(raw) || raw.length < 3 || raw.length > 60) return null;
        const path = raw.map(p => (Array.isArray(p) ? [0, 1, 2, 3].map(k => Number(p[k] || 0)) : null));
        if (path.some(p => !p || p.some(v => !Number.isFinite(v) || Math.abs(v) > 1e6))) return null;
        const last = path.length - 1;
        [[0, 1, p1], [last, last - 1, p2]].forEach(([end, next, pt]) => {
            const d = [0, 1, 2].map(k => pt[k] - path[end][k]);
            if (path.length > 3) [0, 1, 2].forEach(k => { path[next][k] += d[k]; });
            [0, 1, 2].forEach(k => { path[end][k] = pt[k]; });
        });
        return path.map(p => p.map((v, k) => Math.round((k === 3 ? Math.max(0, v) : v) * 10) / 10));
    }

    /** Smooth centre line of a flexible duct: straight pieces joined by arcs. */
    function flexCurve(seg, onBend) {
        const path = seg.flexPath, out = [path[0].slice(0, 3)], n = path.length;
        const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len3 = (v) => Math.hypot(v[0], v[1], v[2]);
        // Tangent length each bend asks for; where two bends share a short piece, both give way in proportion
        const pieces = [], want = new Array(n).fill(0), share = new Array(n).fill(1);
        for (let i = 1; i < n; i++) {
            const d = sub3(path[i], path[i - 1]), l = len3(d);
            pieces.push({ l, u: d.map(v => v / (l || 1)) });
        }
        const turn = (i) => {
            const u = pieces[i - 1].u, w = pieces[i].u;
            return Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1] + u[2] * w[2])));
        };
        for (let i = 1; i < n - 1; i++) {
            const angle = turn(i);
            if (angle > 0.01 && angle < 3.1) want[i] = (path[i][3] || 0) * Math.tan(angle / 2);
        }
        pieces.forEach((q, i) => {
            const f = want[i] + want[i + 1] > q.l ? q.l / (want[i] + want[i + 1]) : 1;
            share[i] = Math.min(share[i], f);
            share[i + 1] = Math.min(share[i + 1], f);
        });
        for (let i = 1; i < n - 1; i++) {
            const V = path[i], u = pieces[i - 1].u, w = pieces[i].u, angle = turn(i);
            if (pieces[i - 1].l < 1 || pieces[i].l < 1) continue;
            if (angle < 0.01 || angle > 3.1) { out.push(V.slice(0, 3)); continue; }
            const t = want[i] * share[i], r = t / Math.tan(angle / 2);
            if (onBend) onBend(r, angle);
            const bis = sub3(w, u), lbis = len3(bis), h = r / Math.cos(angle / 2);
            const C = [0, 1, 2].map(k => V[k] + bis[k] / lbis * h);
            const A = sub3([0, 1, 2].map(k => V[k] - u[k] * t), C), B = sub3([0, 1, 2].map(k => V[k] + w[k] * t), C);
            const steps = Math.max(1, Math.ceil(angle / 0.2));
            for (let s = 0; s <= steps; s++) {
                const f = s / steps, ka = Math.sin((1 - f) * angle) / Math.sin(angle), kb = Math.sin(f * angle) / Math.sin(angle);
                out.push([0, 1, 2].map(k => C[k] + A[k] * ka + B[k] * kb));
            }
        }
        out.push(path[n - 1].slice(0, 3));
        return out;
    }

    /** Length and tightest bend of a flexible duct (bends under 6° do not count). */
    function flexInfo(seg) {
        let minBendMm = Infinity, lengthMm = 0;
        const c = flexCurve(seg, (r, angle) => { if (angle > 0.105) minBendMm = Math.min(minBendMm, r); });
        for (let i = 1; i < c.length; i++) lengthMm += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1], c[i][2] - c[i - 1][2]);
        return { lengthMm, minBendMm };
    }

    function normalizeSegment(seg, idx, parentSystem) {
        if (!seg || typeof seg !== 'object') return null;
        let p1 = sanitizePoint3D(seg.p1);
        let p2 = sanitizePoint3D(seg.p2);
        if (!p1 || !p2) return null;

        const system = sanitizeSegmentSystem(seg.system, parentSystem);
        const sysSpec = getSystemSpec(system);
        const diameterMm = sanitizeDiameter(seg.diameterMm, system);
        if (system === 'sewage') {
            [p1, p2] = clampSewageSegmentPoints(p1, p2, diameterMm);
        }
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
        if (len < 5) return null;

        const laggingMm = sanitizeLaggingMm(seg.laggingMm, system);
        const kind = ALLOWED_KINDS.includes(seg.kind) ? seg.kind : 'branch';
        const id = sanitizeText(seg.id, 48) || `SEG_${idx + 1}`;
        const label = sanitizeText(seg.label, 140);
        const profile = ALLOWED_PROFILES.includes(seg.profile) ? seg.profile : 'round';
        const out = { id, system, p1, p2, diameterMm, kind, label };
        if (sysSpec.isWater && laggingMm > 0) {
            out.laggingMm = laggingMm;
        }

        if (profile !== 'round') {
            out.profile = profile;
            out.widthMm = clampNum(seg.widthMm, 40, 600, Math.max(diameterMm, 120));
            out.heightMm = clampNum(seg.heightMm, 30, 400, Math.min(diameterMm, 60));
            if (seg.profileAngleDeg !== undefined && seg.profileAngleDeg !== null) {
                const rawA = Number(seg.profileAngleDeg);
                if (Number.isFinite(rawA)) out.profileAngleDeg = Math.round(((rawA % 360) + 360) % 360);
            }
        }
        if (sysSpec.isRecuperation) {
            if (ALLOWED_DUCT_TYPES.includes(seg.ductType)) {
                out.ductType = seg.ductType;
            } else {
                out.ductType = profile !== 'round' ? profile : (diameterMm <= 90 ? 'peflex' : 'spiro');
            }
            if (seg.insulated) {
                out.insulated = true;
            }
            const flexPath = profile === 'round' ? normalizeFlexPath(seg.flexPath, p1, p2) : null;
            if (flexPath) {
                out.flexPath = flexPath;
                if (seg.flexFrom) out.flexFrom = sanitizeText(String(seg.flexFrom), 48);
            }
        }
        if (seg.slotGroupId) {
            out.slotGroupId = sanitizeText(String(seg.slotGroupId), 48);
            out.slotAxis = (seg.slotAxis === 'x' || seg.slotAxis === 'y') ? seg.slotAxis : 'y';
            out.slotPitchMm = clampNum(seg.slotPitchMm, 35, 180, TRIPLE_SLOT_SPEC.pitchMm);
            if (seg.customSlotPitch) {
                out.customSlotPitch = true;
            }
        }
        return out;
    }

    function normalizeFitting(fit, idx, parentSystem) {
        if (!fit || typeof fit !== 'object') return null;
        const pos = sanitizePoint3D(fit.pos);
        if (!pos) return null;
        const rawType = fit.type === 'hp_nibe_s1257' ? 'hp_nibe_s1157' : fit.type;
        const type = ALLOWED_FITTING_TYPES.includes(rawType) ? rawType : 'elbow_45';
        const system = sanitizeSegmentSystem(fit.system, parentSystem);
        const diameterMm = sanitizeDiameter(fit.diameterMm, system);
        const fitSpec = getFittingSpec(type);
        const rawSec = (fit.secondaryDiameterMm !== undefined && fit.secondaryDiameterMm !== null)
            ? sanitizeDiameter(fit.secondaryDiameterMm, system)
            : getDefaultSecondaryDn(diameterMm, system, type);
        const secondaryDiameterMm = fitSpec.hasSecondaryDn ? rawSec : diameterMm;
        const rawYaw = Number(fit.yawDeg);
        const yawDeg = Number.isFinite(rawYaw) ? Math.round((((rawYaw % 360) + 360) % 360) * 10) / 10 : 0;
        const id = sanitizeText(fit.id, 48) || `FIT_${idx + 1}`;
        const label = sanitizeText(fit.label, 140) || `${fitSpec.name} Ø${diameterMm}`;
        if (system === 'sewage') {
            pos[2] = clampSewageFittingZ(pos[2], type, diameterMm, secondaryDiameterMm, Boolean(fit.flip), fit);
        }
        const out = {
            id,
            type,
            system,
            diameterMm,
            secondaryDiameterMm,
            pos,
            yawDeg,
            flip: Boolean(fit.flip),
            label
        };

        // Inline parts mounted on an upright pipe: local +X (flow axis) points up or down
        if (UPRIGHT_FITTING_TYPES.has(type) && (fit.mountAxis === 'up' || fit.mountAxis === 'down')) {
            out.mountAxis = fit.mountAxis;
        }
        if (type === 'recup_split_90' && (fit.branchAxis === 'up' || fit.branchAxis === 'down')) {
            out.branchAxis = fit.branchAxis;
        }

        // Recuperation Equipment & Duct Fitting Parametric Config
        if (type === 'recup_manifold') {
            out.branchCount = clampNum(fit.branchCount, 2, 16, 8);
            out.branchDn = (Number(fit.branchDn) === 90) ? 90 : 75;
            out.inletStyle = ['end', 'side', 'top'].includes(fit.inletStyle) ? fit.inletStyle : 'end';
            out.boxRows = (Number(fit.boxRows) === 2) ? 2 : 1;
        } else if (type === 'recup_unit') {
            const devModel = getRecuperatorModel(fit.deviceModelId);
            if (devModel) {
                out.deviceModelId = devModel.id;
                out.unitWidthMm = devModel.widthMm;
                out.unitDepthMm = devModel.depthMm;
                out.unitHeightMm = devModel.heightMm;
                out.diameterMm = devModel.primarySpigotDn;
                out.unitPortLayout = devModel.unitPortLayout || 'top';
            } else {
                out.unitWidthMm = clampNum(fit.unitWidthMm, 500, 1250, 720);
                out.unitDepthMm = clampNum(fit.unitDepthMm, 320, 850, 560);
                out.unitHeightMm = clampNum(fit.unitHeightMm, 550, 1300, 840);
                out.unitPortLayout = (fit.unitPortLayout === 'top_bottom') ? 'top_bottom' : 'top';
            }
        } else if (type === 'hp_nibe_s1157') {
            out.diameterMm = 28;
            out.unitWidthMm = 600;
            out.unitDepthMm = 620;
            out.unitHeightMm = 1500;
            out.deviceModelId = 'nibe_s1157_13';
        } else if (type === 'hp_tank_bast9030') {
            out.diameterMm = 25;
            out.unitWidthMm = 673;
            out.unitDepthMm = 780;
            out.unitHeightMm = 1655;
            out.deviceModelId = 'biawar_bast_9030_1fedc';
        } else if (type === 'hp_buffer_ukv100') {
            out.diameterMm = 25;
            out.unitWidthMm = 450;
            out.unitDepthMm = 475;
            out.unitHeightMm = 1012;
            out.deviceModelId = 'nibe_ukv_100';
        } else if (type === 'ws_ecowater_400_boost') {
            out.diameterMm = 25;
            out.unitWidthMm = 355;
            out.unitDepthMm = 610;
            out.unitHeightMm = 1140;
            out.deviceModelId = 'ecowater_evolution_400_boost';
        } else if (type === 'recup_silencer_h' || type === 'recup_silencer_v') {
            out.silencerLengthMm = clampNum(fit.silencerLengthMm, 400, 1200, 600);
        } else if (type === 'recup_anemostat_3' || (type === 'recup_anemostat_2' && ['ceiling', 'floor'].includes(fit.mount))) {
            out.mount = fit.mount === 'floor' ? 'floor' : 'ceiling';
            out.dropMm = Math.round(clampNum(fit.dropMm, 40, 1500, out.mount === 'floor' ? 200 : 40));
        } else if (type === 'recup_anemostat_1' || type === 'recup_anemostat_2' || type === 'recup_wall_diffuser') {
            out.branchDn = (Number(fit.branchDn) === 90) ? 90 : 75;
        } else if (type === 'recup_oval_round' || type === 'recup_flat_elbow_90' || type === 'recup_flat_elbow_v') {
            out.profile = (fit.profile === 'rect') ? 'rect' : 'oval';
            out.widthMm = clampNum(fit.widthMm, 60, 400, 117);
            out.heightMm = clampNum(fit.heightMm, 40, 220, 52);
        } else if (type === 'water_shutoff_valve') {
            out.valveVertical = Boolean(fit.valveVertical);
            out.valveClosed = Boolean(fit.valveClosed);
            out.valveHandleSide = (fit.valveHandleSide === 'side') ? 'side' : 'top';
            if (fit.hostSegmentId) {
                out.hostSegmentId = sanitizeText(fit.hostSegmentId, 64);
            }
        }
        return out;
    }

    function repositionSlotGroupOnSegments(hostSegments, slotGroupId, newPitchMm, allPipesOpt, markCustom) {
        const grpSegs = (hostSegments || []).filter(s => s && s.slotGroupId === slotGroupId);
        if (grpSegs.length < 2) return false;
        const axis = grpSegs[0].slotAxis === 'x' ? 'x' : 'y';
        const axisIdx = axis === 'x' ? 0 : 1;
        const perpIdx = axis === 'x' ? 1 : 0;
        const sorted = grpSegs.slice().sort((a, b) => a.p1[axisIdx] - b.p1[axisIdx]);
        const midCoord = Math.round(0.5 * (sorted[0].p1[axisIdx] + sorted[sorted.length - 1].p1[axisIdx]));
        const targetPitch = Math.round(clampNum(newPitchMm, 50, 180, TRIPLE_SLOT_SPEC.pitchMm || 90));
        const halfCount = (sorted.length - 1) * 0.5;
        const shifts = [];

        sorted.forEach((seg, idx) => {
            const oldX = seg.p1[0], oldY = seg.p1[1];
            const zA = seg.p1[2], zB = seg.p2[2];
            const nextAxisCoord = Math.round(midCoord + (idx - halfCount) * targetPitch);
            const dx = axisIdx === 0 ? (nextAxisCoord - oldX) : 0;
            const dy = axisIdx === 1 ? (nextAxisCoord - oldY) : 0;
            seg.p1[0] += dx; seg.p1[1] += dy;
            seg.p2[0] += dx; seg.p2[1] += dy;
            seg.slotPitchMm = targetPitch;
            if (markCustom) seg.customSlotPitch = true;
            if (dx !== 0 || dy !== 0) {
                shifts.push({ system: seg.system, oldX, oldY, zA, zB, dx, dy });
            }
        });

        // Keep any connected same-system horizontal branches cleanly attached to the re-spaced vertical drop pipes
        if (shifts.length > 0) {
            const pipePool = Array.isArray(allPipesOpt) && allPipesOpt.length > 0
                ? allPipesOpt
                : [{ segments: hostSegments }];
            pipePool.forEach(pObj => {
                (pObj && Array.isArray(pObj.segments) ? pObj.segments : []).forEach(other => {
                    if (!other || other.slotGroupId === slotGroupId) return;
                    const isHorizPerp = Math.abs(other.p1[axisIdx] - other.p2[axisIdx]) < 4 && Math.abs(other.p1[perpIdx] - other.p2[perpIdx]) >= 20;
                    shifts.forEach(sh => {
                        if (other.system !== sh.system) return;
                        const matchP1 = Math.hypot(other.p1[0] - sh.oldX, other.p1[1] - sh.oldY) <= 3 &&
                            (Math.abs(other.p1[2] - sh.zA) <= 5 || Math.abs(other.p1[2] - sh.zB) <= 5);
                        const matchP2 = Math.hypot(other.p2[0] - sh.oldX, other.p2[1] - sh.oldY) <= 3 &&
                            (Math.abs(other.p2[2] - sh.zA) <= 5 || Math.abs(other.p2[2] - sh.zB) <= 5);
                        if (matchP1 || matchP2) {
                            if (isHorizPerp) {
                                other.p1[0] += sh.dx; other.p1[1] += sh.dy;
                                other.p2[0] += sh.dx; other.p2[1] += sh.dy;
                            } else {
                                if (matchP1) { other.p1[0] += sh.dx; other.p1[1] += sh.dy; }
                                if (matchP2) { other.p2[0] += sh.dx; other.p2[1] += sh.dy; }
                            }
                        }
                    });
                });
            });
        }
        return true;
    }

    function normalizePipeItem(item) {
        if (!item || typeof item !== 'object') return null;
        const id = sanitizeText(item.id, 64);
        if (!id) return null;
        const pipeSystem = ALLOWED_PIPE_SYSTEMS.includes(item.system) ? item.system : 'sewage';
        const fallbackSegSys = pipeSystem === 'water_bundle'
            ? 'cold_water'
            : (pipeSystem === 'recuperation' ? 'recup_supply' : pipeSystem);
        const rawSegs = Array.isArray(item.segments) ? item.segments : [];
        const segments = rawSegs.map((s, i) => normalizeSegment(s, i, fallbackSegSys)).filter(Boolean);
        // Auto-upgrade legacy narrow 3-pipe slots (old default 60/80 mm pitch) to generous 90+ mm spacing while keeping branches attached!
        const legacySlotIds = new Set();
        segments.forEach(s => {
            if (s.slotGroupId && !s.customSlotPitch) {
                legacySlotIds.add(s.slotGroupId);
            }
        });
        legacySlotIds.forEach(gid => {
            const grp = segments.filter(s => s.slotGroupId === gid);
            if (grp.length >= 2) {
                const axisIdx = grp[0].slotAxis === 'x' ? 0 : 1;
                const coords = grp.map(s => s.p1[axisIdx]).sort((a, b) => a - b);
                const actualGeomPitch = (coords[coords.length - 1] - coords[0]) / (coords.length - 1);
                const maxOuter = Math.max(...grp.map(s => getSegmentOuterDiameterMm(s)));
                const targetP = Math.max(TRIPLE_SLOT_SPEC.pitchMm || 90, Math.ceil((maxOuter + (TRIPLE_SLOT_SPEC.minGapMm || 40)) / 5) * 5);
                const curP = Math.min(actualGeomPitch, ...grp.map(s => Number(s.slotPitchMm) || actualGeomPitch));
                if (curP < targetP - 0.5) {
                    repositionSlotGroupOnSegments(segments, gid, targetP, null, false);
                }
            }
        });
        const rawFits = Array.isArray(item.fittings) ? item.fittings : [];
        const fittings = rawFits.map((f, i) => normalizeFitting(f, i, fallbackSegSys)).filter(Boolean);
        if (segments.length === 0 && fittings.length === 0) return null;

        const floor = ALLOWED_FLOORS.includes(item.floor) ? item.floor : 'first';
        const firstSys = (segments[0] && segments[0].system) || (fittings[0] && fittings[0].system) || fallbackSegSys;
        const primarySpec = getSystemSpec(firstSys);
        const out = {
            id,
            name: sanitizeText(item.name, 120) || id,
            system: pipeSystem,
            roomId: sanitizeText(item.roomId, 32) || '1.02',
            floor,
            material: pipeSystem === 'water_bundle'
                ? 'pex_ppr_water'
                : (pipeSystem === 'recuperation' ? 'hvac_recuperation' : primarySpec.materialId),
            colorHex: primarySpec.colorHex,
            segments
        };
        if (fittings.length > 0) {
            out.fittings = fittings;
        }
        return out;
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

    function sanitizeVersionName(raw, fallback) {
        const clean = String(raw === undefined || raw === null ? '' : raw)
            .replace(/[\r\n\t\x00-\x1f]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 60);
        return clean || (fallback || 'Default Setup');
    }

    function normalizeVersionRecord(raw, idx) {
        if (!raw || typeof raw !== 'object') return null;
        const idRaw = typeof raw.id === 'string'
            ? raw.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)
            : '';
        const id = idRaw || `VER_${(idx || 0) + 1}`;
        const nowIso = new Date().toISOString();
        const rawPipes = Array.isArray(raw.pipes) ? raw.pipes : [];
        const pipes = rawPipes.map(normalizePipeItem).filter(Boolean);
        return {
            id,
            name: sanitizeVersionName(raw.name, `Setup ${(idx || 0) + 1}`),
            isActive: Boolean(raw.isActive),
            createdAt: (typeof raw.createdAt === 'string' && raw.createdAt.length <= 40) ? raw.createdAt : nowIso,
            updatedAt: (typeof raw.updatedAt === 'string' && raw.updatedAt.length <= 40) ? raw.updatedAt : nowIso,
            pipes
        };
    }

    PersistenceService.registerType(VERSIONS_ENTITY_TYPE, {
        collectionKind: 'list',
        defaults: [],
        filePath: 'data/pipe-versions.json',
        normalizeItem: normalizeVersionRecord,
        metadata: {
            isDefaultSeed: false,
            entityType: VERSIONS_ENTITY_TYPE
        }
    });

    // One-time browser localStorage cleanup: remove legacy sewage pipes/fittings so users start
    // clean under the updated floor-insulation & screed-top Z limits, while preserving all water
    // and recuperation runs/equipment and never touching newly drawn sewage pipes afterwards.
    function stripSewageFromPipeList(list) {
        if (!Array.isArray(list)) return { pipes: [], changed: false };
        let changed = false;
        const next = [];
        list.forEach(pipe => {
            if (!pipe || typeof pipe !== 'object') return;
            const fallbackSys = pipe.system === 'water_bundle'
                ? 'cold_water'
                : (pipe.system === 'recuperation' ? 'recup_supply' : (pipe.system || 'sewage'));
            const origSegs = Array.isArray(pipe.segments) ? pipe.segments : [];
            const origFits = Array.isArray(pipe.fittings) ? pipe.fittings : [];
            const keptSegs = origSegs.filter(s => sanitizeSegmentSystem(s && s.system, fallbackSys) !== 'sewage');
            const keptFits = origFits.filter(f => sanitizeSegmentSystem(f && f.system, fallbackSys) !== 'sewage');
            if (keptSegs.length !== origSegs.length || keptFits.length !== origFits.length) {
                changed = true;
            }
            if (keptSegs.length === 0 && keptFits.length === 0) {
                if (pipe.system === 'sewage' || origSegs.length > 0 || origFits.length > 0) {
                    changed = true;
                }
                return;
            }
            const copy = { ...pipe, segments: keptSegs };
            if (keptFits.length > 0) copy.fittings = keptFits;
            else delete copy.fittings;
            if (copy.system === 'sewage') {
                const firstSys = (keptSegs[0] && keptSegs[0].system) || (keptFits[0] && keptFits[0].system) || 'cold_water';
                copy.system = firstSys;
                changed = true;
            }
            next.push(copy);
        });
        return { pipes: next, changed };
    }

    (function runClearSewageMigrationOnce() {
        const MIGRATION_KEY = 'jetski_pipe_migration_clear_sewage_v1';
        try {
            if (typeof window === 'undefined' || !window.localStorage) return;
            if (PersistenceService.getAdapterName() !== 'localStorage') return;
            if (window.localStorage.getItem(MIGRATION_KEY) === '1') return;

            const curPipes = PersistenceService.getAll(ENTITY_TYPE);
            const cleanedPipes = stripSewageFromPipeList(curPipes);
            if (cleanedPipes.changed) {
                PersistenceService.saveAll(ENTITY_TYPE, cleanedPipes.pipes);
            }

            const curVersions = PersistenceService.getAll(VERSIONS_ENTITY_TYPE);
            if (Array.isArray(curVersions) && curVersions.length > 0) {
                let anyVerChanged = false;
                const nextVersions = curVersions.map(ver => {
                    const res = stripSewageFromPipeList(ver && ver.pipes);
                    if (res.changed) {
                        anyVerChanged = true;
                        return { ...ver, pipes: res.pipes };
                    }
                    return ver;
                });
                if (anyVerChanged) {
                    PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, nextVersions);
                }
            }

            window.localStorage.setItem(MIGRATION_KEY, '1');
        } catch (err) {
            // Non-fatal in restricted storage environments
        }
    }());

    // One-time activation of the upper-bathroom water & sewage design (data/pipes.js) for browsers that already hold
    // saved pipes: existing MEP setups stay untouched and selectable, the design becomes a new active setup.
    // The owner's own water riser and sewage drops through the slab are kept as drawn; the design only connects to them.
    // Also carried over: sewage, recuperation, equipment, and water pipes below the upper slab.
    (function activateUpperWaterDesignOnce() {
        const MIGRATION_KEY = 'jetski_pipe_migration_upper_water_v4';
        const DESIGN_VERSION_ID = 'VER_upper_water_v4';
        const EQUIPMENT_TYPES = ['hp_nibe_s1157', 'hp_tank_bast9030', 'hp_buffer_ukv100', 'ws_ecowater_400_boost'];
        const V1_VALVES = ['V_MAIN_C', 'V_MAIN_H', 'V_MAIN_R'];
        const isWater = (sys) => Boolean(getSystemSpec(sys).isWater);

        // Replace the seed water riser and sewage drops by the saved ones (position and size exactly as drawn by the
        // owner) and connect the design to them. Returns the adopted segments so they are not carried over twice.
        function adoptFixedPipes(design, previous) {
            const all = previous.flatMap(p => p.segments || []);
            const seeds = design.flatMap(p => p.segments).filter(g => /^(W_RISER|S_DROP)_/.test(g.id));
            const find = (seed) => all
                .filter(g => g.system === seed.system && Math.hypot(g.p1[0] - g.p2[0], g.p1[1] - g.p2[1]) < 1 &&
                    Math.min(g.p1[2], g.p2[2]) < CONCRETE_Z_BOT && Math.max(g.p1[2], g.p2[2]) > CONCRETE_Z_TOP)
                .map(g => ({ g, d: Math.hypot(g.p1[0] - seed.p1[0], g.p1[1] - seed.p1[1]) }))
                .filter(c => c.d <= (seed.system === 'sewage' ? 40 : 5))
                .sort((a, b) => a.d - b.d).map(c => c.g)[0];
            const saved = seeds.map(find);
            const riserComplete = seeds.every((seed, i) => seed.system === 'sewage' || saved[i]);
            const adopted = [];
            seeds.forEach((seed, i) => {
                const own = saved[i];
                if (!own || (seed.system !== 'sewage' && !riserComplete)) return;
                const copy = { ...own, p1: own.p1.slice(), p2: own.p2.slice() };
                const topPt = copy.p1[2] >= copy.p2[2] ? copy.p1 : copy.p2;
                // Sewage enters at a set height, so a lower drop end is extended up to it; x and y never change.
                const joinZ = seed.system === 'sewage' ? seed.p1[2] : topPt[2];
                if (topPt[2] < joinZ) topPt[2] = joinZ;
                const from = seed.p1.slice();
                design.forEach(p => {
                    p.segments = p.segments.map(g => (g === seed ? copy : g));
                    p.segments.forEach(g => [g.p1, g.p2].forEach(pt => {
                        if (g !== copy && g.system === seed.system && pt.every((v, k) => v === from[k])) {
                            pt.splice(0, 3, topPt[0], topPt[1], joinZ);
                        }
                    }));
                });
                adopted.push(own);
            });
            return adopted;
        }

        try {
            if (typeof window === 'undefined' || !window.localStorage) return;
            if (PersistenceService.getAdapterName() !== 'localStorage') return;
            if (window.localStorage.getItem(MIGRATION_KEY) === '1') return;

            const hasSavedPipes = PersistenceService.getAdapter().readRaw(ENTITY_TYPE) !== null;
            const versions = PersistenceService.getAll(VERSIONS_ENTITY_TYPE) || [];
            if (hasSavedPipes || versions.length > 0) {
                const activeVersion = versions.find(v => v.isActive) || versions[0] || null;
                const previous = hasSavedPipes ? PersistenceService.getAll(ENTITY_TYPE) : activeVersion.pipes;
                const nowIso = new Date().toISOString();
                if (activeVersion) {
                    activeVersion.pipes = previous;
                } else {
                    versions.push({ id: 'VER_default', name: 'Default Setup', createdAt: nowIso, updatedAt: nowIso, pipes: previous });
                }

                const design = PersistenceService.getDefaults(ENTITY_TYPE);
                const adopted = adoptFixedPipes(design, previous);
                const designIds = design.map(p => p.id);
                const carried = previous.map(p => ({
                    ...p,
                    id: designIds.includes(p.id) ? `${p.id}_KEPT` : p.id,
                    segments: (p.segments || []).filter(g => !adopted.includes(g) && (!isWater(g.system) || Math.max(g.p1[2], g.p2[2]) <= CONCRETE_Z_BOT)),
                    fittings: (p.fittings || []).filter(f => EQUIPMENT_TYPES.includes(f.type) || !isWater(f.system) ||
                        (f.pos[2] <= CONCRETE_Z_BOT && !V1_VALVES.includes(f.id)))
                })).filter(p => p.segments.length > 0 || p.fittings.length > 0);

                const nextPipes = design.concat(carried);
                const nextVersions = versions.filter(v => v.id !== DESIGN_VERSION_ID).map(v => ({ ...v, isActive: false }));
                nextVersions.push({
                    id: DESIGN_VERSION_ID,
                    name: 'Upper bathrooms — water + sewage v4',
                    isActive: true,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                    pipes: nextPipes
                });
                PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, nextVersions);
                PersistenceService.saveAll(ENTITY_TYPE, nextPipes);
            }
            window.localStorage.setItem(MIGRATION_KEY, '1');
        } catch (err) {
            console.warn('PipeStore: could not activate the upper-bathroom water & sewage design');
        }
    }());

    // One-time correction inside setups that already hold the design above: the 1.03 bath mixer pipes rise on the
    // 1.03 side of FW_3 instead of passing through the wall and back. Only untouched pipes are moved.
    (function straightenKidsBathMixerOnce() {
        const MIGRATION_KEY = 'jetski_pipe_migration_kids_bath_mixer_v1';
        const NEW_X = { 13036: 13178, 13185: 13200 };
        try {
            if (typeof window === 'undefined' || !window.localStorage) return;
            if (PersistenceService.getAdapterName() !== 'localStorage') return;
            if (window.localStorage.getItem(MIGRATION_KEY) === '1') return;
            const fix = (pipes) => {
                let changed = false;
                (pipes || []).forEach(p => (p.segments || []).forEach(g => {
                    if (!/^B_[HC]_TUB_[1-5]$/.test(g.id)) return;
                    [g.p1, g.p2].forEach(pt => {
                        if (NEW_X[pt[0]] && (pt[1] === 3967 || pt[1] === 4117)) {
                            pt[0] = NEW_X[pt[0]];
                            changed = true;
                        }
                    });
                }));
                return changed;
            };
            if (PersistenceService.getAdapter().readRaw(ENTITY_TYPE) !== null) {
                const pipes = PersistenceService.getAll(ENTITY_TYPE);
                if (fix(pipes)) PersistenceService.saveAll(ENTITY_TYPE, pipes);
            }
            const versions = PersistenceService.getAll(VERSIONS_ENTITY_TYPE) || [];
            if (versions.map(v => fix(v.pipes)).some(Boolean)) {
                PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, versions);
            }
            window.localStorage.setItem(MIGRATION_KEY, '1');
        } catch (err) {
            console.warn('PipeStore: could not correct the 1.03 bath mixer pipes');
        }
    }());

    // One-time addition to setups that hold the design above: the Ø110 stack from sewage drop B down through the
    // ground-floor slab, placed exactly under the drop as the owner drew it.
    (function addSewageStackBOnce() {
        const MIGRATION_KEY = 'jetski_pipe_migration_sewage_stack_b_v1';
        const STACK_ID = 'PIPE_SEWAGE_STACK_B';
        try {
            if (typeof window === 'undefined' || !window.localStorage) return;
            if (PersistenceService.getAdapterName() !== 'localStorage') return;
            if (window.localStorage.getItem(MIGRATION_KEY) === '1') return;
            const seed = PersistenceService.getDefaults(ENTITY_TYPE).find(p => p.id === STACK_ID);
            const withStack = (pipes) => {
                if (!Array.isArray(pipes) || !pipes.some(p => p.id === 'PIPE_SEWAGE_UP_B')) return null;
                const [x, y] = seed.segments[0].p1;
                const drop = pipes.filter(p => p.id !== STACK_ID).flatMap(p => p.segments || []).find(g => g.system === 'sewage' &&
                    Math.hypot(g.p1[0] - g.p2[0], g.p1[1] - g.p2[1]) < 1 && Math.hypot(g.p1[0] - x, g.p1[1] - y) <= 40 &&
                    Math.min(g.p1[2], g.p2[2]) < CONCRETE_Z_BOT && Math.max(g.p1[2], g.p2[2]) > CONCRETE_Z_TOP);
                if (!drop) return null;
                const bottom = drop.p1[2] <= drop.p2[2] ? drop.p1 : drop.p2;
                const stack = JSON.parse(JSON.stringify(seed));
                stack.segments.forEach(g => [g.p1, g.p2].forEach(pt => { pt[0] = bottom[0]; pt[1] = bottom[1]; }));
                stack.segments[0].p1[2] = bottom[2];
                return pipes.filter(p => p.id !== STACK_ID).concat([stack]);
            };
            if (PersistenceService.getAdapter().readRaw(ENTITY_TYPE) !== null) {
                const next = withStack(PersistenceService.getAll(ENTITY_TYPE));
                if (next) PersistenceService.saveAll(ENTITY_TYPE, next);
            }
            const versions = PersistenceService.getAll(VERSIONS_ENTITY_TYPE) || [];
            let changed = false;
            versions.forEach(v => {
                const next = withStack(v.pipes);
                if (next) { v.pipes = next; changed = true; }
            });
            if (changed) PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, versions);
            window.localStorage.setItem(MIGRATION_KEY, '1');
        } catch (err) {
            console.warn('PipeStore: could not add sewage stack B');
        }
    }());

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
        const isVertical = horizLenMm < 15 && Math.abs(dz) >= 15;
        const isNonCircular = (seg.profile === 'oval' || seg.profile === 'rect');
        const isoPad = seg.insulated ? 22 : 0;
        const laggingPad = sanitizeLaggingMm(seg.laggingMm, seg.system);
        const vertHalfMm = isVertical
            ? 0
            : (isNonCircular
                ? ((seg.heightMm || seg.diameterMm) * 0.5 + isoPad)
                : (seg.diameterMm * 0.5 + isoPad + laggingPad));
        const zCenterMin = Math.min(seg.p1[2], seg.p2[2]);
        const zCenterMax = Math.max(seg.p1[2], seg.p2[2]);
        const zOuterMin = zCenterMin - vertHalfMm;
        const zOuterMax = zCenterMax + vertHalfMm;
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

        // Layer occupancy status for first-floor, ceiling, wall, and ground runs
        let layerStatus = 'ground_zone';
        let layerBadge = 'Ground / Sub-slab Zone';
        let layerSeverity = 'info'; // 'ok' | 'warn' | 'danger' | 'penetration' | 'info'

        if (penetratesUpperConcrete) {
            layerStatus = 'concrete_penetration';
            layerBadge = `Floor Penetration (through 20 cm Concrete +2.96..+3.16 m)`;
            layerSeverity = 'penetration';
        } else if (isVertical && seg.system === 'sewage' && zCenterMin >= CONCRETE_Z_TOP - 5 && zCenterMax <= SCREED_Z_TOP + 1) {
            layerStatus = 'sewage_floor_stub_upper';
            layerBadge = `Vertical Sewage Floor Stub (stops at +${(zCenterMax / 1000).toFixed(2)} m, max screed top +3.31 m)`;
            layerSeverity = 'ok';
        } else if (isVertical && seg.system === 'sewage' && zCenterMin >= LOWER_CONCRETE_Z_TOP - 5 && zCenterMax <= LOWER_SCREED_Z_TOP + 1) {
            layerStatus = 'sewage_floor_stub_lower';
            layerBadge = `Lower Vertical Sewage Stub (stops at ${(zCenterMax / 1000).toFixed(2)} m, max screed top -0.02 m)`;
            layerSeverity = 'ok';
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
        } else if (zCenterMin >= 5700 && zOuterMax <= UPPER_CEILING_Z + 15) {
            const ceilGap = Math.max(0, Math.round(UPPER_CEILING_Z - zOuterMax));
            layerStatus = 'upper_ceiling_void';
            layerBadge = `Upper Ceiling Zone (+5.85..+6.30 m, ${ceilGap} mm below roof slab)`;
            layerSeverity = 'ok';
        } else if (zOuterMin >= FLOORING_Z_TOP - 1) {
            layerStatus = isVertical ? 'wall_riser_upper' : 'above_first_floor';
            layerBadge = isVertical
                ? `First Floor Vertical Wall Riser (+${(zCenterMin / 1000).toFixed(2)}..+${(zCenterMax / 1000).toFixed(2)} m)`
                : `Wall-Mounted / Chased Run (+${(zCenterMin / 1000).toFixed(2)} m)`;
            layerSeverity = 'info';
        } else if (zCenterMin < CONCRETE_Z_BOT && zOuterMax <= CONCRETE_Z_BOT + 5 && zCenterMax >= 2450) {
            layerStatus = 'below_concrete_soffit';
            layerBadge = `Ground Ceiling Void (+2.50..+2.96 m under concrete soffit)`;
            layerSeverity = 'ok';
        } else if (isVertical && zCenterMin >= LOWER_CONCRETE_Z_TOP - 10 && zCenterMax <= CONCRETE_Z_BOT + 10) {
            layerStatus = 'wall_riser_ground';
            layerBadge = `Ground Floor Vertical Wall Riser (${(zCenterMin / 1000).toFixed(2)}..+${(zCenterMax / 1000).toFixed(2)} m)`;
            layerSeverity = 'info';
        } else if (zOuterMin >= LOWER_CONCRETE_Z_TOP - 1 && zOuterMax <= LOWER_INSULATION_Z_TOP + 1) {
            layerStatus = 'inside_lower_insulation';
            layerBadge = `Fits inside 13 cm Lower Insulation (-0.22..-0.09 m on Concrete)`;
            layerSeverity = 'ok';
        } else if (zOuterMin >= LOWER_CONCRETE_Z_TOP - 1 && zOuterMax <= LOWER_SCREED_Z_TOP + 1) {
            const screedCoverMm = Math.round(LOWER_SCREED_Z_TOP - zOuterMax);
            layerStatus = 'inside_lower_screed';
            layerBadge = `Enters 7 cm Lower Screed (${screedCoverMm} mm cover left below flooring)`;
            layerSeverity = screedCoverMm < 20 ? 'warn' : 'ok';
        } else if (zOuterMin >= LOWER_CONCRETE_Z_TOP - 1 && zOuterMax <= LOWER_FLOORING_Z_TOP + 1) {
            layerStatus = 'breaches_lower_flooring';
            layerBadge = `Enters 2 cm Lower Flooring Layer (-0.02..±0.00 m)`;
            layerSeverity = 'danger';
        } else if (zCenterMin >= LOWER_CONCRETE_Z_BOT - 1 && zCenterMax <= LOWER_CONCRETE_Z_TOP + 1) {
            layerStatus = 'inside_lower_concrete';
            layerBadge = `Inside 20 cm Lower Concrete Slab (-0.42..-0.22 m)`;
            layerSeverity = 'warn';
        } else if (zCenterMax < LOWER_CONCRETE_Z_BOT) {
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
     * Build a yaw-rotated 3D rectangular prism from a local box { x0, x1, y0, y1, z0, z1 }.
     * Used for HRV central units, distribution manifold boxes, plenum boxes, wall diffusers, and grilles.
     */
    function buildOrientedBoxPart(id, name, role, localBox, pos, yawDeg, colorRgb, wireColorRgba) {
        const rad = ((Number(yawDeg) || 0) * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const px = pos[0], py = pos[1], pz = pos[2];

        function xf(lx, ly, lz) {
            return [
                Math.round((px + lx * c - ly * s) * 10) / 10,
                Math.round((py + lx * s + ly * c) * 10) / 10,
                Math.round((pz + lz) * 10) / 10
            ];
        }
        function xfN(nx, ny, nz) {
            return normalizeVec3([nx * c - ny * s, nx * s + ny * c, nz]);
        }

        const { x0, x1, y0, y1, z0, z1 } = localBox;
        const b0 = xf(x0, y0, z0), b1 = xf(x1, y0, z0), b2 = xf(x1, y1, z0), b3 = xf(x0, y1, z0);
        const t0 = xf(x0, y0, z1), t1 = xf(x1, y0, z1), t2 = xf(x1, y1, z1), t3 = xf(x0, y1, z1);
        const allPts = [b0, b1, b2, b3, t0, t1, t2, t3];
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
        allPts.forEach(p => {
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1];
            if (p[1] > maxY) maxY = p[1];
            if (p[2] < minZ) minZ = p[2];
            if (p[2] > maxZ) maxZ = p[2];
        });

        const faces3D = [
            { normal: [0, 0, 1], loop3D: [t0, t1, t2, t3], noWireframe: true },
            { normal: [0, 0, -1], loop3D: [b3, b2, b1, b0], noWireframe: true },
            { normal: xfN(0, -1, 0), loop3D: [b0, b1, t1, t0], noWireframe: true },
            { normal: xfN(0, 1, 0), loop3D: [b2, b3, t3, t2], noWireframe: true },
            { normal: xfN(-1, 0, 0), loop3D: [b3, b0, t0, t3], noWireframe: true },
            { normal: xfN(1, 0, 0), loop3D: [b1, b2, t2, t1], noWireframe: true }
        ];

        return {
            id, name, role,
            colorRgb: colorRgb || [0.76, 0.80, 0.86],
            wireColorRgba: wireColorRgba || [0.45, 0.82, 0.96, 0.85],
            x0: Math.round(minX), x1: Math.round(maxX),
            y0: Math.round(minY), y1: Math.round(maxY),
            z0: Math.round(minZ), z1: Math.round(maxZ),
            faces3D,
            wireframeLines3D: [
                [t0, t1, t2, t3, t0],
                [b0, b1, b2, b3, b0],
                [b0, t0], [b1, t1], [b2, t2], [b3, t3]
            ]
        };
    }

    /**
     * Generate 2D cross-section loop points & outward normals for 'oval' (flat stadium) or 'rect' ducts.
     * Local U = horizontal width (widthMm), Local V = vertical height/thickness (heightMm).
     */
    function buildDuctProfileLoop(profile, widthMm, heightMm) {
        const hw = Math.max(12, widthMm * 0.5);
        const hh = Math.max(10, heightMm * 0.5);
        const pts = [];
        if (profile === 'rect') {
            return [
                { u: -hw, v: -hh, nu: 0, nv: -1 },
                { u: hw, v: -hh, nu: 0, nv: -1 },
                { u: hw, v: hh, nu: 0, nv: 1 },
                { u: -hw, v: hh, nu: 0, nv: 1 }
            ];
        }
        // Stadium / Flat Oval: flat top & bottom with semicircular left & right caps
        const rCap = Math.min(hh, hw);
        const straightHalf = Math.max(0, hw - rCap);
        const capSegs = 6;
        // Right semicircle (-PI/2 .. +PI/2)
        for (let i = 0; i <= capSegs; i++) {
            const ang = -Math.PI * 0.5 + (i / capSegs) * Math.PI;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            pts.push({ u: straightHalf + rCap * ca, v: rCap * sa, nu: ca, nv: sa });
        }
        // Left semicircle (+PI/2 .. +3*PI/2)
        for (let i = 0; i <= capSegs; i++) {
            const ang = Math.PI * 0.5 + (i / capSegs) * Math.PI;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            pts.push({ u: -straightHalf + rCap * ca, v: rCap * sa, nu: ca, nv: sa });
        }
        return pts;
    }

    /**
     * Build a straight 3D Oval or Rectangular ventilation duct segment between p1 and p2.
     * Horizontal runs keep widthMm horizontal and heightMm vertical (flat profile).
     * Vertical runs orient widthMm along profileAngleDeg so ducts hug flat against walls.
     */
    function buildProfileSegmentPart(id, name, role, p1, p2, profile, widthMm, heightMm, colorRgb, profileAngleDeg, includeCaps) {
        const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = p2[2] - p1[2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1) return null;
        const axis = [dx / len, dy / len, dz / len];

        let uVec, vVec;
        if (Math.abs(axis[2]) > 0.92) {
            const rad = ((Number(profileAngleDeg) || 0) * Math.PI) / 180;
            uVec = [Math.cos(rad), Math.sin(rad), 0];
            vVec = normalizeVec3(cross3(axis, uVec));
        } else {
            uVec = normalizeVec3(cross3([0, 0, 1], axis));
            vVec = normalizeVec3(cross3(axis, uVec));
        }

        const loop = buildDuctProfileLoop(profile, widthMm, heightMm);
        const n = loop.length;
        const ring1 = [], ring2 = [], norms = [];
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;

        for (let i = 0; i < n; i++) {
            const lp = loop[i];
            const ox = uVec[0] * lp.u + vVec[0] * lp.v;
            const oy = uVec[1] * lp.u + vVec[1] * lp.v;
            const oz = uVec[2] * lp.u + vVec[2] * lp.v;
            const a = [Math.round((p1[0] + ox) * 10) / 10, Math.round((p1[1] + oy) * 10) / 10, Math.round((p1[2] + oz) * 10) / 10];
            const b = [Math.round((p2[0] + ox) * 10) / 10, Math.round((p2[1] + oy) * 10) / 10, Math.round((p2[2] + oz) * 10) / 10];
            ring1.push(a);
            ring2.push(b);
            norms.push(normalizeVec3([
                uVec[0] * lp.nu + vVec[0] * lp.nv,
                uVec[1] * lp.nu + vVec[1] * lp.nv,
                uVec[2] * lp.nu + vVec[2] * lp.nv
            ]));
            [a, b].forEach(pt => {
                if (pt[0] < x0) x0 = pt[0]; if (pt[0] > x1) x1 = pt[0];
                if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1];
                if (pt[2] < z0) z0 = pt[2]; if (pt[2] > z1) z1 = pt[2];
            });
        }

        const faces3D = [];
        const isRect = (profile === 'rect');
        for (let i = 0; i < n; i++) {
            const next = (i + 1) % n;
            const edge = [ring1[next][0] - ring1[i][0], ring1[next][1] - ring1[i][1], ring1[next][2] - ring1[i][2]];
            const fn = isRect
                ? normalizeVec3(cross3(edge, axis))
                : normalizeVec3([norms[i][0] + norms[next][0], norms[i][1] + norms[next][1], norms[i][2] + norms[next][2]]);
            const face = {
                normal: fn,
                loop3D: [ring1[i], ring1[next], ring2[next], ring2[i]],
                noWireframe: true
            };
            if (!isRect) {
                face.vertexNormals3D = [norms[i], norms[next], norms[next], norms[i]];
            }
            faces3D.push(face);
        }

        if (includeCaps !== false) {
            faces3D.push({ normal: [-axis[0], -axis[1], -axis[2]], loop3D: ring1.slice().reverse(), noWireframe: true });
            faces3D.push({ normal: axis, loop3D: ring2.slice(), noWireframe: true });
        }

        return {
            id, name, role, colorRgb,
            wireColorRgba: [0.40, 0.85, 0.96, 0.85],
            x0: Math.round(x0), x1: Math.round(x1),
            y0: Math.round(y0), y1: Math.round(y1),
            z0: Math.round(z0), z1: Math.round(z1),
            faces3D,
            wireframeLines3D: []
        };
    }

    /**
     * Sweep an Oval or Rectangular cross-section along a 3D curve (for flat/oval 90° horizontal & vertical bends).
     */
    function buildProfileSweptPart(id, name, role, points3D, profile, widthMm, heightMm, colorRgb, includeCaps) {
        if (!Array.isArray(points3D) || points3D.length < 2) return null;
        const pts = [];
        for (let i = 0; i < points3D.length; i++) {
            const p = points3D[i];
            if (pts.length > 0) {
                const prev = pts[pts.length - 1];
                if (Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) < 0.8) continue;
            }
            pts.push(p);
        }
        const nPts = pts.length;
        if (nPts < 2) return null;

        const loop = buildDuctProfileLoop(profile || 'oval', widthMm, heightMm);
        const nSides = loop.length;
        const tangents = [];
        for (let k = 0; k < nPts; k++) {
            if (k === 0) tangents.push(normalizeVec3([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]));
            else if (k === nPts - 1) tangents.push(normalizeVec3([pts[nPts - 1][0] - pts[nPts - 2][0], pts[nPts - 1][1] - pts[nPts - 2][1], pts[nPts - 1][2] - pts[nPts - 2][2]]));
            else {
                const tIn = normalizeVec3([pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]]);
                const tOut = normalizeVec3([pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1], pts[k + 1][2] - pts[k][2]]);
                const sum = [tIn[0] + tOut[0], tIn[1] + tOut[1], tIn[2] + tOut[2]];
                tangents.push(Math.hypot(sum[0], sum[1], sum[2]) > 1e-4 ? normalizeVec3(sum) : tOut);
            }
        }

        const t0 = tangents[0];
        const ref0 = Math.abs(t0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        let curU = normalizeVec3(cross3(ref0, t0));
        let curV = normalizeVec3(cross3(t0, curU));

        const rings = [];
        const ringNorms = [];
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;

        for (let k = 0; k < nPts; k++) {
            const tk = tangents[k];
            if (k > 0) {
                const dotUT = curU[0] * tk[0] + curU[1] * tk[1] + curU[2] * tk[2];
                const projU = [curU[0] - dotUT * tk[0], curU[1] - dotUT * tk[1], curU[2] - dotUT * tk[2]];
                if (Math.hypot(projU[0], projU[1], projU[2]) > 1e-4) {
                    curU = normalizeVec3(projU);
                    curV = normalizeVec3(cross3(tk, curU));
                } else {
                    curU = normalizeVec3(cross3(curV, tk));
                    curV = normalizeVec3(cross3(tk, curU));
                }
            }
            const center = pts[k];
            const ring = [], rNorms = [];
            for (let i = 0; i < nSides; i++) {
                const lp = loop[i];
                const pt = [
                    Math.round((center[0] + curU[0] * lp.u + curV[0] * lp.v) * 10) / 10,
                    Math.round((center[1] + curU[1] * lp.u + curV[1] * lp.v) * 10) / 10,
                    Math.round((center[2] + curU[2] * lp.u + curV[2] * lp.v) * 10) / 10
                ];
                ring.push(pt);
                rNorms.push(normalizeVec3([
                    curU[0] * lp.nu + curV[0] * lp.nv,
                    curU[1] * lp.nu + curV[1] * lp.nv,
                    curU[2] * lp.nu + curV[2] * lp.nv
                ]));
                if (pt[0] < x0) x0 = pt[0]; if (pt[0] > x1) x1 = pt[0];
                if (pt[1] < y0) y0 = pt[1]; if (pt[1] > y1) y1 = pt[1];
                if (pt[2] < z0) z0 = pt[2]; if (pt[2] > z1) z1 = pt[2];
            }
            rings.push(ring);
            ringNorms.push(rNorms);
        }

        const faces3D = [];
        for (let k = 0; k < nPts - 1; k++) {
            const rA = rings[k], rB = rings[k + 1];
            const nA = ringNorms[k], nB = ringNorms[k + 1];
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
        if (includeCaps !== false) {
            faces3D.push({ normal: [-tangents[0][0], -tangents[0][1], -tangents[0][2]], loop3D: rings[0].slice().reverse(), noWireframe: true });
            faces3D.push({ normal: tangents[nPts - 1], loop3D: rings[nPts - 1].slice(), noWireframe: true });
        }

        return {
            id, name, role, colorRgb,
            wireColorRgba: [0.40, 0.85, 0.96, 0.85],
            x0: Math.round(x0), x1: Math.round(x1),
            y0: Math.round(y0), y1: Math.round(y1),
            z0: Math.round(z0), z1: Math.round(z1),
            faces3D,
            wireframeLines3D: []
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
     * Generalized twist-free parallel-transport 3D swept tube generator.
     * Supports any 3D curve orientation (horizontal XY elbows, vertical XZ/YZ elbows, P-traps, U-bends)
     * as well as varying per-point radii (for smooth tapered eccentric reducers).
     */
    function buildSweptTubePart(id, name, role, points3D, radiiOrRadius, colorRgb, sides, includeCaps) {
        if (!Array.isArray(points3D) || points3D.length < 2) return null;
        const isArrR = Array.isArray(radiiOrRadius);
        const baseR = isArrR ? Number(radiiOrRadius[0]) : Number(radiiOrRadius);
        if (!Number.isFinite(baseR) || baseR < 1) return null;

        // Deduplicate near-identical consecutive points so tangents stay clean
        const pts = [];
        const radii = [];
        for (let i = 0; i < points3D.length; i++) {
            const p = points3D[i];
            const r = isArrR ? Math.max(1, Number(radiiOrRadius[i]) || baseR) : baseR;
            if (pts.length > 0) {
                const prev = pts[pts.length - 1];
                if (Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) < 0.8) continue;
            }
            pts.push(p);
            radii.push(r);
        }
        const nPts = pts.length;
        if (nPts < 2) return null;

        const nSides = sides || 14;
        const tangents = [];
        for (let k = 0; k < nPts; k++) {
            if (k === 0) {
                tangents.push(normalizeVec3([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]]));
            } else if (k === nPts - 1) {
                tangents.push(normalizeVec3([pts[nPts - 1][0] - pts[nPts - 2][0], pts[nPts - 1][1] - pts[nPts - 2][1], pts[nPts - 1][2] - pts[nPts - 2][2]]));
            } else {
                const tIn = normalizeVec3([pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]]);
                const tOut = normalizeVec3([pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1], pts[k + 1][2] - pts[k][2]]);
                const sum = [tIn[0] + tOut[0], tIn[1] + tOut[1], tIn[2] + tOut[2]];
                tangents.push(Math.hypot(sum[0], sum[1], sum[2]) > 1e-4 ? normalizeVec3(sum) : tOut);
            }
        }

        // Initial orthonormal frame (T0, N0, B0) with B0 = T0 x N0
        const t0 = tangents[0];
        const ref0 = Math.abs(t0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        let curB = normalizeVec3(cross3(t0, ref0));
        let curN = normalizeVec3(cross3(curB, t0));

        const rings = [];
        const ringNormals = [];
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;

        for (let k = 0; k < nPts; k++) {
            const tk = tangents[k];
            if (k > 0) {
                const dotNT = curN[0] * tk[0] + curN[1] * tk[1] + curN[2] * tk[2];
                const projN = [curN[0] - dotNT * tk[0], curN[1] - dotNT * tk[1], curN[2] - dotNT * tk[2]];
                if (Math.hypot(projN[0], projN[1], projN[2]) > 1e-4) {
                    curN = normalizeVec3(projN);
                    curB = normalizeVec3(cross3(tk, curN));
                } else {
                    curN = normalizeVec3(cross3(curB, tk));
                    curB = normalizeVec3(cross3(tk, curN));
                }
            }

            const center = pts[k];
            const rk = radii[k];
            const ring = [];
            const rNorms = [];
            for (let i = 0; i < nSides; i++) {
                const ang = (i / nSides) * Math.PI * 2;
                const ca = Math.cos(ang);
                const sa = Math.sin(ang);
                const nx = curN[0] * ca + curB[0] * sa;
                const ny = curN[1] * ca + curB[1] * sa;
                const nz = curN[2] * ca + curB[2] * sa;
                const pt = [
                    Math.round((center[0] + nx * rk) * 10) / 10,
                    Math.round((center[1] + ny * rk) * 10) / 10,
                    Math.round((center[2] + nz * rk) * 10) / 10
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

        if (includeCaps !== false) {
            const startAxis = tangents[0];
            const endAxis = tangents[nPts - 1];
            faces3D.push({ normal: [-startAxis[0], -startAxis[1], -startAxis[2]], loop3D: rings[0].slice().reverse(), noWireframe: true });
            faces3D.push({ normal: endAxis, loop3D: rings[nPts - 1].slice(), noWireframe: true });
        }

        return {
            id, name, role, colorRgb,
            wireColorRgba: [0.76, 0.25, 0.05, 0.85],
            x0: Math.round(x0), x1: Math.round(x1),
            y0: Math.round(y0), y1: Math.round(y1),
            z0: Math.round(z0), z1: Math.round(z1),
            faces3D,
            wireframeLines3D: []
        };
    }

    /**
     * Parametric local 3D geometry & exact connection ports for all hydraulic elbows, fittings,
     * and Recuperation MVHR equipment (HRV wall unit, 1→N manifold box, silencers, diffusers, flat bends).
     * Local convention:
     * - Standard inline/elbow fittings: inlet arrives from -X moving along +X; anchor vertex at [0,0,0].
     * - Wall-mounted equipment (HRV unit, wall diffuser, exterior grille): back sits at -Y against wall,
     *   front faces +Y into room/outside (so yawDeg = atan2(ny, nx)*180/PI - 90 aligns +Y with wall normal!).
     */
    function computeFittingLocalGeom(type, diameterMm, secondaryDnMm, flip, fitOpts) {
        const D = Math.max(12, Number(diameterMm) || 110);
        const D2 = Math.max(12, Number(secondaryDnMm) || D);
        const opts = fitOpts || {};
        const s = flip ? -1 : 1;
        const stub = Math.round(Math.max(D * 0.44, 16));
        const branches = [];
        const boxes = [];
        const ports = [];
        const sockets = [];
        const caps = [];
        let isVertical = false;
        let mountDepthHalfMm = Math.round(D * 0.5);

        function pushHorizElbow(angleDeg, radiusMult) {
            const theta = angleDeg * Math.PI / 180;
            const Rb = Math.max(D * radiusMult, angleDeg >= 90 ? 24 : 26);
            const T = Rb * Math.tan(theta * 0.5);
            const steps = Math.max(6, Math.round(angleDeg / 7.5));
            const pts = [[-(T + stub), 0, 0]];
            for (let k = 0; k <= steps; k++) {
                const phi = (k / steps) * theta;
                pts.push([-T + Rb * Math.sin(phi), s * Rb * (1 - Math.cos(phi)), 0]);
            }
            const outDir = [Math.cos(theta), s * Math.sin(theta), 0];
            const endArc = pts[pts.length - 1];
            const outPt = [endArc[0] + outDir[0] * stub, endArc[1] + outDir[1] * stub, 0];
            pts.push(outPt);
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet', pt: [-(T + stub), 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: outPt, dir: outDir, dn: D }
            );
            sockets.push(
                { pt: [-(T + stub), 0, 0], dir: [1, 0, 0], dn: D },
                { pt: outPt, dir: [-outDir[0], -outDir[1], 0], dn: D }
            );
        }

        function pushVertElbow(angleDeg, dirZ) {
            isVertical = true;
            const theta = angleDeg * Math.PI / 180;
            const Rb = Math.max(D * 0.96, 25);
            const T = Rb * Math.tan(theta * 0.5);
            const steps = Math.max(6, Math.round(angleDeg / 7.5));
            const pts = [[-(T + stub), 0, 0]];
            for (let k = 0; k <= steps; k++) {
                const phi = (k / steps) * theta;
                pts.push([-T + Rb * Math.sin(phi), 0, dirZ * Rb * (1 - Math.cos(phi))]);
            }
            const outDir = [Math.cos(theta), 0, dirZ * Math.sin(theta)];
            const endArc = pts[pts.length - 1];
            const outPt = [endArc[0] + outDir[0] * stub, 0, endArc[2] + outDir[2] * stub];
            pts.push(outPt);
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet', pt: [-(T + stub), 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: outPt, dir: outDir, dn: D }
            );
            sockets.push(
                { pt: [-(T + stub), 0, 0], dir: [1, 0, 0], dn: D },
                { pt: outPt, dir: [-outDir[0], 0, -outDir[2]], dn: D }
            );
        }

        if (type === 'hp_nibe_s1157' || type === 'hp_nibe_s1257') {
            // NIBE S1157-13 (13 kW) Ground-Source R290 Inverter Heat Pump (W=600, D=620, H=1500 mm, floor-anchored z=0..1500)
            isVertical = true;
            const hpModel = getHeatPumpModel('nibe_s1157_13');
            const W = hpModel ? hpModel.widthMm : 600;
            const Du = hpModel ? hpModel.depthMm : 620;
            const H = hpModel ? hpModel.heightMm : 1500;
            mountDepthHalfMm = Math.round(Du * 0.5 + 16);

            // 1. Four adjustable dark-charcoal leveling feet (z = 0..26 mm)
            [
                [-W * 0.5 + 55, -Du * 0.5 + 55],
                [W * 0.5 - 55, -Du * 0.5 + 55],
                [-W * 0.5 + 55, Du * 0.5 - 65],
                [W * 0.5 - 55, Du * 0.5 - 65]
            ].forEach(([fx, fy]) => {
                branches.push({
                    pts: [[fx, fy, 0], [fx, fy, 26]],
                    dn: 44,
                    sides: 12,
                    colorRgb: [0.16, 0.19, 0.24],
                    colorHex: '#334155',
                    isEquipDetail: true
                });
            });

            // 2. Recessed matte-graphite lower plinth skirt (z = 26..96 mm)
            boxes.push({
                x0: -W * 0.5 + 10, x1: W * 0.5 - 10, y0: -Du * 0.5 + 12, y1: Du * 0.5 - 18, z0: 26, z1: 96,
                colorRgb: [0.16, 0.19, 0.24], wireColorRgba: [0.35, 0.42, 0.50, 0.75],
                fillHex: '#1e293b', strokeHex: '#475569', label: 'NIBE Plinth'
            });

            // 3. Main Scandinavian satin pearl-white insulated steel cabinet (z = 96..1490 mm)
            boxes.push({
                x0: -W * 0.5, x1: W * 0.5, y0: -Du * 0.5, y1: Du * 0.5 - 16, z0: 96, z1: H - 10,
                colorRgb: [0.92, 0.94, 0.96], wireColorRgba: [0.58, 0.68, 0.78, 0.85],
                fillHex: '#e2e8f0', strokeHex: '#f97316', label: 'NIBE S1157-13 Cabinet', isMainBody: true
            });

            // 4. Sculpted NIBE S-Series two-tone front facia (Lower brushed silver-grey + reveal + Upper pearl white)
            boxes.push({
                x0: -W * 0.5 + 6, x1: W * 0.5 - 6, y0: Du * 0.5 - 16, y1: Du * 0.5, z0: 104, z1: 825,
                colorRgb: [0.74, 0.78, 0.83], wireColorRgba: [0.46, 0.54, 0.64, 0.65],
                fillHex: '#cbd5e1', strokeHex: '#64748b', label: 'Lower Service Door'
            });
            boxes.push({
                x0: -W * 0.5 + 4, x1: W * 0.5 - 4, y0: Du * 0.5 - 18, y1: Du * 0.5 - 4, z0: 825, z1: 840,
                colorRgb: [0.14, 0.17, 0.22], wireColorRgba: [0.25, 0.30, 0.36, 0.7],
                fillHex: '#0f172a', strokeHex: '#334155', label: 'Reveal Groove'
            });
            boxes.push({
                x0: -W * 0.5 + 6, x1: W * 0.5 - 6, y0: Du * 0.5 - 16, y1: Du * 0.5, z0: 840, z1: H - 14,
                colorRgb: [0.96, 0.97, 0.99], wireColorRgba: [0.68, 0.76, 0.86, 0.70],
                fillHex: '#f8fafc', strokeHex: '#94a3b8', label: 'Upper Front Facia'
            });

            // 5. Recessed black-glass display bezel + glowing S-Series touchscreen + status LED bar + NIBE accent badge
            boxes.push({
                x0: -120, x1: 120, y0: Du * 0.5, y1: Du * 0.5 + 6, z0: 1120, z1: 1285,
                colorRgb: [0.08, 0.10, 0.14], wireColorRgba: [0.30, 0.38, 0.48, 0.85],
                fillHex: '#0f172a', strokeHex: '#475569', label: 'Display Bezel'
            });
            boxes.push({
                x0: -98, x1: 98, y0: Du * 0.5 + 6, y1: Du * 0.5 + 10, z0: 1152, z1: 1260,
                colorRgb: [0.08, 0.66, 0.94], wireColorRgba: [0.45, 0.88, 1.0, 0.95],
                fillHex: '#0ea5e9', strokeHex: '#7dd3fc', label: 'S-Series Touchscreen'
            });
            boxes.push({
                x0: -70, x1: 70, y0: Du * 0.5 + 6, y1: Du * 0.5 + 11, z0: 1130, z1: 1140,
                colorRgb: [0.14, 0.88, 0.64], wireColorRgba: [0.45, 0.96, 0.80, 0.95],
                fillHex: '#10b981', strokeHex: '#6ee7b7', label: 'Status LED Bar'
            });
            boxes.push({
                x0: -38, x1: 38, y0: Du * 0.5, y1: Du * 0.5 + 5, z0: 1365, z1: 1392,
                colorRgb: [0.92, 0.28, 0.10], wireColorRgba: [0.98, 0.55, 0.32, 0.90],
                fillHex: '#ea580c', strokeHex: '#fdba74', label: 'NIBE Emblem'
            });

            // 6. Matte-anthracite top connection deck trim (z = 1490..1502 mm)
            boxes.push({
                x0: -W * 0.5 + 8, x1: W * 0.5 - 8, y0: -Du * 0.5 + 8, y1: Du * 0.5 - 24, z0: H - 10, z1: H + 2,
                colorRgb: [0.22, 0.26, 0.32], wireColorRgba: [0.48, 0.56, 0.66, 0.80],
                fillHex: '#334155', strokeHex: '#64748b', label: 'Top Pipe Deck'
            });

            // 7. All 5 Official NIBE S1157-13 Top Pipe Connections (XL1, XL6, XL9, XL7, XL2 — all Ø28 mm, live snap ports!)
            const nibePorts = (hpModel && Array.isArray(hpModel.ports)) ? hpModel.ports : [];
            const stubH = 83;
            nibePorts.forEach(sp => {
                const spSpec = getSystemSpec(sp.system);
                const xLocal = s * (W * 0.5 - sp.xFromLeftMm);
                const yLocal = -Du * 0.5 + sp.yFromBackMm;
                const pStart = [Math.round(xLocal), Math.round(yLocal), H - 4];
                const pEnd = [Math.round(xLocal), Math.round(yLocal), H + stubH];
                branches.push({
                    pts: [pStart, pEnd],
                    dn: sp.dn,
                    sides: 14,
                    system: sp.system,
                    colorRgb: sp.colorRgb || spSpec.colorRgb,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                ports.push({
                    id: sp.id,
                    pt: pEnd,
                    dir: [0, 0, 1],
                    dn: sp.dn,
                    system: sp.system,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                sockets.push({
                    pt: pEnd,
                    dir: [0, 0, -1],
                    dn: sp.dn,
                    system: sp.system
                });
            });
        } else if (type === 'hp_tank_bast9030') {
            // NIBE-BIAWAR BA-ST 9030-1FEDC — 300 L Heat-Pump Tank (Ø673 × H1655 mm, depth A=780 mm, 3.85 m² coil, floor-anchored z=0..1655)
            isVertical = true;
            const tkModel = getHeatPumpModel('biawar_bast_9030_1fedc');
            const outerD = tkModel ? tkModel.diameterMm : 673;
            const R = outerD * 0.5;
            const feetH = (tkModel && tkModel.feetHeightMm) ? tkModel.feetHeightMm : 21;
            const H = tkModel ? tkModel.heightMm : 1655;
            const stubLen = 63; // Rear stub (+63) + cylinder (673) + front flange (+44) = 780 mm official overall depth A!
            mountDepthHalfMm = Math.round(R + stubLen + 8);

            // 1. Three adjustable dark-charcoal leveling feet (z = 0..21 mm, +15/-0 mm range)
            [0, 120, 240].forEach(deg => {
                const radF = (deg + 30) * Math.PI / 180;
                const fx = Math.round(Math.cos(radF) * (R - 95));
                const fy = Math.round(Math.sin(radF) * (R - 95));
                branches.push({
                    pts: [[fx, fy, 0], [fx, fy, feetH]],
                    dn: 48,
                    sides: 12,
                    colorRgb: [0.16, 0.19, 0.24],
                    colorHex: '#334155',
                    isEquipDetail: true
                });
            });

            // 2. Molded dark-anthracite lower trim ring (z = 21..82 mm, Ø681 mm)
            branches.push({
                pts: [[0, 0, feetH], [0, 0, 82]],
                dn: outerD + 8,
                sides: 28,
                colorRgb: [0.20, 0.24, 0.30],
                colorHex: '#334155',
                isTankBody: true
            });

            // 3. Main insulated brushed silver-grey removable polystyrene tank jacket (z = 82..1585 mm, exact Ø673 mm!)
            branches.push({
                pts: [[0, 0, 82], [0, 0, H - 70]],
                dn: outerD,
                sides: 28,
                colorRgb: [0.80, 0.84, 0.89],
                colorHex: '#94a3b8',
                isTankBody: true,
                isMainTank: true
            });

            // 4. Signature NIBE-BIAWAR slate-blue upper trim collar (z = 1435..1495 mm)
            branches.push({
                pts: [[0, 0, 1435], [0, 0, 1495]],
                dn: outerD + 6,
                sides: 28,
                colorRgb: [0.14, 0.36, 0.58],
                colorHex: '#0284c7',
                isTankBody: true
            });

            // 5. Molded dark-anthracite beveled top dome cover (z = 1585..1655 mm)
            branches.push({
                pts: [
                    [0, 0, H - 70],
                    [0, 0, H - 35],
                    [0, 0, H - 14],
                    [0, 0, H]
                ],
                radii: [R + 4, R + 2, R - 18, R - 110],
                dn: outerD + 8,
                sides: 28,
                colorRgb: [0.22, 0.26, 0.32],
                colorHex: '#334155',
                isTankBody: true
            });

            // 6. Centered top insulated magnesium anode port cap (G 1", z = 1652..1686 mm)
            branches.push({
                pts: [[0, 0, H - 3], [0, 0, H + 31]],
                dn: 42,
                sides: 14,
                colorRgb: [0.82, 0.64, 0.24],
                colorHex: '#d97706',
                isEquipDetail: true
            });

            // 7. Authentic Front-Face Features (+Y room-facing side, Table 5 & 6)
            // 7a. B: Inspection Opening (Ø120 mm / Ø192 mm bolted flange) + integrated G 1½" electric heater sleeve @ C = 315 mm
            branches.push({
                pts: [[0, R - 10, 315], [0, R + 32, 315]],
                dn: 192,
                sides: 18,
                colorRgb: [0.22, 0.27, 0.34],
                colorHex: '#1e293b',
                isEquipDetail: true
            });
            branches.push({
                pts: [[0, R + 32, 315], [0, R + 44, 315]],
                dn: 54,
                sides: 14,
                colorRgb: [0.78, 0.60, 0.22],
                colorHex: '#d97706',
                isEquipDetail: true
            });

            // 7b. A: Analog Dial Thermometer Gauge (Ø10 pocket / Ø74 mm bezel + white dial @ D = 1,325 mm)
            branches.push({
                pts: [[0, R - 4, 1325], [0, R + 22, 1325]],
                dn: 74,
                sides: 16,
                colorRgb: [0.14, 0.18, 0.24],
                colorHex: '#0f172a',
                isEquipDetail: true
            });
            branches.push({
                pts: [[0, R + 22, 1325], [0, R + 27, 1325]],
                dn: 56,
                sides: 16,
                colorRgb: [0.95, 0.97, 0.99],
                colorHex: '#f8fafc',
                isEquipDetail: true
            });

            // 8. Rear Temperature Sensor Pockets (G @ 507 mm, F @ 905 mm — Ø16 GW sleeves for NIBE BT6/BT7 probes)
            const portDirY = -1; // Back spine (-Y), rotatable freely with T (45°/15°)
            const sensorPockets = (tkModel && Array.isArray(tkModel.sensorPockets)) ? tkModel.sensorPockets : [];
            sensorPockets.forEach(sp => {
                branches.push({
                    pts: [[0, Math.round(portDirY * (R - 6)), sp.zMm], [0, Math.round(portDirY * (R + 36)), sp.zMm]],
                    dn: 28,
                    sides: 12,
                    colorRgb: [0.76, 0.60, 0.24],
                    colorHex: '#eab308',
                    isEquipDetail: true
                });
            });

            // 9. All 5 Official DTR Rear Hydraulic Pipe Connections (I, H, E, D, C — heights 167, 255, 1025, 1205, 1398 mm!)
            const tkPorts = (tkModel && Array.isArray(tkModel.ports)) ? tkModel.ports : [];
            tkPorts.forEach(sp => {
                const spSpec = getSystemSpec(sp.system);
                const pStart = [0, Math.round(portDirY * (R - 10)), sp.zMm];
                const pEnd = [0, Math.round(portDirY * (R + stubLen)), sp.zMm];
                branches.push({
                    pts: [pStart, pEnd],
                    dn: sp.dn,
                    sides: 14,
                    system: sp.system,
                    colorRgb: sp.colorRgb || spSpec.colorRgb,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                ports.push({
                    id: sp.id,
                    pt: pEnd,
                    dir: [0, portDirY, 0],
                    dn: sp.dn,
                    system: sp.system,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                sockets.push({
                    pt: pEnd,
                    dir: [0, -portDirY, 0],
                    dn: sp.dn,
                    system: sp.system
                });
            });
        } else if (type === 'hp_buffer_ukv100') {
            // NIBE UKV 100 (088207) — 100 L Wall-Mounted Insulated Buffer Tank (Ø450 × H1012 mm, centered vertically on wall height z=-506..+506)
            isVertical = true;
            const ukvModel = getHeatPumpModel('nibe_ukv_100');
            const outerD = ukvModel ? ukvModel.diameterMm : 450;
            const R = outerD * 0.5;
            const wallGap = (ukvModel && ukvModel.wallOffsetMm) ? ukvModel.wallOffsetMm : 25;
            const bodyH = (ukvModel && ukvModel.bodyHeightMm) ? ukvModel.bodyHeightMm : 962;
            const totalH = ukvModel ? ukvModel.heightMm : 1012;
            const halfBody = bodyH * 0.5; // 481 mm
            const halfTot = totalH * 0.5; // 506 mm
            mountDepthHalfMm = Math.round(R + wallGap); // 250 mm -> cylinder back sits 25 mm off wall on brackets!

            // 1. Dual heavy-duty rear steel wall-mounting brackets (-Y face hugging the wall cleanly!)
            [-130, 130].forEach(bz => {
                boxes.push({
                    x0: -145, x1: 145, y0: -R - wallGap, y1: -R + 14, z0: bz - 22, z1: bz + 22,
                    colorRgb: [0.22, 0.26, 0.32], wireColorRgba: [0.48, 0.56, 0.66, 0.80],
                    fillHex: '#334155', strokeHex: '#64748b', label: 'Wall Mounting Bracket'
                });
            });

            // 2. Molded matte-anthracite lower end cap (z = -481..-445 mm)
            branches.push({
                pts: [[0, 0, -halfBody], [0, 0, -halfBody + 36]],
                dn: outerD + 6,
                sides: 28,
                colorRgb: [0.20, 0.24, 0.30],
                colorHex: '#334155',
                isTankBody: true
            });

            // 3. Main satin pearl-white insulated metal cylindrical body (z = -445..+445 mm, exact Ø450 mm!)
            branches.push({
                pts: [[0, 0, -halfBody + 36], [0, 0, halfBody - 36]],
                dn: outerD,
                sides: 28,
                colorRgb: [0.93, 0.95, 0.97],
                colorHex: '#e2e8f0',
                isTankBody: true,
                isMainTank: true
            });

            // 4. Signature NIBE emerald/teal upper accent collar band (z = +340..+378 mm)
            branches.push({
                pts: [[0, 0, 340], [0, 0, 378]],
                dn: outerD + 5,
                sides: 28,
                colorRgb: [0.06, 0.62, 0.46],
                colorHex: '#10b981',
                isTankBody: true
            });

            // 5. Molded matte-anthracite upper end cap (z = +445..+481 mm)
            branches.push({
                pts: [[0, 0, halfBody - 36], [0, 0, halfBody]],
                dn: outerD + 6,
                sides: 28,
                colorRgb: [0.20, 0.24, 0.30],
                colorHex: '#334155',
                isTankBody: true
            });

            // 6. Front NIBE orange emblem badge (+Y room-facing side) + submersible Ø9.5 sensor pocket
            boxes.push({
                x0: -34, x1: 34, y0: R - 3, y1: R + 5, z0: 255, z1: 280,
                colorRgb: [0.92, 0.28, 0.10], wireColorRgba: [0.98, 0.55, 0.32, 0.90],
                fillHex: '#ea580c', strokeHex: '#fdba74', label: 'NIBE Emblem'
            });
            branches.push({
                pts: [[0, R - 4, -180], [0, R + 24, -180]],
                dn: 22,
                sides: 12,
                colorRgb: [0.78, 0.62, 0.22],
                colorHex: '#eab308',
                isEquipDetail: true
            });

            // 7. All 4 Official G 1" Hydraulic Connections (XL8 & XL1 Top +Z; XL9 & XL2 Bottom -Z)
            const ukvPorts = (ukvModel && Array.isArray(ukvModel.ports)) ? ukvModel.ports : [];
            ukvPorts.forEach(sp => {
                const spSpec = getSystemSpec(sp.system);
                const isTop = sp.position === 'top';
                const xLocal = Math.round(s * (sp.xOffsetMm || 0));
                const zBase = isTop ? (halfBody - 6) : (-halfBody + 6);
                const zTip = isTop ? halfTot : -halfTot;
                const pStart = [xLocal, 0, zBase];
                const pEnd = [xLocal, 0, zTip];
                const dirZ = isTop ? 1 : -1;
                branches.push({
                    pts: [pStart, pEnd],
                    dn: sp.dn,
                    sides: 14,
                    system: sp.system,
                    colorRgb: sp.colorRgb || spSpec.colorRgb,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                ports.push({
                    id: sp.id,
                    pt: pEnd,
                    dir: [0, 0, dirZ],
                    dn: sp.dn,
                    system: sp.system,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                sockets.push({
                    pt: pEnd,
                    dir: [0, 0, -dirZ],
                    dn: sp.dn,
                    system: sp.system
                });
            });
        } else if (type === 'ws_ecowater_400_boost') {
            // EcoWater eVOLUTION 400 Boost — Compact Smart Wi-Fi Water Softener (355×510×1140 mm + 100 mm rear 1" SDV bypass = 610 mm)
            isVertical = true;
            const wsModel = getWaterSoftenerModel(opts.deviceModelId || 'ecowater_evolution_400_boost');
            const W = wsModel ? wsModel.widthMm : 355;
            const D = wsModel ? wsModel.depthMm : 510;
            const H = wsModel ? wsModel.heightMm : 1140;
            const saltH = (wsModel && wsModel.saltTankHeightMm) ? wsModel.saltTankHeightMm : 870;
            const bypassD = (wsModel && wsModel.bypassDepthMm) ? wsModel.bypassDepthMm : 100;
            const halfW = W * 0.5; // 177.5 mm
            const halfD = D * 0.5; // 255 mm
            mountDepthHalfMm = Math.round(halfD + bypassD); // 355 mm so rear 1" SDV bypass hugs wall cleanly

            // 1. Molded matte-charcoal base plinth skirt (z = 0..42 mm)
            boxes.push({
                x0: -halfW + 6, x1: halfW - 6, y0: -halfD + 6, y1: halfD - 6, z0: 0, z1: 42,
                colorRgb: [0.15, 0.17, 0.21], wireColorRgba: [0.36, 0.42, 0.50, 0.85],
                fillHex: '#1e293b', strokeHex: '#475569', label: 'Base Plinth'
            });

            // 2. Main satin pearl-grey sculpted brine & resin cabinet (z = 42..870 mm, exact 355×510 mm!)
            boxes.push({
                x0: -halfW, x1: halfW, y0: -halfD, y1: halfD, z0: 42, z1: saltH,
                colorRgb: [0.86, 0.89, 0.92], wireColorRgba: [0.58, 0.66, 0.76, 0.82],
                fillHex: '#cbd5e1', strokeHex: '#38bdf8', label: 'EcoWater eVOLUTION 400 Boost', isMainBody: true
            });

            // 3. Recessed anthracite vertical front design groove + EcoWater badge accent (+Y front face)
            boxes.push({
                x0: -18, x1: 18, y0: halfD - 2, y1: halfD + 4, z0: 56, z1: saltH - 22,
                colorRgb: [0.18, 0.22, 0.28], wireColorRgba: [0.34, 0.42, 0.54, 0.65],
                fillHex: '#334155', strokeHex: '#64748b', label: 'Front Accent Rib'
            });
            boxes.push({
                x0: -56, x1: 56, y0: halfD - 1, y1: halfD + 6, z0: 760, z1: 792,
                colorRgb: [0.06, 0.58, 0.74], wireColorRgba: [0.22, 0.84, 0.96, 0.95],
                fillHex: '#06b6d4', strokeHex: '#67e8f9', label: 'EcoWater Emblem'
            });

            // 4. Upper rear cabinet neck enclosing monospheric 17.6 L resin vessel & valve (z = 870..1015 mm)
            boxes.push({
                x0: -halfW, x1: halfW, y0: -halfD, y1: 12, z0: saltH, z1: 1015,
                colorRgb: [0.83, 0.86, 0.90], wireColorRgba: [0.56, 0.64, 0.74, 0.78],
                fillHex: '#cbd5e1', strokeHex: '#64748b', label: 'Upper Valve Housing'
            });

            // 5. Sloped obsidian-black ABS soft-closing salt-tank lid (2 clean tiers on front y = 12..255 mm, z = 870..985 mm)
            boxes.push({
                x0: -halfW + 3, x1: halfW - 3, y0: 120, y1: halfD + 2, z0: saltH - 4, z1: 924,
                colorRgb: [0.10, 0.12, 0.16], wireColorRgba: [0.36, 0.44, 0.54, 0.80],
                fillHex: '#0f172a', strokeHex: '#475569', label: 'Soft-Close Salt Lid Front'
            });
            boxes.push({
                x0: -halfW + 3, x1: halfW - 3, y0: 12, y1: 145, z0: saltH - 4, z1: 985,
                colorRgb: [0.11, 0.13, 0.17], wireColorRgba: [0.36, 0.44, 0.54, 0.80],
                fillHex: '#0f172a', strokeHex: '#475569', label: 'Soft-Close Salt Lid Rear'
            });
            // Brushed chrome lip handle on front edge of soft-closing lid
            boxes.push({
                x0: -120, x1: 120, y0: halfD - 2, y1: halfD + 7, z0: 874, z1: 892,
                colorRgb: [0.76, 0.80, 0.86], wireColorRgba: [0.92, 0.95, 0.99, 0.90],
                fillHex: '#e2e8f0', strokeHex: '#f8fafc', label: 'Chrome Lid Trim'
            });

            // 6. Iconic obsidian-black ABS top control hood (z = 1015..1140 mm — exact 1,140 mm overall height!)
            boxes.push({
                x0: -halfW + 2, x1: halfW - 2, y0: -halfD + 2, y1: 38, z0: 1015, z1: H,
                colorRgb: [0.09, 0.11, 0.15], wireColorRgba: [0.38, 0.48, 0.60, 0.85],
                fillHex: '#0f172a', strokeHex: '#38bdf8', label: 'ABS Control Hood'
            });

            // 7. High-contrast backlit digital LCD screen + Hydrolink Wi-Fi LED + 4 touch buttons on front of hood
            boxes.push({
                x0: -106, x1: 106, y0: 34, y1: 45, z0: 1036, z1: 1122,
                colorRgb: [0.05, 0.07, 0.11], wireColorRgba: [0.30, 0.42, 0.58, 0.88],
                fillHex: '#020617', strokeHex: '#38bdf8', label: 'Control Panel Bezel'
            });
            boxes.push({
                x0: -78, x1: 58, y0: 41, y1: 49, z0: 1054, z1: 1108,
                colorRgb: [0.10, 0.56, 0.88], wireColorRgba: [0.42, 0.88, 1.0, 0.95],
                fillHex: '#0ea5e9', strokeHex: '#7dd3fc', label: 'Backlit LCD Screen'
            });
            boxes.push({
                x0: 70, x1: 92, y0: 41, y1: 50, z0: 1084, z1: 1104,
                colorRgb: [0.12, 0.84, 0.52], wireColorRgba: [0.45, 0.96, 0.72, 0.95],
                fillHex: '#10b981', strokeHex: '#6ee7b7', label: 'Wi-Fi Hydrolink LED'
            });

            // 8. Rear 1" SDV Bypass Valve block (-Y rear side, z = 942..998 mm) + red bypass shuttle handle
            boxes.push({
                x0: -82, x1: 82, y0: -halfD - 68, y1: -halfD + 4, z0: 942, z1: 998,
                colorRgb: [0.14, 0.17, 0.22], wireColorRgba: [0.44, 0.52, 0.64, 0.88],
                fillHex: '#1e293b', strokeHex: '#94a3b8', label: '1" SDV Bypass Valve'
            });
            boxes.push({
                x0: 82, x1: 106, y0: -halfD - 50, y1: -halfD - 22, z0: 956, z1: 984,
                colorRgb: [0.88, 0.22, 0.18], wireColorRgba: [0.98, 0.52, 0.45, 0.90],
                fillHex: '#ef4444', strokeHex: '#fca5a5', label: 'Bypass Shuttle Handle'
            });

            // 9. All 4 Official Rear Hydraulic Connections (IN 1", OUT 1", DRAIN 1/2", OVFL 1/2")
            const wsPorts = (wsModel && Array.isArray(wsModel.ports)) ? wsModel.ports : [];
            wsPorts.forEach(sp => {
                const spSpec = getSystemSpec(sp.system);
                const xLocal = Math.round(s * (sp.xOffsetMm || 0) * 10) / 10;
                const zPort = Number(sp.zHeightMm) || 970;
                const reach = Number(sp.reachMm) || 100;
                const yBase = -halfD + 8;
                const yTip = -halfD - reach;
                const pStart = [xLocal, yBase, zPort];
                const pEnd = [xLocal, yTip, zPort];
                branches.push({
                    pts: [pStart, pEnd],
                    dn: sp.id === 'IN' || sp.id === 'OUT' ? 25 : 20,
                    sides: 14,
                    system: sp.system,
                    colorRgb: sp.colorRgb || spSpec.colorRgb,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                ports.push({
                    id: sp.id,
                    pt: pEnd,
                    dir: [0, -1, 0],
                    dn: sp.dn,
                    exposedStubMm: (sp.id === 'IN' || sp.id === 'OUT') ? Math.max(20, reach - 68) : Math.max(20, reach),
                    system: sp.system,
                    colorHex: sp.colorHex || spSpec.colorHex
                });
                sockets.push({
                    pt: pEnd,
                    dir: [0, 1, 0],
                    dn: sp.id === 'IN' || sp.id === 'OUT' ? 25 : 20,
                    system: sp.system
                });
            });
        } else if (type === 'recup_unit') {
            // Wall-mounted / Floor Recuperator (MVHR/ERV) Central Unit — supports exact manufacturer models & custom sizing
            isVertical = true;
            const devModel = getRecuperatorModel(opts.deviceModelId);
            const W = devModel ? devModel.widthMm : Math.max(500, Math.min(1250, Number(opts.unitWidthMm) || 720));
            const Du = devModel ? devModel.depthMm : Math.max(320, Math.min(850, Number(opts.unitDepthMm) || 560));
            const H = devModel ? devModel.heightMm : Math.max(550, Math.min(1300, Number(opts.unitHeightMm) || 840));
            const spigotDn = devModel ? devModel.primarySpigotDn : Math.max(125, D);
            const portLayout = devModel ? (devModel.unitPortLayout || 'top') : (opts.unitPortLayout === 'top_bottom' ? 'top_bottom' : 'top');
            const spigotH = devModel ? Math.max(22, Number(devModel.spigotHeightMm) || 40) : 90;
            mountDepthHalfMm = Math.round(Du * 0.5 + 14);

            // Insulated cabinet body
            boxes.push({
                x0: -W * 0.5, x1: W * 0.5, y0: -Du * 0.5, y1: Du * 0.5, z0: -H * 0.5, z1: H * 0.5,
                colorRgb: devModel && devModel.id === 'zehnder_comfoair_q600_erv' ? [0.88, 0.90, 0.93] : [0.83, 0.87, 0.91],
                wireColorRgba: [0.08, 0.76, 0.92, 0.95],
                fillHex: '#cbd5e1',
                strokeHex: devModel ? devModel.accentHex : '#0284c7',
                label: devModel ? devModel.name : 'HRV Cabinet',
                isMainBody: true
            });
            // Heavy-duty rear steel wall-mounting cleat bracket
            boxes.push({
                x0: -W * 0.5 - 16, x1: W * 0.5 + 16, y0: -Du * 0.5 - 14, y1: -Du * 0.5, z0: H * 0.16, z1: H * 0.36,
                colorRgb: [0.24, 0.30, 0.38], wireColorRgba: [0.55, 0.64, 0.74, 0.85],
                fillHex: '#334155', strokeHex: '#64748b', label: 'Wall Cleat'
            });
            // Front service access panel + control screen strip
            boxes.push({
                x0: -W * 0.38, x1: W * 0.38, y0: Du * 0.5, y1: Du * 0.5 + 14, z0: -H * 0.34, z1: H * 0.34,
                colorRgb: [0.16, 0.22, 0.31], wireColorRgba: [0.38, 0.50, 0.66, 0.85],
                fillHex: '#1e293b', strokeHex: '#475569', label: 'Front Panel'
            });
            boxes.push({
                x0: -W * 0.18, x1: W * 0.18, y0: Du * 0.5 + 14, y1: Du * 0.5 + 22, z0: H * 0.14, z1: H * 0.24,
                colorRgb: devModel && devModel.id === 'zehnder_comfoair_q600_erv' ? [0.06, 0.76, 0.52] : [0.06, 0.78, 0.92],
                wireColorRgba: [0.40, 0.92, 1.0, 0.95],
                fillHex: devModel ? devModel.accentHex : '#06b6d4', strokeHex: '#a5f3fc',
                label: devModel ? devModel.shortName : 'HRV Display'
            });

            if (devModel && Array.isArray(devModel.spigots) && devModel.spigots.length > 0) {
                // Exact manufacturer millimeter spigot coordinates (left edge -> X, back wall -> Y)
                devModel.spigots.forEach(sp => {
                    const spSpec = getSystemSpec(sp.system);
                    const xLocal = s * (W * 0.5 - sp.xFromLeftMm);
                    const yLocal = -Du * 0.5 + sp.yFromBackMm;
                    const zBase = H * 0.5;
                    const pStart = [Math.round(xLocal), Math.round(yLocal), Math.round(zBase)];
                    const pEnd = [Math.round(xLocal), Math.round(yLocal), Math.round(zBase + spigotH)];
                    const colRgb = sp.colorRgb || spSpec.colorRgb;
                    const colHex = sp.colorHex || spSpec.colorHex;
                    branches.push({
                        pts: [pStart, pEnd],
                        dn: sp.dn,
                        system: sp.system,
                        colorRgb: colRgb,
                        colorHex: colHex
                    });
                    ports.push({
                        id: sp.id,
                        pt: pEnd,
                        dir: [0, 0, 1],
                        dn: sp.dn,
                        system: sp.system,
                        colorHex: colHex
                    });
                    sockets.push({
                        pt: pEnd,
                        dir: [0, 0, -1],
                        dn: sp.dn,
                        system: sp.system
                    });
                });
                // Condensate drain only on counter-flow/enthalpy units that require a DN32 drain (not rotary wheel!)
                if (devModel.id !== 'komfovent_domekt_r900v') {
                    branches.push({
                        pts: [[0, 0, -H * 0.5], [0, 0, -H * 0.5 - 55]],
                        dn: 32,
                        colorRgb: [0.32, 0.38, 0.46]
                    });
                }
            } else {
                // Generic / Custom HRV Unit: 4 Color-Coded Duct Spigots (mirrored Left/Right via flip!)
                const spigotDefs = [
                    { id: 'ODA', sys: 'recup_intake', x: -s * W * 0.33, y: -Du * 0.14, onBottom: false },
                    { id: 'EHA', sys: 'recup_exhaust', x: -s * W * 0.11, y: Du * 0.14, onBottom: false },
                    { id: 'SUP', sys: 'recup_supply', x: s * W * 0.11, y: -Du * 0.14, onBottom: portLayout === 'top_bottom' },
                    { id: 'ETA', sys: 'recup_extract', x: s * W * 0.33, y: Du * 0.14, onBottom: portLayout === 'top_bottom' }
                ];
                spigotDefs.forEach(sp => {
                    const spSpec = getSystemSpec(sp.sys);
                    const zBase = sp.onBottom ? (-H * 0.5) : (H * 0.5);
                    const zDir = sp.onBottom ? -1 : 1;
                    const pStart = [Math.round(sp.x), Math.round(sp.y), Math.round(zBase)];
                    const pEnd = [Math.round(sp.x), Math.round(sp.y), Math.round(zBase + zDir * spigotH)];
                    branches.push({
                        pts: [pStart, pEnd],
                        dn: spigotDn,
                        system: sp.sys,
                        colorRgb: spSpec.colorRgb,
                        colorHex: spSpec.colorHex
                    });
                    ports.push({
                        id: sp.id,
                        pt: pEnd,
                        dir: [0, 0, zDir],
                        dn: spigotDn,
                        system: sp.sys,
                        colorHex: spSpec.colorHex
                    });
                    sockets.push({
                        pt: pEnd,
                        dir: [0, 0, -zDir],
                        dn: spigotDn,
                        system: sp.sys
                    });
                });
                // Condensate drain stub at bottom center (Ø32)
                branches.push({
                    pts: [[0, 0, -H * 0.5], [0, 0, -H * 0.5 - 55]],
                    dn: 32,
                    colorRgb: [0.32, 0.38, 0.46]
                });
            }
        } else if (type === 'recup_manifold') {
            // Distribution Manifold Box ("1 pipe in -> many pipes out" / Skrzynka rozdzielcza)
            const branchCount = Math.max(2, Math.min(16, Number(opts.branchCount) || 8));
            const branchDn = (Number(opts.branchDn) === 90) ? 90 : 75;
            const trunkDn = Math.max(125, D);
            const inletStyle = ['end', 'side', 'top'].includes(opts.inletStyle) ? opts.inletStyle : 'end';
            const boxRows = (Number(opts.boxRows) === 2 && branchCount >= 4) ? 2 : 1;
            const perRow = boxRows === 2 ? Math.ceil(branchCount / 2) : branchCount;
            const pitch = branchDn >= 90 ? 116 : 98;
            const boxX = Math.max(230, trunkDn + 70);
            const boxY = Math.max(240, perRow * pitch + 56);
            // A duct from above or below opens into the flat face, so the box is only as high as its outlets need
            // (one row of Ø75: 80 mm) and sits directly on the duct end. A level duct needs a box as high as itself.
            const flatEntry = inletStyle === 'top';
            const boxZ = flatEntry
                ? (boxRows === 2 ? branchDn * 2 + 30 : branchDn + 5)
                : (boxRows === 2 ? Math.max(trunkDn + 36, branchDn * 2 + 64) : Math.max(trunkDn + 24, branchDn + 44));
            const bandZ = flatEntry ? 4 : 10;
            const bodyTop = flatEntry ? boxZ * 0.5 - bandZ : boxZ * 0.5;
            const trunkStub = 76;
            const brStub = 68;
            mountDepthHalfMm = Math.round(boxX * 0.5);

            // Galvanized steel insulated plenum housing
            boxes.push({
                x0: -boxX * 0.5, x1: boxX * 0.5, y0: -boxY * 0.5, y1: boxY * 0.5, z0: -boxZ * 0.5, z1: bodyTop,
                colorRgb: [0.64, 0.70, 0.76], wireColorRgba: [0.38, 0.78, 0.96, 0.90],
                fillHex: '#475569', strokeHex: '#94a3b8', label: `Manifold 1×Ø${trunkDn}→${branchCount}×Ø${branchDn}`, isMainBody: true
            });
            // Color-coded air-stream identification top band (Cyan=SUP / Gold=ETA)
            boxes.push({
                x0: -boxX * 0.44, x1: boxX * 0.44, y0: -boxY * 0.48, y1: boxY * 0.48, z0: bodyTop, z1: bodyTop + bandZ,
                useSystemColor: true, wireColorRgba: [1, 1, 1, 0.4],
                label: 'Air Stream Band'
            });

            // 1 Main Trunk Inlet Spigot (end / side / top)
            let inStart, inEnd, inDir;
            if (inletStyle === 'side') {
                inStart = [0, -s * boxY * 0.5, 0];
                inEnd = [0, -s * (boxY * 0.5 + trunkStub), 0];
                inDir = [0, -s, 0];
            } else if (inletStyle === 'top') {
                isVertical = true;
                inStart = [0, 0, s * (boxZ * 0.5 - 30)];
                inEnd = [0, 0, s * boxZ * 0.5];
                inDir = [0, 0, s];
            } else {
                inStart = [-boxX * 0.5, 0, 0];
                inEnd = [-boxX * 0.5 - trunkStub, 0, 0];
                inDir = [-1, 0, 0];
            }
            branches.push({ pts: [inStart, inEnd], dn: trunkDn });
            ports.push({ id: 'trunk_in', pt: inEnd, dir: inDir, dn: trunkDn });
            if (!flatEntry) sockets.push({ pt: inEnd, dir: [-inDir[0], -inDir[1], -inDir[2]], dn: trunkDn });

            // N Branch Spigots OUT along +X
            const zRows = boxRows === 2 ? [-(branchDn * 0.5 + 14), (branchDn * 0.5 + 14)] : [0];
            let portIdx = 1;
            for (let row = 0; row < zRows.length; row++) {
                const countInRow = (row === 0) ? perRow : (branchCount - perRow);
                if (countInRow <= 0) continue;
                const ySpan = (countInRow - 1) * pitch;
                for (let i = 0; i < countInRow; i++) {
                    const py = Math.round(-ySpan * 0.5 + i * pitch);
                    const pz = Math.round(zRows[row]);
                    const pA = [boxX * 0.5, py, pz];
                    const pB = [boxX * 0.5 + brStub, py, pz];
                    branches.push({ pts: [pA, pB], dn: branchDn });
                    ports.push({ id: `out_${portIdx}`, pt: pB, dir: [1, 0, 0], dn: branchDn });
                    sockets.push({ pt: pB, dir: [-1, 0, 0], dn: branchDn });
                    portIdx += 1;
                }
            }
        } else if (type === 'recup_silencer_h' || type === 'recup_silencer_v') {
            const isVertSil = (type === 'recup_silencer_v');
            if (isVertSil) isVertical = true;
            const bodyLen = Math.max(400, Math.min(1200, Number(opts.silencerLengthMm) || 600));
            const outerDn = D + 90;
            const endStub = 65;
            const halfB = bodyLen * 0.5;
            if (isVertSil) {
                branches.push(
                    { pts: [[0, 0, -halfB], [0, 0, halfB]], dn: outerDn, colorRgb: [0.68, 0.73, 0.79] },
                    { pts: [[0, 0, -halfB - endStub], [0, 0, -halfB]], dn: D },
                    { pts: [[0, 0, halfB], [0, 0, halfB + endStub]], dn: D }
                );
                ports.push(
                    { id: 'bottom', pt: [0, 0, -halfB - endStub], dir: [0, 0, -1], dn: D },
                    { id: 'top', pt: [0, 0, halfB + endStub], dir: [0, 0, 1], dn: D }
                );
                sockets.push(
                    { pt: [0, 0, -halfB - endStub], dir: [0, 0, 1], dn: D },
                    { pt: [0, 0, halfB + endStub], dir: [0, 0, -1], dn: D }
                );
            } else {
                branches.push(
                    { pts: [[-halfB, 0, 0], [halfB, 0, 0]], dn: outerDn, colorRgb: [0.68, 0.73, 0.79] },
                    { pts: [[-halfB - endStub, 0, 0], [-halfB, 0, 0]], dn: D },
                    { pts: [[halfB, 0, 0], [halfB + endStub, 0, 0]], dn: D }
                );
                ports.push(
                    { id: 'inlet', pt: [-halfB - endStub, 0, 0], dir: [-1, 0, 0], dn: D },
                    { id: 'outlet', pt: [halfB + endStub, 0, 0], dir: [1, 0, 0], dn: D }
                );
                sockets.push(
                    { pt: [-halfB - endStub, 0, 0], dir: [1, 0, 0], dn: D },
                    { pt: [halfB + endStub, 0, 0], dir: [-1, 0, 0], dn: D }
                );
            }
        } else if (type === 'recup_anemostat_3' || (type === 'recup_anemostat_2' && (opts.mount === 'ceiling' || opts.mount === 'floor'))) {
            // PE-FLEX 2x75/125 and 3x75/125: body 250 × 60, 240 deep, collar Ø125 × 40, inlets 88 mm high over 191 or 271 mm.
            // z = 0 is the ceiling face of the room, the anemostat shows below it. `dropMm`: from there up to the body.
            // 'ceiling': hung under a slab, inlets level with the top (100 mm in total). 'floor': lying on a slab, inlets
            // level with the underside (128 mm in total), collar going down through the slab.
            isVertical = true;
            const n = type === 'recup_anemostat_3' ? 3 : 2;
            const onSlab = opts.mount === 'floor';
            const drop = Math.max(40, Number(opts.dropMm) || (onSlab ? 200 : 40));
            const z0 = drop, z1 = drop + 60, zIn = onSlab ? drop + 44 : drop + 16;
            const pitch = n === 3 ? 91.5 : 103, mouth = -170, front = -110;
            const body = { colorRgb: [0.34, 0.37, 0.41], colorHex: '#4b5563', isEquipDetail: true };
            branches.push(
                { pts: [[-30, 0, z0], [-30, 0, z1]], dn: 200, sides: 24, ...body },
                { pts: [[0, 0, 0], [0, 0, drop]], dn: 125, sides: 20, ...body },
                { pts: [[0, 0, -12], [0, 0, 0]], dn: 165, sides: 24, colorRgb: [0.95, 0.96, 0.98], colorHex: '#f8fafc', isEquipDetail: true }
            );
            boxes.push({
                x0: front, x1: -30, y0: -125, y1: 125, z0, z1,
                colorRgb: [0.34, 0.37, 0.41], wireColorRgba: [0.38, 0.80, 0.96, 0.85],
                fillHex: '#4b5563', strokeHex: '#94a3b8', label: `Anemostat box ${n}×Ø75`, isMainBody: true
            });
            boxes.push({
                x0: -30, x1: 25, y0: -80, y1: 80, z0: z0 + 3, z1: z1 - 3,
                colorRgb: [0.34, 0.37, 0.41], wireColorRgba: [0.34, 0.37, 0.41, 0],
                fillHex: '#4b5563', strokeHex: '#4b5563', label: 'Anemostat box', isMainBody: true
            });
            // The collar and the anemostat itself, hidden inside the round parts: nothing may pass through them
            boxes.push({
                x0: -43, x1: 43, y0: -43, y1: 43, z0: -12, z1: drop,
                colorRgb: [0.34, 0.37, 0.41], wireColorRgba: [0.34, 0.37, 0.41, 0],
                fillHex: '#4b5563', strokeHex: '#4b5563', label: 'Anemostat collar', isMainBody: true
            });
            for (let i = 0; i < n; i++) {
                const y = (i - (n - 1) / 2) * pitch;
                branches.push({ pts: [[front, y, zIn], [mouth, y, zIn]], dn: 75 });
                ports.push({ id: `in_${i + 1}`, pt: [mouth, y, zIn], dir: [-1, 0, 0], dn: 75 });
                sockets.push({ pt: [mouth, y, zIn], dir: [1, 0, 0], dn: 75 });
            }
        } else if (type === 'recup_anemostat_1' || type === 'recup_anemostat_2') {
            isVertical = true;
            const nPorts = (type === 'recup_anemostat_2') ? 2 : 1;
            const brDn = (Number(opts.branchDn) === 90) ? 90 : 75;
            const boxX = 200;
            const boxY = nPorts === 2 ? Math.max(220, brDn * 2 + 65) : 165;
            const boxZ0 = 60, boxZ1 = 170;
            const zSpigot = Math.round(0.5 * (boxZ0 + boxZ1));
            // White ceiling anemostat cone + flange at Z = 0
            branches.push(
                { pts: [[0, 0, 0], [0, 0, 24]], dn: 168, colorRgb: [0.95, 0.96, 0.98] },
                { pts: [[0, 0, 24], [0, 0, boxZ0 + 8]], dn: 125, colorRgb: [0.74, 0.78, 0.84] }
            );
            // Concealed steel plenum box above ceiling plane
            boxes.push({
                x0: -boxX * 0.5, x1: boxX * 0.5, y0: -boxY * 0.5, y1: boxY * 0.5, z0: boxZ0, z1: boxZ1,
                colorRgb: [0.60, 0.66, 0.73], wireColorRgba: [0.38, 0.80, 0.96, 0.85],
                fillHex: '#475569', strokeHex: '#94a3b8', label: `Plenum ${nPorts}×Ø${brDn}`, isMainBody: true
            });
            const yOffs = nPorts === 2 ? [-(brDn * 0.5 + 16), (brDn * 0.5 + 16)] : [0];
            yOffs.forEach((yo, idx) => {
                const pA = [-boxX * 0.5, Math.round(yo), zSpigot];
                const pB = [-boxX * 0.5 - 65, Math.round(yo), zSpigot];
                branches.push({ pts: [pA, pB], dn: brDn });
                ports.push({ id: nPorts === 2 ? `in_${idx + 1}` : 'inlet', pt: pB, dir: [-1, 0, 0], dn: brDn });
                sockets.push({ pt: pB, dir: [1, 0, 0], dn: brDn });
            });
        } else if (type === 'recup_wall_diffuser') {
            isVertical = true;
            const brDn = (Number(opts.branchDn) === 90) ? 90 : 75;
            mountDepthHalfMm = 10;
            // Front linear slot diffuser bezel (+Y into room)
            boxes.push({
                x0: -165, x1: 165, y0: 0, y1: 22, z0: -48, z1: 48,
                colorRgb: [0.94, 0.96, 0.98], wireColorRgba: [0.08, 0.78, 0.92, 0.95],
                fillHex: '#f1f5f9', strokeHex: '#06b6d4', label: 'Wall Slot Diffuser', isMainBody: true
            });
            // Rear concealed steel plenum box
            boxes.push({
                x0: -145, x1: 145, y0: -135, y1: 0, z0: -58, z1: 58,
                colorRgb: [0.60, 0.66, 0.72], wireColorRgba: [0.50, 0.62, 0.74, 0.85],
                fillHex: '#475569', strokeHex: '#94a3b8', label: 'Wall Plenum'
            });
            const pA = [0, -135, 0], pB = [0, -205, 0];
            branches.push({ pts: [pA, pB], dn: brDn });
            ports.push({ id: 'inlet', pt: pB, dir: [0, -1, 0], dn: brDn });
            sockets.push({ pt: pB, dir: [0, 1, 0], dn: brDn });
        } else if (type === 'recup_manifold_flat') {
            // Prodmax SK 8x75/200x90: body 349 × 181 × 93, inlet 200×90 at the back, outlets 87 mm apart: 4 in front, 2 on each side
            const w = 349, d = 181, h = 93, pitch = 87, outLen = 53, inLen = 50;
            mountDepthHalfMm = Math.round(d / 2);
            boxes.push({
                x0: -d / 2, x1: d / 2, y0: -w / 2, y1: w / 2, z0: -h / 2, z1: h / 2 - 3,
                colorRgb: [0.66, 0.71, 0.76], wireColorRgba: [0.38, 0.78, 0.96, 0.90],
                fillHex: '#475569', strokeHex: '#94a3b8', label: 'Flat box 8×Ø75', isMainBody: true
            });
            boxes.push({
                x0: -d * 0.42, x1: d * 0.42, y0: -w * 0.46, y1: w * 0.46, z0: h / 2 - 3, z1: h / 2,
                useSystemColor: true, wireColorRgba: [1, 1, 1, 0.4], label: 'Air Stream Band'
            });
            const back = -d / 2 - inLen;
            branches.push({ pts: [[-d / 2, 0, 0], [back, 0, 0]], dn: 160, profile: 'rect', widthMm: 200, heightMm: 90 });
            ports.push({ id: 'trunk_in', pt: [back, 0, 0], dir: [-1, 0, 0], dn: 160, profile: 'rect', widthMm: 200, heightMm: 90 });
            const outlet = (from, dir) => {
                const to = [from[0] + dir[0] * outLen, from[1] + dir[1] * outLen, 0];
                branches.push({ pts: [from, to], dn: 75 });
                ports.push({ id: `out_${ports.length}`, pt: to, dir, dn: 75 });
                sockets.push({ pt: to, dir: [-dir[0], -dir[1], 0], dn: 75 });
            };
            // Numbered around the box: left side, front, right side
            [-0.5, 0.5].forEach(k => outlet([k * pitch, -s * w / 2, 0], [0, -s, 0]));
            [-1.5, -0.5, 0.5, 1.5].forEach(k => outlet([d / 2, s * k * pitch, 0], [1, 0, 0]));
            [0.5, -0.5].forEach(k => outlet([k * pitch, s * w / 2, 0], [0, s, 0]));
        } else if (type === 'recup_slot_diffuser') {
            // One part: PE-FLEX 4-75 straight-through box (500 × 145 × 90) and the two-slot diffuser (530 long) closing it.
            // Air goes along +X; x = 0 is the finished wall or ceiling face, the box sits behind it.
            const len = 500, depth = 145, high = 90, rim = 15, face = 8, collar = 45, pitch = 110;
            mountDepthHalfMm = 1;
            boxes.push({
                x0: -depth, x1: 0, y0: -len / 2, y1: len / 2, z0: -high / 2, z1: high / 2,
                colorRgb: [0.60, 0.66, 0.73], wireColorRgba: [0.38, 0.80, 0.96, 0.85],
                fillHex: '#475569', strokeHex: '#94a3b8', label: 'Slot diffuser box 4×Ø75', isMainBody: true
            });
            boxes.push({
                x0: 0, x1: face, y0: -len / 2 - rim, y1: len / 2 + rim, z0: -high / 2 - rim, z1: high / 2 + rim,
                colorRgb: [0.95, 0.96, 0.98], wireColorRgba: [0.08, 0.78, 0.92, 0.95],
                fillHex: '#f1f5f9', strokeHex: '#06b6d4', label: 'Two-slot diffuser'
            });
            [-22, 22].forEach(z => boxes.push({
                x0: face, x1: face + 2, y0: -235, y1: 235, z0: z - 10, z1: z + 10,
                colorRgb: [0.06, 0.07, 0.09], wireColorRgba: [0.15, 0.17, 0.20, 0.9],
                fillHex: '#0f172a', strokeHex: '#0f172a', label: 'Slot'
            }));
            [-1.5, -0.5, 0.5, 1.5].forEach((k, i) => {
                const y = s * k * pitch, back = -depth - collar;
                branches.push({ pts: [[-depth, y, 0], [back, y, 0]], dn: 75 });
                ports.push({ id: `in_${i + 1}`, pt: [back, y, 0], dir: [-1, 0, 0], dn: 75 });
                sockets.push({ pt: [back, y, 0], dir: [1, 0, 0], dn: 75 });
            });
        } else if (type === 'recup_wall_grille') {
            isVertical = true;
            const gDn = Math.max(125, D);
            const fw = gDn + 80;
            mountDepthHalfMm = 12;
            // Exterior stainless louver hood facing +Y
            boxes.push({
                x0: -fw * 0.5, x1: fw * 0.5, y0: 0, y1: 68, z0: -fw * 0.5, z1: fw * 0.5,
                colorRgb: [0.74, 0.79, 0.84], wireColorRgba: [0.10, 0.80, 0.55, 0.92],
                fillHex: '#94a3b8', strokeHex: '#10b981', label: 'Exterior Wall Grille', isMainBody: true
            });
            // Through-wall round duct sleeve exiting -Y
            const pA = [0, 0, 0], pB = [0, -155, 0];
            branches.push({ pts: [pA, pB], dn: gDn });
            ports.push({ id: 'duct', pt: pB, dir: [0, -1, 0], dn: gDn });
            sockets.push({ pt: pB, dir: [0, 1, 0], dn: gDn });
        } else if (type === 'recup_wye_y') {
            // Symmetrical aerodynamic Y-splitter ("Portki" 1 IN -> 2 x 45° OUT)
            const inL = Math.max(D * 0.85, 65);
            const armL = Math.max(D * 1.35, 95);
            const c45 = Math.SQRT1_2;
            const endL = [armL * c45, armL * c45, 0];
            const endR = [armL * c45, -armL * c45, 0];
            branches.push(
                { pts: [[-inL, 0, 0], [0, 0, 0]], dn: D },
                { pts: [[0, 0, 0], [armL * 0.35 * c45, armL * 0.35 * c45, 0], endL], dn: D2 },
                { pts: [[0, 0, 0], [armL * 0.35 * c45, -armL * 0.35 * c45, 0], endR], dn: D2 }
            );
            ports.push(
                { id: 'inlet', pt: [-inL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'branch_L', pt: endL, dir: [c45, c45, 0], dn: D2 },
                { id: 'branch_R', pt: endR, dir: [c45, -c45, 0], dn: D2 }
            );
            sockets.push(
                { pt: [-inL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: endL, dir: [-c45, -c45, 0], dn: D2 },
                { pt: endR, dir: [-c45, c45, 0], dn: D2 }
            );
        } else if (type === 'recup_oval_round') {
            // Flat/Oval-to-Round duct transition adapter
            const wM = Math.max(60, Number(opts.widthMm) || 117);
            const hM = Math.max(40, Number(opts.heightMm) || 52);
            const prof = (opts.profile === 'rect') ? 'rect' : 'oval';
            const halfL = Math.max(105, Math.round(Math.max(wM, D) * 0.65));
            // Flat side (-X -> 0)
            branches.push(
                { pts: [[-halfL, 0, 0], [-10, 0, 0]], dn: D, profile: prof, widthMm: wM, heightMm: hM },
                { pts: [[-10, 0, 0], [halfL, 0, 0]], dn: D }
            );
            // Mid transition housing block
            boxes.push({
                x0: -32, x1: 32, y0: -Math.max(wM, D) * 0.48, y1: Math.max(wM, D) * 0.48,
                z0: -Math.max(hM, D) * 0.48, z1: Math.max(hM, D) * 0.48,
                colorRgb: [0.68, 0.74, 0.80], wireColorRgba: [0.40, 0.85, 0.95, 0.85],
                fillHex: '#64748b', strokeHex: '#94a3b8', label: 'Oval↔Round Body'
            });
            ports.push(
                { id: 'flat_in', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D, profile: prof, widthMm: wM, heightMm: hM },
                { id: 'round_out', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D }
            );
            sockets.push(
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D }
            );
        } else if (type === 'recup_flat_elbow_90') {
            const wM = Math.max(60, Number(opts.widthMm) || 117);
            const hM = Math.max(40, Number(opts.heightMm) || 52);
            const prof = (opts.profile === 'rect') ? 'rect' : 'oval';
            const Rb = Math.round(Math.max(wM * 0.85, 75));
            const fStub = 45;
            const steps = 10;
            const pts = [[-(Rb + fStub), 0, 0]];
            for (let k = 0; k <= steps; k++) {
                const phi = (k / steps) * (Math.PI * 0.5);
                pts.push([-Rb + Rb * Math.sin(phi), s * Rb * (1 - Math.cos(phi)), 0]);
            }
            const outPt = [0, s * (Rb + fStub), 0];
            pts.push(outPt);
            branches.push({ pts, dn: D, profile: prof, widthMm: wM, heightMm: hM });
            ports.push(
                { id: 'inlet', pt: [-(Rb + fStub), 0, 0], dir: [-1, 0, 0], dn: D, profile: prof, widthMm: wM, heightMm: hM },
                { id: 'outlet', pt: outPt, dir: [0, s, 0], dn: D, profile: prof, widthMm: wM, heightMm: hM }
            );
        } else if (type === 'recup_flat_elbow_v') {
            isVertical = true;
            const wM = Math.max(60, Number(opts.widthMm) || 117);
            const hM = Math.max(40, Number(opts.heightMm) || 52);
            const prof = (opts.profile === 'rect') ? 'rect' : 'oval';
            const Rb = Math.round(Math.max(hM * 1.15, 58));
            const fStub = 45;
            const steps = 10;
            const pts = [[-(Rb + fStub), 0, 0]];
            for (let k = 0; k <= steps; k++) {
                const phi = (k / steps) * (Math.PI * 0.5);
                pts.push([-Rb + Rb * Math.sin(phi), 0, s * Rb * (1 - Math.cos(phi))]);
            }
            const outPt = [0, 0, s * (Rb + fStub)];
            pts.push(outPt);
            branches.push({ pts, dn: D, profile: prof, widthMm: wM, heightMm: hM });
            ports.push(
                { id: 'inlet', pt: [-(Rb + fStub), 0, 0], dir: [-1, 0, 0], dn: D, profile: prof, widthMm: wM, heightMm: hM },
                { id: 'outlet', pt: outPt, dir: [0, 0, s], dn: D, profile: prof, widthMm: wM, heightMm: hM }
            );
        } else if (type === 'water_shutoff_valve') {
            // Inline Brass Ball Shut-Off Valve (Zawór kulowy odcinający) — mounts cleanly on horizontal or vertical water pipes!
            const vVert = Boolean(opts.valveVertical);
            const vClosed = Boolean(opts.valveClosed);
            const handleSide = (opts.valveHandleSide === 'side') ? 'side' : 'top';
            const sysId = sanitizeSegmentSystem(opts.system, 'cold_water');
            const halfL = Math.round(Math.max(30, D * 1.28));
            const nutL = Math.round(Math.max(11, halfL * 0.34));
            const chHalf = Math.max(10, halfL - nutL + 2);
            const rPipe = D * 0.5;
            const rNut = rPipe + Math.max(6.5, D * 0.24);
            const rBodyEnd = rPipe + Math.max(5.8, D * 0.20);
            const rBodyMid = rPipe + Math.max(9.5, D * 0.34);
            const stemBase = Math.max(rBodyMid - 3, 6);
            const stemH = Math.round(rBodyMid + Math.max(18, D * 0.62));
            const leverLen = Math.round(Math.max(64, D * 2.45));
            const leverHalfW = Math.max(5, Math.round(D * 0.22));
            const leverThick = Math.max(6, Math.round(D * 0.24));

            const bodyBrassRgb = [0.78, 0.74, 0.56];
            const nutBrassRgb = [0.86, 0.72, 0.36];
            const handleRgb = sysId === 'hot_water'
                ? [0.90, 0.16, 0.18]
                : (sysId === 'recirculation' ? [0.60, 0.22, 0.94] : [0.12, 0.46, 0.94]);
            const handleHex = sysId === 'hot_water'
                ? '#dc2626'
                : (sysId === 'recirculation' ? '#9333ea' : '#2563eb');
            const handleStroke = sysId === 'hot_water'
                ? '#fecaca'
                : (sysId === 'recirculation' ? '#e9d5ff' : '#bfdbfe');

            if (vVert) {
                isVertical = true;
                // Vertical riser inline valve along local Z (-halfL..+halfL)
                branches.push(
                    { pts: [[0, 0, -halfL], [0, 0, -halfL + nutL]], dn: rNut * 2, sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true },
                    {
                        pts: [[0, 0, -chHalf], [0, 0, -chHalf * 0.5], [0, 0, 0], [0, 0, chHalf * 0.5], [0, 0, chHalf]],
                        radii: [rBodyEnd, rBodyMid * 0.95, rBodyMid, rBodyMid * 0.95, rBodyEnd],
                        dn: rBodyMid * 2, sides: 16, colorRgb: bodyBrassRgb, colorHex: '#c7bc8f', isValvePart: true
                    },
                    { pts: [[0, 0, halfL - nutL], [0, 0, halfL]], dn: rNut * 2, sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true },
                    // Horizontal bonnet & gland nut pointing along +s*Y (rotated around pipe by yawDeg)
                    { pts: [[0, s * stemBase, 0], [0, s * (stemH - 5), 0]], dn: Math.max(12, D * 0.52), sides: 12, colorRgb: bodyBrassRgb, colorHex: '#c7bc8f', isValvePart: true },
                    { pts: [[0, s * (stemH - 7), 0], [0, s * stemH, 0]], dn: Math.max(15, D * 0.64), sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true }
                );
                const ly0 = s > 0 ? stemH : -(stemH + leverThick);
                const ly1 = s > 0 ? (stemH + leverThick) : -stemH;
                if (vClosed) {
                    boxes.push({
                        x0: -12, x1: leverLen, y0: ly0, y1: ly1, z0: -leverHalfW, z1: leverHalfW,
                        colorRgb: handleRgb, wireColorRgba: [1, 1, 1, 0.85],
                        fillHex: handleHex, strokeHex: handleStroke, label: 'Valve Lever (Closed)'
                    });
                } else {
                    boxes.push({
                        x0: -leverHalfW, x1: leverHalfW, y0: ly0, y1: ly1, z0: -12, z1: leverLen,
                        colorRgb: handleRgb, wireColorRgba: [1, 1, 1, 0.85],
                        fillHex: handleHex, strokeHex: handleStroke, label: 'Valve Lever (Open)'
                    });
                }
                ports.push(
                    { id: 'inlet_bot', pt: [0, 0, -halfL], dir: [0, 0, -1], dn: D, system: sysId },
                    { id: 'outlet_top', pt: [0, 0, halfL], dir: [0, 0, 1], dn: D, system: sysId }
                );
            } else {
                // Horizontal inline valve along local X (-halfL..+halfL)
                branches.push(
                    { pts: [[-halfL, 0, 0], [-halfL + nutL, 0, 0]], dn: rNut * 2, sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true },
                    {
                        pts: [[-chHalf, 0, 0], [-chHalf * 0.5, 0, 0], [0, 0, 0], [chHalf * 0.5, 0, 0], [chHalf, 0, 0]],
                        radii: [rBodyEnd, rBodyMid * 0.95, rBodyMid, rBodyMid * 0.95, rBodyEnd],
                        dn: rBodyMid * 2, sides: 16, colorRgb: bodyBrassRgb, colorHex: '#c7bc8f', isValvePart: true
                    },
                    { pts: [[halfL - nutL, 0, 0], [halfL, 0, 0]], dn: rNut * 2, sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true }
                );
                if (handleSide === 'side') {
                    branches.push(
                        { pts: [[0, s * stemBase, 0], [0, s * (stemH - 5), 0]], dn: Math.max(12, D * 0.52), sides: 12, colorRgb: bodyBrassRgb, colorHex: '#c7bc8f', isValvePart: true },
                        { pts: [[0, s * (stemH - 7), 0], [0, s * stemH, 0]], dn: Math.max(15, D * 0.64), sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true }
                    );
                    const ly0 = s > 0 ? stemH : -(stemH + leverThick);
                    const ly1 = s > 0 ? (stemH + leverThick) : -stemH;
                    if (vClosed) {
                        boxes.push({
                            x0: -leverHalfW, x1: leverHalfW, y0: ly0, y1: ly1, z0: -12, z1: leverLen,
                            colorRgb: handleRgb, wireColorRgba: [1, 1, 1, 0.85],
                            fillHex: handleHex, strokeHex: handleStroke, label: 'Valve Lever (Closed)'
                        });
                    } else {
                        boxes.push({
                            x0: -12, x1: leverLen, y0: ly0, y1: ly1, z0: -leverHalfW, z1: leverHalfW,
                            colorRgb: handleRgb, wireColorRgba: [1, 1, 1, 0.85],
                            fillHex: handleHex, strokeHex: handleStroke, label: 'Valve Lever (Open)'
                        });
                    }
                } else {
                    branches.push(
                        { pts: [[0, 0, stemBase], [0, 0, stemH - 5]], dn: Math.max(12, D * 0.52), sides: 12, colorRgb: bodyBrassRgb, colorHex: '#c7bc8f', isValvePart: true },
                        { pts: [[0, 0, stemH - 7], [0, 0, stemH]], dn: Math.max(15, D * 0.64), sides: 6, colorRgb: nutBrassRgb, colorHex: '#d9b75c', isValvePart: true }
                    );
                    if (vClosed) {
                        const ly0 = s > 0 ? -12 : -leverLen;
                        const ly1 = s > 0 ? leverLen : 12;
                        boxes.push({
                            x0: -leverHalfW, x1: leverHalfW, y0: ly0, y1: ly1, z0: stemH, z1: stemH + leverThick,
                            colorRgb: handleRgb, wireColorRgba: [1, 1, 1, 0.85],
                            fillHex: handleHex, strokeHex: handleStroke, label: 'Valve Lever (Closed)'
                        });
                    } else {
                        const lx0 = s > 0 ? -12 : -leverLen;
                        const lx1 = s > 0 ? leverLen : 12;
                        boxes.push({
                            x0: lx0, x1: lx1, y0: -leverHalfW, y1: leverHalfW, z0: stemH, z1: stemH + leverThick,
                            colorRgb: handleRgb, wireColorRgba: [1, 1, 1, 0.85],
                            fillHex: handleHex, strokeHex: handleStroke, label: 'Valve Lever (Open)'
                        });
                    }
                }
                ports.push(
                    { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D, system: sysId },
                    { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D, system: sysId }
                );
            }
            mountDepthHalfMm = halfL;
        } else if (type === 'recup_damper') {
            const halfL = 85;
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D + 8, colorRgb: [0.68, 0.73, 0.79] }
            );
            // Quadrant handle sticking out sideways so damper is instantly recognizable in 2D & 3D
            boxes.push({
                x0: -20, x1: 20, y0: D * 0.5, y1: D * 0.5 + 58, z0: -14, z1: 14,
                colorRgb: [0.90, 0.22, 0.24], wireColorRgba: [1.0, 0.5, 0.5, 0.95],
                fillHex: '#dc2626', strokeHex: '#fecaca', label: 'Damper Lever'
            });
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D }
            );
        } else if (type === 'elbow_88_floor') {
            // Starts vertical from floor (jastrych at Z=0) going down, sweeps 88° into a 2% declining outlet!
            isVertical = true;
            const theta = 88 * Math.PI / 180;
            const Rb = Math.round(Math.max(D * 0.68, 38));
            const topStub = Math.round(Math.max(D * 0.16, 14));
            const outStub = Math.round(Math.max(D * 0.42, 16));
            const steps = 12;
            const pts = [[0, 0, 0]];
            for (let k = 0; k <= steps; k++) {
                const phi = (k / steps) * theta;
                pts.push([Rb * (1 - Math.cos(phi)), 0, -topStub - Rb * Math.sin(phi)]);
            }
            const outDir = [Math.sin(theta), 0, -Math.cos(theta)];
            const arcEnd = pts[pts.length - 1];
            const outPt = [arcEnd[0] + outDir[0] * outStub, 0, arcEnd[2] + outDir[2] * outStub];
            pts.push(outPt);
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet_top', pt: [0, 0, 0], dir: [0, 0, 1], dn: D },
                { id: 'outlet', pt: outPt, dir: outDir, dn: D }
            );
            sockets.push(
                { pt: [0, 0, 0], dir: [0, 0, -1], dn: D },
                { pt: outPt, dir: [-outDir[0], 0, -outDir[2]], dn: D }
            );
        } else if (type === 'elbow_88_drop') {
            // Receives a 2% declining branch along +X and bends 88° straight vertical down (-Z)
            isVertical = true;
            const alpha = 2 * Math.PI / 180; // 2° downward entry pitch -> 88° bend to vertical
            const Rb = Math.round(Math.max(D * 0.92, 26));
            const steps = 12;
            const inDirFlow = [Math.cos(alpha), 0, -Math.sin(alpha)];
            const arcStart = [-Rb + Rb * Math.sin(alpha), 0, -Rb + Rb * Math.cos(alpha)];
            const inPtRaw = [arcStart[0] - inDirFlow[0] * stub, 0, arcStart[2] - inDirFlow[2] * stub];
            const zShift = -inPtRaw[2]; // Align inlet centerline at Z = 0
            const pts = [[inPtRaw[0], 0, 0]];
            for (let k = 0; k <= steps; k++) {
                const phi = alpha + (k / steps) * (Math.PI * 0.5 - alpha);
                pts.push([-Rb + Rb * Math.sin(phi), 0, -Rb + Rb * Math.cos(phi) + zShift]);
            }
            const outPt = [0, 0, -Rb - stub + zShift];
            pts.push(outPt);
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet', pt: [inPtRaw[0], 0, 0], dir: [-inDirFlow[0], 0, -inDirFlow[2]], dn: D },
                { id: 'outlet_down', pt: outPt, dir: [0, 0, -1], dn: D }
            );
            sockets.push(
                { pt: [inPtRaw[0], 0, 0], dir: inDirFlow, dn: D },
                { pt: outPt, dir: [0, 0, 1], dn: D }
            );
        } else if (type === 'elbow_15') {
            pushHorizElbow(15, 1.15);
        } else if (type === 'elbow_30') {
            pushHorizElbow(30, 1.05);
        } else if (type === 'elbow_45') {
            pushHorizElbow(45, 0.95);
        } else if (type === 'elbow_67') {
            pushHorizElbow(67.5, 0.92);
        } else if (type === 'elbow_88_horiz') {
            pushHorizElbow(88, 0.90);
        } else if (type === 'elbow_90') {
            pushHorizElbow(90, 0.88);
        } else if (type === 'sweep_90') {
            pushHorizElbow(90, 1.78);
        } else if (type === 'offset_2x45') {
            const Rb = Math.max(D * 0.85, 22);
            const diag = Math.max(D * 0.9, 24);
            const ang = Math.PI / 4;
            const c45 = Math.SQRT1_2;
            const rawPts = [[-stub, 0, 0]];
            for (let k = 0; k <= 6; k++) {
                const phi = (k / 6) * ang;
                rawPts.push([Rb * Math.sin(phi), s * Rb * (1 - Math.cos(phi)), 0]);
            }
            const aEnd = rawPts[rawPts.length - 1];
            const bStart = [aEnd[0] + diag * c45, aEnd[1] + s * diag * c45, 0];
            rawPts.push(bStart);
            const c2x = bStart[0] + Rb * c45;
            const c2y = bStart[1] - s * Rb * c45;
            for (let k = 1; k <= 6; k++) {
                const psi = ang * (1 - k / 6);
                rawPts.push([c2x - Rb * Math.sin(psi), c2y + s * Rb * Math.cos(psi), 0]);
            }
            const endPtRaw = rawPts[rawPts.length - 1];
            rawPts.push([endPtRaw[0] + stub, endPtRaw[1], 0]);
            const mx = 0.5 * (rawPts[0][0] + rawPts[rawPts.length - 1][0]);
            const my = 0.5 * (rawPts[0][1] + rawPts[rawPts.length - 1][1]);
            const pts = rawPts.map(p => [p[0] - mx, p[1] - my, 0]);
            const inPt = pts[0], outPt = pts[pts.length - 1];
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet', pt: inPt, dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: outPt, dir: [1, 0, 0], dn: D }
            );
            sockets.push(
                { pt: inPt, dir: [1, 0, 0], dn: D },
                { pt: outPt, dir: [-1, 0, 0], dn: D }
            );
        } else if (type === 'u_bend_180') {
            const Rb = Math.max(D * 1.15, 28);
            const uStub = Math.max(D * 0.55, 18);
            const shiftX = Rb * 0.35;
            const pts = [[-uStub - shiftX, -s * Rb, 0]];
            for (let k = 0; k <= 16; k++) {
                const phi = (k / 16) * Math.PI;
                pts.push([Rb * Math.sin(phi) - shiftX, -s * Rb * Math.cos(phi), 0]);
            }
            const outPt = [-uStub - shiftX, s * Rb, 0];
            pts.push(outPt);
            const inPt = pts[0];
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet', pt: inPt, dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: outPt, dir: [-1, 0, 0], dn: D }
            );
            sockets.push(
                { pt: inPt, dir: [1, 0, 0], dn: D },
                { pt: outPt, dir: [1, 0, 0], dn: D }
            );
        } else if (type === 'elbow_90_down') {
            pushVertElbow(90, -1);
        } else if (type === 'elbow_90_up') {
            pushVertElbow(90, 1);
        } else if (type === 'elbow_45_down') {
            pushVertElbow(45, -1);
        } else if (type === 'elbow_45_up') {
            pushVertElbow(45, 1);
        } else if (type === 'wye_45') {
            const halfL = Math.max(D * 1.35, 40);
            const brL = Math.max(D * 1.55, 44);
            const c45 = Math.SQRT1_2;
            const brEnd = [brL * c45, s * brL * c45, 0];
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D },
                { pts: [[-D * 0.25, 0, 0], [0, 0, 0], brEnd], dn: D2 }
            );
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { id: 'branch', pt: brEnd, dir: [c45, s * c45, 0], dn: D2 }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { pt: brEnd, dir: [-c45, -s * c45, 0], dn: D2 }
            );
        } else if (type === 'recup_split_90') {
            // Ventilation tee: 40 mm collars around the branch. On a level duct the branch can also point up or down.
            const halfL = Math.round(D2 * 0.5 + 40);
            const brL = Math.round(D * 0.5 + 60);
            const upright = opts.mountAxis === 'up' || opts.mountAxis === 'down';
            const brDir = (!upright && opts.branchAxis === 'up') ? [0, 0, 1] : ((!upright && opts.branchAxis === 'down') ? [0, 0, -1] : [0, s, 0]);
            const brEnd = brDir.map(v => v * brL);
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D },
                { pts: [[0, 0, 0], brEnd], dn: D2 }
            );
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { id: 'branch', pt: brEnd, dir: brDir, dn: D2 }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { pt: brEnd, dir: brDir.map(v => -v), dn: D2 }
            );
        } else if (type === 'tee_90') {
            const halfL = Math.max(D * 1.2, 36);
            const brL = Math.max(D * 1.25, 38);
            const brEnd = [0, s * brL, 0];
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D },
                { pts: [[0, 0, 0], brEnd], dn: D2 }
            );
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { id: 'branch', pt: brEnd, dir: [0, s, 0], dn: D2 }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { pt: brEnd, dir: [0, -s, 0], dn: D2 }
            );
        } else if (type === 'cross_45') {
            const halfL = Math.max(D * 1.38, 42);
            const brL = Math.max(D * 1.5, 44);
            const c45 = Math.SQRT1_2;
            const brLft = [brL * c45, brL * c45, 0];
            const brRgt = [brL * c45, -brL * c45, 0];
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D },
                { pts: [[0, 0, 0], brLft], dn: D2 },
                { pts: [[0, 0, 0], brRgt], dn: D2 }
            );
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { id: 'branch_L', pt: brLft, dir: [c45, c45, 0], dn: D2 },
                { id: 'branch_R', pt: brRgt, dir: [c45, -c45, 0], dn: D2 }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { pt: brLft, dir: [-c45, -c45, 0], dn: D2 },
                { pt: brRgt, dir: [-c45, c45, 0], dn: D2 }
            );
        } else if (type === 'cross_90') {
            const halfL = Math.max(D * 1.22, 36);
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D },
                { pts: [[0, -halfL, 0], [0, halfL, 0]], dn: D2 }
            );
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { id: 'branch_L', pt: [0, halfL, 0], dir: [0, 1, 0], dn: D2 },
                { id: 'branch_R', pt: [0, -halfL, 0], dir: [0, -1, 0], dn: D2 }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { pt: [0, halfL, 0], dir: [0, -1, 0], dn: D2 },
                { pt: [0, -halfL, 0], dir: [0, 1, 0], dn: D2 }
            );
        } else if (type === 'p_trap') {
            isVertical = true;
            const Rb = Math.max(D * 0.92, 26);
            const pStub = Math.max(D * 0.55, 18);
            const pts = [[-2 * Rb, 0, 0.75 * Rb]];
            // Bottom 180° water-seal U-loop
            for (let k = 0; k <= 12; k++) {
                const phi = (k / 12) * Math.PI;
                pts.push([-Rb - Rb * Math.cos(phi), 0, -Rb - Rb * Math.sin(phi)]);
            }
            // Top 90° sweep out to horizontal Z = 0
            for (let k = 1; k <= 8; k++) {
                const phi = (k / 8) * (Math.PI * 0.5);
                pts.push([Rb - Rb * Math.cos(phi), 0, -Rb + Rb * Math.sin(phi)]);
            }
            const outPt = [Rb + pStub, 0, 0];
            pts.push(outPt);
            const inPt = pts[0];
            branches.push({ pts, dn: D });
            ports.push(
                { id: 'inlet_top', pt: inPt, dir: [0, 0, 1], dn: D },
                { id: 'outlet', pt: outPt, dir: [1, 0, 0], dn: D }
            );
            sockets.push(
                { pt: inPt, dir: [0, 0, -1], dn: D },
                { pt: outPt, dir: [-1, 0, 0], dn: D }
            );
        } else if (type === 'cleanout') {
            const halfL = Math.max(D * 1.32, 40);
            const neckL = Math.max(D * 1.15, 34);
            const neckDir = normalizeVec3([0.45, s * 0.45, 0.77]);
            const capPt = [neckDir[0] * neckL, neckDir[1] * neckL, neckDir[2] * neckL];
            branches.push(
                { pts: [[-halfL, 0, 0], [halfL, 0, 0]], dn: D },
                { pts: [[0, 0, 0], capPt], dn: Math.max(16, Math.round(D * 0.86)) }
            );
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, 0], dir: [1, 0, 0], dn: D }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, 0], dir: [-1, 0, 0], dn: D }
            );
            caps.push({ pt: capPt, dir: neckDir, dn: Math.max(18, Math.round(D * 0.96)) });
        } else if (type === 'reducer') {
            const halfL = Math.max(D * 0.92, 34);
            const rStub = Math.max(D * 0.28, 12);
            const r1 = D * 0.5;
            const r2 = D2 * 0.5;
            const dzShift = r1 - r2; // Crown-aligned eccentric reducer (standard anti-airlock)
            const pts = [[-halfL, 0, 0], [-halfL + rStub, 0, 0]];
            const radii = [r1, r1];
            const taperSteps = 6;
            for (let k = 1; k <= taperSteps; k++) {
                const t = k / taperSteps;
                const x = (-halfL + rStub) + t * (2 * halfL - 2 * rStub);
                pts.push([x, 0, dzShift * t]);
                radii.push(r1 + (r2 - r1) * t);
            }
            pts.push([halfL, 0, dzShift]);
            radii.push(r2);
            branches.push({ pts, radii, dn: D, dnEnd: D2 });
            ports.push(
                { id: 'inlet', pt: [-halfL, 0, 0], dir: [-1, 0, 0], dn: D },
                { id: 'outlet', pt: [halfL, 0, dzShift], dir: [1, 0, 0], dn: D2 }
            );
            sockets.push(
                { pt: [-halfL, 0, 0], dir: [1, 0, 0], dn: D },
                { pt: [halfL, 0, dzShift], dir: [-1, 0, 0], dn: D2 }
            );
        } else {
            pushHorizElbow(45, 0.95);
        }

        if (UPRIGHT_FITTING_TYPES.has(type) && (opts.mountAxis === 'up' || opts.mountAxis === 'down')) {
            // Turn the whole part about its Y axis so that local +X points up (or down)
            const turn = opts.mountAxis === 'up' ? (p => [-p[2], p[1], p[0]]) : (p => [p[2], p[1], -p[0]]);
            isVertical = true;
            branches.forEach(br => { br.pts = br.pts.map(turn); });
            ports.forEach(pt => { pt.pt = turn(pt.pt); pt.dir = turn(pt.dir); });
            sockets.forEach(sk => { sk.pt = turn(sk.pt); sk.dir = turn(sk.dir); });
            caps.forEach(cp => { cp.pt = turn(cp.pt); cp.dir = turn(cp.dir); });
            boxes.forEach(bx => {
                const a = turn([bx.x0, bx.y0, bx.z0]), b = turn([bx.x1, bx.y1, bx.z1]);
                bx.x0 = Math.min(a[0], b[0]); bx.x1 = Math.max(a[0], b[0]);
                bx.y0 = Math.min(a[1], b[1]); bx.y1 = Math.max(a[1], b[1]);
                bx.z0 = Math.min(a[2], b[2]); bx.z1 = Math.max(a[2], b[2]);
            });
        }

        let maxR = D;
        branches.forEach(br => {
            br.pts.forEach(p => {
                const d = Math.hypot(p[0], p[1]);
                if (d > maxR) maxR = d;
            });
        });
        boxes.forEach(bx => {
            [[bx.x0, bx.y0], [bx.x1, bx.y0], [bx.x1, bx.y1], [bx.x0, bx.y1]].forEach(p => {
                const d = Math.hypot(p[0], p[1]);
                if (d > maxR) maxR = d;
            });
        });

        return { branches, boxes, ports, sockets, caps, isVertical, mountDepthHalfMm, boundingR: Math.round(maxR + D * 0.35) };
    }

    function computeFittingWorldGeom(fitting) {
        if (!fitting || !Array.isArray(fitting.pos)) return null;
        const spec = getFittingSpec(fitting.type);
        const local = computeFittingLocalGeom(fitting.type, fitting.diameterMm, fitting.secondaryDiameterMm, fitting.flip, fitting);
        const rad = ((Number(fitting.yawDeg) || 0) * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const px = fitting.pos[0], py = fitting.pos[1], pz = fitting.pos[2];

        function xformPt(p) {
            return [
                Math.round((px + p[0] * c - p[1] * s) * 10) / 10,
                Math.round((py + p[0] * s + p[1] * c) * 10) / 10,
                Math.round((pz + p[2]) * 10) / 10
            ];
        }
        function xformDir(d) {
            return normalizeVec3([d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]]);
        }

        return {
            spec,
            isVertical: local.isVertical,
            mountDepthHalfMm: local.mountDepthHalfMm,
            boundingR: local.boundingR,
            branches: local.branches.map(br => ({
                pts: br.pts.map(xformPt),
                radii: br.radii ? br.radii.slice() : null,
                dn: br.dn,
                dnEnd: br.dnEnd || br.dn,
                sides: br.sides || 14,
                isTankBody: !!br.isTankBody,
                isMainTank: !!br.isMainTank,
                isEquipDetail: !!br.isEquipDetail,
                profile: br.profile || 'round',
                widthMm: br.widthMm || null,
                heightMm: br.heightMm || null,
                system: br.system || null,
                colorRgb: br.colorRgb || null,
                colorHex: br.colorHex || null
            })),
            boxes: (local.boxes || []).map(bx => ({
                localBox: { x0: bx.x0, x1: bx.x1, y0: bx.y0, y1: bx.y1, z0: bx.z0, z1: bx.z1 },
                poly2D: [
                    xformPt([bx.x0, bx.y0, 0]),
                    xformPt([bx.x1, bx.y0, 0]),
                    xformPt([bx.x1, bx.y1, 0]),
                    xformPt([bx.x0, bx.y1, 0])
                ],
                zMin: Math.round(pz + bx.z0),
                zMax: Math.round(pz + bx.z1),
                colorRgb: bx.colorRgb || null,
                wireColorRgba: bx.wireColorRgba || null,
                fillHex: bx.fillHex || null,
                strokeHex: bx.strokeHex || null,
                useSystemColor: !!bx.useSystemColor,
                isMainBody: !!bx.isMainBody,
                label: bx.label || ''
            })),
            ports: local.ports.map(pt => ({
                id: pt.id,
                pt: xformPt(pt.pt),
                dir: xformDir(pt.dir),
                dn: pt.dn,
                exposedStubMm: pt.exposedStubMm || null,
                profile: pt.profile || 'round',
                widthMm: pt.widthMm || null,
                heightMm: pt.heightMm || null,
                system: pt.system || null,
                colorHex: pt.colorHex || null
            })),
            sockets: local.sockets.map(sk => ({
                pt: xformPt(sk.pt),
                dir: xformDir(sk.dir),
                dn: sk.dn,
                system: sk.system || null
            })),
            caps: (local.caps || []).map(cp => ({
                pt: xformPt(cp.pt),
                dir: xformDir(cp.dir),
                dn: cp.dn
            }))
        };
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
     * Vertical crossover priority tier for domestic water pipes:
     *   0 = Cold Water (bottom), 1 = Hot Water (middle), 2 = Recirculation (top).
     */
    function getWaterCrossoverTier(sys) {
        if (sys === 'cold_water') return 0;
        if (sys === 'hot_water') return 1;
        if (sys === 'recirculation') return 2;
        return -1;
    }

    /**
     * Evaluate vertical crossover arch lift (mm) at horizontal distance s along a segment.
     */
    function evalCrossoverLiftAt(crossovers, s) {
        if (!Array.isArray(crossovers) || crossovers.length === 0) return 0;
        let maxLift = 0;
        for (let i = 0; i < crossovers.length; i++) {
            const cr = crossovers[i];
            if (s <= cr.sStart || s >= cr.sEnd) continue;
            const sUpEnd = cr.sFlatStart !== undefined ? cr.sFlatStart : Math.max(cr.sStart + 2, cr.sCross - (cr.flatHalf || 6));
            const sDnStart = cr.sFlatEnd !== undefined ? cr.sFlatEnd : Math.min(cr.sEnd - 2, cr.sCross + (cr.flatHalf || 6));
            let lift = 0;
            if (s < sUpEnd) {
                const denom = Math.max(1e-3, sUpEnd - cr.sStart);
                const u = Math.max(0, Math.min(1, (s - cr.sStart) / denom));
                lift = cr.liftMm * 0.5 * (1 - Math.cos(Math.PI * u));
            } else if (s <= sDnStart) {
                lift = cr.liftMm;
            } else {
                const denom = Math.max(1e-3, cr.sEnd - sDnStart);
                const u = Math.max(0, Math.min(1, (s - sDnStart) / denom));
                lift = cr.liftMm * 0.5 * (1 + Math.cos(Math.PI * u));
            }
            if (lift > maxLift) maxLift = lift;
        }
        return maxLift;
    }

    /**
     * Detect 3-tier water pipe intersections so upper-tier pipes cleanly arch OVER lower-tier pipes:
     *   Tier 0 (Bottom): Cold Water (blue) — stays flat
     *   Tier 1 (Middle): Hot Water (red) — arches over Cold Water (blue)
     *   Tier 2 (Top):    Recirculation (purple) — arches over BOTH Cold Water (blue) AND Hot Water (red)
     * When multiple lower pipes sit side-by-side (e.g., Cold + Hot parallel), adjacent arches merge
     * into ONE continuous smooth flat-topped overpass bridge above all of them with zero dip/collision.
     */
    function findWaterCrossovers(upperSeg, upperSys, lowerSegEntries, lowerCrossoversByKey) {
        const upperTier = getWaterCrossoverTier(upperSys);
        if (upperTier <= 0) return [];
        const h1 = upperSeg.p1, h2 = upperSeg.p2;
        const hdx = h2[0] - h1[0], hdy = h2[1] - h1[1], hdz = h2[2] - h1[2];
        const hLen = Math.hypot(hdx, hdy);
        if (hLen < 45) return [];

        const rUpper = upperSeg.diameterMm * 0.5 + sanitizeLaggingMm(upperSeg.laggingMm, upperSys);
        const endMargin = Math.min(18, hLen * 0.15);
        const rawCrossings = [];

        (lowerSegEntries || []).forEach(entry => {
            if (!entry || !entry.seg) return;
            const lowerSys = entry.system || entry.seg.system || 'cold_water';
            const lowerTier = getWaterCrossoverTier(lowerSys);
            if (lowerTier < 0 || lowerTier >= upperTier) return;

            const cSeg = entry.seg;
            if (cSeg === upperSeg) return;
            const c1 = cSeg.p1, c2 = cSeg.p2;
            const cdx = c2[0] - c1[0], cdy = c2[1] - c1[1], cdz = c2[2] - c1[2];
            const cLen = Math.hypot(cdx, cdy);
            if (cLen < 30) return;

            const denom = hdx * cdy - hdy * cdx;
            if (Math.abs(denom) < 1e-4) return; // Parallel

            const tUpper = ((c1[0] - h1[0]) * cdy - (c1[1] - h1[1]) * cdx) / denom;
            const tLower = ((c1[0] - h1[0]) * hdy - (c1[1] - h1[1]) * hdx) / denom;
            const sUpper = tUpper * hLen;
            const sLowerRaw = tLower * cLen;
            const rLower = cSeg.diameterMm * 0.5 + sanitizeLaggingMm(cSeg.laggingMm, lowerSys);

            if (sUpper < endMargin || sUpper > hLen - endMargin) return;
            if (sLowerRaw < -(rLower + 4) || sLowerRaw > cLen + (rLower + 4)) return;

            const tLowerClamped = Math.max(0, Math.min(1, tLower));
            const sLower = tLowerClamped * cLen;
            const ix = h1[0] + tUpper * hdx;
            const iy = h1[1] + tUpper * hdy;
            const zUpper = h1[2] + tUpper * hdz;
            const zLowerBase = c1[2] + tLowerClamped * cdz;

            // If crossing a Hot Water pipe that is itself arching over Cold Water, clear its elevated arch!
            let lowerArchLift = 0;
            if (lowerCrossoversByKey && entry.segKey && lowerCrossoversByKey[entry.segKey]) {
                const lCrs = lowerCrossoversByKey[entry.segKey];
                lowerArchLift = Math.max(
                    evalCrossoverLiftAt(lCrs, sLower),
                    evalCrossoverLiftAt(lCrs, Math.max(0, sLower - rUpper)),
                    evalCrossoverLiftAt(lCrs, Math.min(cLen, sLower + rUpper))
                );
            }
            const zLower = zLowerBase + lowerArchLift;

            // Require clear gap of 10 mm between outer pipe/lagging walls so upper pipe passes cleanly over lower pipe
            const zRequired = zLower + rLower + rUpper + 10;
            // Skip if already well above lower pipe, or on a completely different floor well below lower pipe base
            if (zUpper >= zRequired - 0.5) return;
            if (zUpper + rUpper + 4 <= zLowerBase - rLower) return;

            const liftMm = Math.round(zRequired - zUpper);
            const sinTheta = Math.max(0.35, Math.abs(denom) / (hLen * cLen));
            const lowerProjHalf = (rLower + 10) / sinTheta;
            const halfSpanMm = Math.round(Math.min(Math.max(lowerProjHalf + liftMm * 1.4, 72), 185));
            const sCross = sUpper;
            const sStart = Math.max(4, sCross - halfSpanMm);
            const sEnd = Math.min(hLen - 4, sCross + halfSpanMm);
            const flatHalf = Math.min(
                Math.max(rLower * 0.85 / sinTheta, 6),
                Math.max(4, Math.min(sCross - 4, hLen - 4 - sCross) * 0.35)
            );
            const sFlatStart = Math.max(sStart + 2, sCross - flatHalf);
            const sFlatEnd = Math.min(sEnd - 2, sCross + flatHalf);
            const outerLowerDia = Math.round(rLower * 2 * 10) / 10;

            rawCrossings.push({
                sCross,
                sStart,
                sFlatStart,
                sFlatEnd,
                sEnd,
                flatHalf,
                x: Math.round(ix),
                y: Math.round(iy),
                zBase: Math.round(zUpper),
                zCold: Math.round(zLower),
                zApex: Math.round(zRequired),
                liftMm,
                halfSpanMm,
                coldPipeId: entry.pipeId,
                coldSegId: cSeg.id,
                coldDiameterMm: cSeg.diameterMm,
                crossedOuterDiaMm: outerLowerDia,
                crossedSystems: [lowerSys],
                crossedItems: [{
                    sCross,
                    x: Math.round(ix),
                    y: Math.round(iy),
                    system: lowerSys,
                    pipeId: entry.pipeId,
                    segId: cSeg.id,
                    diameterMm: cSeg.diameterMm,
                    outerDiameterMm: outerLowerDia,
                    zLower: Math.round(zLower),
                    zApex: Math.round(zRequired)
                }]
            });
        });

        rawCrossings.sort((a, b) => a.sCross - b.sCross);

        // Merge overlapping / adjacent overpass zones (e.g., parallel Cold + Hot pipes) into ONE continuous bridge
        const merged = [];
        const MERGE_GAP_MM = 24;
        for (let i = 0; i < rawCrossings.length; i++) {
            const nxt = rawCrossings[i];
            if (merged.length === 0) {
                merged.push(nxt);
                continue;
            }
            const cur = merged[merged.length - 1];
            if (nxt.sStart <= cur.sEnd + MERGE_GAP_MM) {
                cur.sStart = Math.min(cur.sStart, nxt.sStart);
                cur.sFlatStart = Math.min(cur.sFlatStart, nxt.sFlatStart);
                cur.sFlatEnd = Math.max(cur.sFlatEnd, nxt.sFlatEnd);
                cur.sEnd = Math.max(cur.sEnd, nxt.sEnd);
                cur.sCross = 0.5 * (cur.sFlatStart + cur.sFlatEnd);
                const tMid = Math.max(0, Math.min(1, cur.sCross / hLen));
                cur.x = Math.round(h1[0] + tMid * hdx);
                cur.y = Math.round(h1[1] + tMid * hdy);
                cur.zApex = Math.max(cur.zApex, nxt.zApex);
                cur.zCold = Math.max(cur.zCold, nxt.zCold);
                cur.liftMm = Math.max(cur.liftMm, nxt.liftMm);
                cur.halfSpanMm = Math.round(0.5 * (cur.sEnd - cur.sStart));
                cur.flatHalf = Math.round(0.5 * (cur.sFlatEnd - cur.sFlatStart));
                cur.coldDiameterMm = Math.max(cur.coldDiameterMm, nxt.coldDiameterMm);
                cur.crossedOuterDiaMm = Math.max(cur.crossedOuterDiaMm, nxt.crossedOuterDiaMm);
                nxt.crossedSystems.forEach(sys => {
                    if (!cur.crossedSystems.includes(sys)) cur.crossedSystems.push(sys);
                });
                nxt.crossedItems.forEach(it => cur.crossedItems.push(it));
            } else {
                merged.push(nxt);
            }
        }
        return merged;
    }

    /**
     * Build a smooth C1-tangent 3D centerline polyline with raised-cosine overpass arcs / bridges
     * peaking cleanly over every intersecting lower-tier water pipe (Cold, and Hot for Recirculation).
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

        function crestLiftAt(cr, s) {
            const baseZ = p1[2] + Math.max(0, Math.min(1, s / hLen)) * dz;
            return Math.max(cr.liftMm, cr.zApex - baseZ);
        }

        pushAt(0, 0);
        const rampSteps = 6;
        crossovers.forEach(cr => {
            const sUpEnd = cr.sFlatStart !== undefined ? cr.sFlatStart : Math.max(cr.sStart + 2, cr.sCross - (cr.flatHalf || 6));
            const sDnStart = cr.sFlatEnd !== undefined ? cr.sFlatEnd : Math.min(cr.sEnd - 2, cr.sCross + (cr.flatHalf || 6));
            const upLift = crestLiftAt(cr, sUpEnd);
            const dnLift = crestLiftAt(cr, sDnStart);

            // Smooth cosine ramp-up to bridge crest
            pushAt(cr.sStart, 0);
            for (let k = 1; k <= rampSteps; k++) {
                const u = k / rampSteps;
                const s = cr.sStart + u * (sUpEnd - cr.sStart);
                const lift = upLift * 0.5 * (1 - Math.cos(Math.PI * u));
                pushAt(s, lift);
            }
            // Level elevated crest over every crossed pipe inside this bridge
            const crestStops = [];
            if (Array.isArray(cr.crossedItems)) {
                cr.crossedItems.forEach(it => {
                    if (it.sCross > sUpEnd + 2 && it.sCross < sDnStart - 2) crestStops.push(it.sCross);
                });
            }
            if (cr.sCross > sUpEnd + 2 && cr.sCross < sDnStart - 2) crestStops.push(cr.sCross);
            crestStops.sort((a, b) => a - b);
            crestStops.forEach(sc => pushAt(sc, crestLiftAt(cr, sc)));
            if (sDnStart > sUpEnd + 1) {
                pushAt(sDnStart, dnLift);
            }
            // Smooth cosine ramp-down back to pipe plane
            for (let k = 1; k <= rampSteps; k++) {
                const u = k / rampSteps;
                const s = sDnStart + u * (cr.sEnd - sDnStart);
                const lift = dnLift * 0.5 * (1 + Math.cos(Math.PI * u));
                pushAt(s, lift);
            }
        });
        pushAt(hLen, 0);
        return pts;
    }

    const DEVICE_FITTING_TYPES = new Set([
        'ws_ecowater_400_boost',
        'hp_nibe_s1157',
        'hp_tank_bast9030',
        'hp_buffer_ukv100',
        'recup_unit',
        'recup_manifold',
        'recup_manifold_flat'
    ]);

    function trimPolyline3D(pts, trimStartMm, trimEndMm) {
        if (!Array.isArray(pts) || pts.length < 2) return pts ? pts.slice() : [];
        let total = 0;
        const cum = [0];
        for (let i = 0; i + 1 < pts.length; i++) {
            total += Math.hypot(
                pts[i + 1][0] - pts[i][0],
                pts[i + 1][1] - pts[i][1],
                pts[i + 1][2] - pts[i][2]
            );
            cum.push(total);
        }
        if (total < 4) return pts.slice();
        const tS = Math.max(0, Number(trimStartMm) || 0);
        const tE = Math.max(0, Number(trimEndMm) || 0);
        if (tS <= 0.1 && tE <= 0.1) return pts.slice();
        const s0 = Math.min(total, tS);
        const s1 = Math.max(0, total - tE);
        if (s1 - s0 < 4) return [];

        function sampleAt(sDist) {
            for (let i = 0; i + 1 < cum.length; i++) {
                if (sDist <= cum[i + 1] + 1e-6 || i === cum.length - 2) {
                    const segL = (cum[i + 1] - cum[i]) || 1;
                    const u = Math.max(0, Math.min(1, (sDist - cum[i]) / segL));
                    return [
                        pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u,
                        pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u,
                        pts[i][2] + (pts[i + 1][2] - pts[i][2]) * u
                    ];
                }
            }
            return pts[pts.length - 1].slice();
        }

        const out = [sampleAt(s0)];
        for (let i = 1; i + 1 < pts.length; i++) {
            if (cum[i] > s0 + 0.5 && cum[i] < s1 - 0.5) {
                out.push(pts[i].slice());
            }
        }
        out.push(sampleAt(s1));
        return out;
    }

    /**
     * Detect every pipe segment across all pipes that begins or terminates at an equipment device port
     * (EcoWater softener, NIBE heat pump / buffer, BA-ST tank, HRV unit, or 1->N manifold) and compute
     * exact C1-tangent circular-arc 3D elbow geometry + port/segment trim distances.
     */
    function computeDevicePortConnections(contextPipes) {
        const byPortKey = Object.create(null); // `${devPipeId}|${fitId}|${portId}` -> conn
        const bySegEndKey = Object.create(null); // `${segPipeId}|${segId}|p1|p2` -> conn
        const devicePorts = [];
        const allSegEntries = [];

        contextPipes.forEach(cp => {
            if (!cp) return;
            const fallbackSys = cp.system === 'water_bundle'
                ? 'cold_water'
                : (cp.system === 'recuperation' ? 'recup_supply' : (cp.system || 'sewage'));
            (cp.fittings || []).forEach(fit => {
                if (!fit || !DEVICE_FITTING_TYPES.has(fit.type)) return;
                const geom = computeFittingWorldGeom(fit);
                if (!geom || !Array.isArray(geom.ports)) return;
                const fitSys = sanitizeSegmentSystem(fit.system, fallbackSys);
                geom.ports.forEach((port, portIdx) => {
                    // A flat distribution box sits directly on the duct end: nothing to couple
                    if (fit.type === 'recup_manifold' && fit.inletStyle === 'top' && port.id === 'trunk_in') return;
                    const portSys = port.system || fitSys;
                    const portTrade = getTradeForSystem(portSys);
                    const matchBr = (geom.branches || []).find(br =>
                        br.pts && br.pts.length === 2 && !br.isTankBody && !br.isEquipDetail &&
                        Math.hypot(br.pts[1][0] - port.pt[0], br.pts[1][1] - port.pt[1], br.pts[1][2] - port.pt[2]) < 3
                    );
                    const visualDn = (matchBr && Number(matchBr.dn) > 0)
                        ? Number(matchBr.dn)
                        : (Number(port.dn) || fit.diameterMm || 25);
                    let exposedMm = Number(port.exposedStubMm) || 0;
                    if (exposedMm <= 0) {
                        // Infer exposed stub length from matching straight stub branch ending at port.pt
                        if (matchBr) {
                            const bl = Math.hypot(
                                matchBr.pts[1][0] - matchBr.pts[0][0],
                                matchBr.pts[1][1] - matchBr.pts[0][1],
                                matchBr.pts[1][2] - matchBr.pts[0][2]
                            );
                            exposedMm = Math.max(18, Math.min(82, bl - 10));
                        } else {
                            exposedMm = 28;
                        }
                    }
                    devicePorts.push({
                        devPipeId: cp.id,
                        fitId: fit.id,
                        fitType: fit.type,
                        portIdx,
                        portId: port.id,
                        pt: port.pt,
                        dir: normalizeVec3(port.dir || [0, -1, 0]),
                        dn: visualDn,
                        snapDn: Number(port.dn) || visualDn,
                        exposedStubMm: exposedMm,
                        portSys,
                        portTrade,
                        colorHex: port.colorHex || null
                    });
                });
            });
            (cp.segments || []).forEach(seg => {
                if (!seg || !seg.p1 || !seg.p2) return;
                const segProfile = (seg.profile === 'oval' || seg.profile === 'rect') ? seg.profile : 'round';
                if (segProfile !== 'round') return; // Flat/oval ducts use dedicated flat bends
                if (seg.flexPath) return; // Flexible ducts bend by themselves
                const len = Math.hypot(seg.p2[0] - seg.p1[0], seg.p2[1] - seg.p1[1], seg.p2[2] - seg.p1[2]);
                if (len < 35) return;
                const segSys = sanitizeSegmentSystem(seg.system, fallbackSys);
                const segSpec = getSystemSpec(segSys);
                const segLagMm = segSpec.isWater ? sanitizeLaggingMm(seg.laggingMm, segSys) : 0;
                allSegEntries.push({
                    segPipeId: cp.id,
                    segId: seg.id,
                    seg,
                    segSys,
                    segLagMm,
                    segTrade: getTradeForSystem(segSys),
                    len
                });
            });
        });

        devicePorts.forEach(dp => {
            const pKey = `${dp.devPipeId}|${dp.fitId}|${dp.portId}`;
            const dPort = dp.dir;
            let bestCand = null;
            let bestScore = Infinity;

            allSegEntries.forEach(se => {
                if (se.segTrade !== dp.portTrade) return;
                const segOuterR = (se.seg.diameterMm * 0.5) + (se.segLagMm || 0);
                const tipTol = Math.max(26, ((dp.snapDn || dp.dn) + se.seg.diameterMm + 2 * (se.segLagMm || 0)) * 0.42);
                const perpTol = Math.max(24, (dp.dn * 0.5) + segOuterR + 10);
                ['p1', 'p2'].forEach(endKey => {
                    const sKey = `${se.segPipeId}|${se.segId}|${endKey}`;
                    if (bySegEndKey[sKey]) return;
                    const endPt = endKey === 'p1' ? se.seg.p1 : se.seg.p2;
                    const vx = endPt[0] - dp.pt[0];
                    const vy = endPt[1] - dp.pt[1];
                    const vz = endPt[2] - dp.pt[2];
                    const d = Math.hypot(vx, vy, vz);
                    const s = vx * dPort[0] + vy * dPort[1] + vz * dPort[2];
                    const perpDist = Math.hypot(vx - s * dPort[0], vy - s * dPort[1], vz - s * dPort[2]);
                    const nearTip = d <= tipTol;
                    const nearStub = s >= -(dp.exposedStubMm + 8) && s <= Math.max(18, segOuterR + 8) && perpDist <= perpTol;
                    if (!nearTip && !nearStub) return;
                    const score = nearTip ? d : (perpDist + Math.abs(s) * 0.35 + 4);
                    if (score < bestScore) {
                        bestScore = score;
                        bestCand = { se, endKey, endPt, d, s, perpDist };
                    }
                });
            });

            if (!bestCand) return;
            const { se, endKey, endPt, s } = bestCand;
            const otherPt = endKey === 'p1' ? se.seg.p2 : se.seg.p1;
            const dPipe = normalizeVec3([otherPt[0] - endPt[0], otherPt[1] - endPt[1], otherPt[2] - endPt[2]]);
            const cosA = Math.max(-1, Math.min(1, dPort[0] * dPipe[0] + dPort[1] * dPipe[1] + dPort[2] * dPipe[2]));
            const angleRad = Math.acos(cosA);
            const angleDeg = Math.round((angleRad * 180 / Math.PI) * 10) / 10;

            const portR = dp.dn * 0.5;
            const segR = se.seg.diameterMm * 0.5;
            const maxR = Math.max(portR, segR);
            if (angleDeg > 168) return; // Skip degenerate 180° hairpin overlap back along stub
            const isElbow = angleDeg >= 12 && angleDeg <= 168;
            const segSpec = getSystemSpec(se.segSys);

            let portTrimMm = 0;
            let segTrimMm = 0;
            let e0, e1, arcPts, arcRadii;

            if (isElbow) {
                const idealLeg = Math.max(maxR * 2.0, 24) * Math.min(1.5, Math.tan(angleRad * 0.5));
                const maxPipeLeg = Math.max(14, se.len * 0.36);
                // Anchor corner on the exposed stub at pipe's projection (exact tip when snapped, or along stub if wall-offset!)
                const sCorner = Math.min(0, Math.max(-(dp.exposedStubMm - 6), s));
                const availStubBehindCorner = Math.max(8, dp.exposedStubMm + sCorner - 4);
                const portLeg = Math.max(8, Math.min(idealLeg, availStubBehindCorner, maxPipeLeg, 92));
                const pipeLeg = (Math.abs(sCorner) < 1)
                    ? portLeg
                    : Math.max(14, Math.min(idealLeg, Math.max(portLeg * 1.85, 22), maxPipeLeg, 92));
                portTrimMm = (-sCorner) + portLeg;
                segTrimMm = pipeLeg;

                e0 = [
                    dp.pt[0] - dPort[0] * portTrimMm,
                    dp.pt[1] - dPort[1] * portTrimMm,
                    dp.pt[2] - dPort[2] * portTrimMm
                ];
                e1 = [
                    endPt[0] + dPipe[0] * segTrimMm,
                    endPt[1] + dPipe[1] * segTrimMm,
                    endPt[2] + dPipe[2] * segTrimMm
                ];
                // Exact circular-arc cubic Bezier in 3D: C1-tangent to +dPort at e0 and +dPipe at e1!
                const tanQ = Math.tan(angleRad * 0.25);
                const handleFactor = (2 / 3) * (1 - tanQ * tanQ);
                const h0 = Math.max(4, portLeg * handleFactor);
                const h1 = Math.max(4, pipeLeg * handleFactor);
                const c1 = [e0[0] + dPort[0] * h0, e0[1] + dPort[1] * h0, e0[2] + dPort[2] * h0];
                const c2 = [e1[0] - dPipe[0] * h1, e1[1] - dPipe[1] * h1, e1[2] - dPipe[2] * h1];
                const steps = 10;
                const rStart = portR + 2.4;
                const rEnd = segR + 2.4;
                arcPts = [];
                arcRadii = [];
                for (let k = 0; k <= steps; k++) {
                    const t = k / steps;
                    const u = 1 - t;
                    const b0 = u * u * u;
                    const b1 = 3 * u * u * t;
                    const b2 = 3 * u * t * t;
                    const b3 = t * t * t;
                    arcPts.push([
                        b0 * e0[0] + b1 * c1[0] + b2 * c2[0] + b3 * e1[0],
                        b0 * e0[1] + b1 * c1[1] + b2 * c2[1] + b3 * e1[1],
                        b0 * e0[2] + b1 * c1[2] + b2 * c2[2] + b3 * e1[2]
                    ]);
                    arcRadii.push(rStart + (rEnd - rStart) * t);
                }
            } else {
                // Straight coaxial union coupler (handles slight lateral offset smoothly too)
                const cLen = Math.max(12, Math.min(18, dp.exposedStubMm * 0.5, se.len * 0.25));
                portTrimMm = cLen * 0.6;
                segTrimMm = cLen;
                e0 = [
                    dp.pt[0] - dPort[0] * portTrimMm,
                    dp.pt[1] - dPort[1] * portTrimMm,
                    dp.pt[2] - dPort[2] * portTrimMm
                ];
                e1 = [
                    endPt[0] + dPipe[0] * segTrimMm,
                    endPt[1] + dPipe[1] * segTrimMm,
                    endPt[2] + dPipe[2] * segTrimMm
                ];
                const span = Math.hypot(e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]);
                const h = Math.max(3, span * 0.38);
                const c1 = [e0[0] + dPort[0] * h, e0[1] + dPort[1] * h, e0[2] + dPort[2] * h];
                const c2 = [e1[0] - dPipe[0] * h, e1[1] - dPipe[1] * h, e1[2] - dPipe[2] * h];
                const rStart = portR + 2.8;
                const rEnd = segR + 2.8;
                arcPts = [];
                arcRadii = [];
                for (let k = 0; k <= 6; k++) {
                    const t = k / 6;
                    const u = 1 - t;
                    const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
                    arcPts.push([
                        b0 * e0[0] + b1 * c1[0] + b2 * c2[0] + b3 * e1[0],
                        b0 * e0[1] + b1 * c1[1] + b2 * c2[1] + b3 * e1[1],
                        b0 * e0[2] + b1 * c1[2] + b2 * c2[2] + b3 * e1[2]
                    ]);
                    arcRadii.push(rStart + (rEnd - rStart) * t);
                }
            }

            const conn = {
                devPipeId: dp.devPipeId,
                fittingId: dp.fitId,
                fitType: dp.fitType,
                portId: dp.portId,
                portPt: dp.pt.slice(),
                portDir: dPort,
                portDn: dp.dn,
                segPipeId: se.segPipeId,
                segId: se.segId,
                segEndKey: endKey,
                segDir: dPipe,
                segDn: se.seg.diameterMm,
                segSys: se.segSys,
                segTrade: se.segTrade,
                angleDeg,
                isElbow,
                portTrimMm: Math.round(portTrimMm * 10) / 10,
                segTrimMm: Math.round(segTrimMm * 10) / 10,
                e0,
                e1,
                arcPts,
                arcRadii,
                colorHex: segSpec.colorHex,
                socketColorHex: segSpec.socketColorHex,
                borderHex: segSpec.borderHex,
                socketColorRgb: segSpec.socketColorRgb,
                gasketColorRgb: segSpec.gasketColorRgb
            };
            byPortKey[pKey] = conn;
            bySegEndKey[`${se.segPipeId}|${se.segId}|${endKey}`] = conn;
        });

        return { byPortKey, bySegEndKey };
    }

    function compilePipe3D(pipe, allPipesContext) {
        const hasSegs = pipe && Array.isArray(pipe.segments) && pipe.segments.length > 0;
        const hasFits = pipe && Array.isArray(pipe.fittings) && pipe.fittings.length > 0;
        if (!pipe || (!hasSegs && !hasFits)) return null;

        // Collect all non-vertical Cold Water (Tier 0) & Hot Water (Tier 1) segments across ALL pipes:
        //   Hot Water (Tier 1) arches over Cold Water (Tier 0)
        //   Recirculation (Tier 2) arches over BOTH Cold Water (Tier 0) AND Hot Water (Tier 1, including elevated Hot arches)
        const contextPipes = Array.isArray(allPipesContext) && allPipesContext.length > 0 ? allPipesContext : [pipe];
        const devPortConns = computeDevicePortConnections(contextPipes);
        const devicePortElbows = [];
        const allColdSegs = [];
        const allHotSegs = [];
        const allShutoffValves = [];
        contextPipes.forEach(cp => {
            if (!cp) return;
            const fallbackSys = cp.system === 'water_bundle' ? 'cold_water' : (cp.system || 'sewage');
            (cp.segments || []).forEach(s => {
                const sSys = sanitizeSegmentSystem(s.system, fallbackSys);
                if (sSys !== 'cold_water' && sSys !== 'hot_water') return;
                const hL = Math.hypot(s.p2[0] - s.p1[0], s.p2[1] - s.p1[1]);
                if (hL >= 30) {
                    const entry = { pipeId: cp.id, seg: s, system: sSys, segKey: `${cp.id}|${s.id}` };
                    if (sSys === 'cold_water') allColdSegs.push(entry);
                    else allHotSegs.push(entry);
                }
            });
            (cp.fittings || []).forEach(f => {
                if (f && f.type === 'water_shutoff_valve' && Array.isArray(f.pos)) {
                    allShutoffValves.push({
                        pos: f.pos,
                        halfL: Math.round(Math.max(30, (Number(f.diameterMm) || 20) * 1.28))
                    });
                }
            });
        });

        // Pre-compute Tier 1 (Hot over Cold) crossovers so Tier 2 (Recirculation) clears even elevated Hot arches
        const hotCrossoversByKey = Object.create(null);
        allHotSegs.forEach(entry => {
            hotCrossoversByKey[entry.segKey] = findWaterCrossovers(entry.seg, 'hot_water', allColdSegs, null);
        });
        const allColdAndHotSegs = allColdSegs.concat(allHotSegs);

        const skeletonParts3D = [];
        const compiledSegments = [];
        const compiledFittings = [];
        const fittingsByTypeDn = Object.create(null);
        const nodeMap = Object.create(null);
        const penetrations = [];
        const slotPenGroups = Object.create(null);
        const lengthByDn = Object.create(null);
        const lengthBySystem = Object.create(null);
        const lengthBySystemDn = Object.create(null);
        const lengthBySpecKey = Object.create(null);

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

        const pipeFallbackSys = pipe.system === 'water_bundle'
            ? 'cold_water'
            : (pipe.system === 'recuperation' ? 'recup_supply' : pipe.system);

        pipe.segments.forEach((seg, idx) => {
            const segSys = sanitizeSegmentSystem(seg.system, pipeFallbackSys);
            const sysSpec = getSystemSpec(segSys);
            const segTrade = getTradeForSystem(segSys);
            const isRecup = !!sysSpec.isRecuperation;
            const segProfile = (seg.profile === 'oval' || seg.profile === 'rect') ? seg.profile : 'round';
            const isNonCirc = (segProfile !== 'round');
            const segWidthMm = isNonCirc ? (seg.widthMm || Math.max(seg.diameterMm, 120)) : seg.diameterMm;
            const segHeightMm = isNonCirc ? (seg.heightMm || Math.min(seg.diameterMm, 60)) : seg.diameterMm;
            const analysis = analyzeSegmentClearance(seg);
            const dnSpec = DIAMETER_CATALOG[seg.diameterMm] || null;
            const segLaggingMm = sysSpec.isWater ? sanitizeLaggingMm(seg.laggingMm, segSys) : 0;
            const segOuterDiaMm = Math.round((seg.diameterMm + 2 * segLaggingMm) * 10) / 10;
            const outerR = ((dnSpec && dnSpec.outerMm) ? dnSpec.outerMm : seg.diameterMm) * 0.5;
            const laggedOuterR = outerR + segLaggingMm;
            const socketR = ((dnSpec && dnSpec.socketOuterMm) ? dnSpec.socketOuterMm : (seg.diameterMm + 8)) * 0.5;
            const socketLen = Math.min((dnSpec && dnSpec.socketLengthMm) ? dnSpec.socketLengthMm : 34, analysis.totalLenMm * 0.35);

            // Detect 3-tier water crossovers: Hot over Cold; Recirculation over BOTH Cold AND Hot!
            let crossovers = [];
            if (!analysis.isVertical && !isRecup) {
                if (segSys === 'hot_water') {
                    const cached = hotCrossoversByKey[`${pipe.id}|${seg.id}`];
                    crossovers = cached !== undefined ? cached : findWaterCrossovers(seg, 'hot_water', allColdSegs, null);
                } else if (segSys === 'recirculation') {
                    crossovers = findWaterCrossovers(seg, 'recirculation', allColdAndHotSegs, hotCrossoversByKey);
                }
            }
            const centerline3D = seg.flexPath ? flexCurve(seg) : (crossovers.length > 0 ? buildCenterlineWithCrossovers(seg, crossovers) : null);
            if (seg.flexPath) analysis.isVertical = false;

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
                const maxApexOuter = Math.max(...crossovers.map(c => Math.round(c.zApex + laggedOuterR)));
                if (crossovers.length > 0 && maxApexOuter > analysis.zOuterMax) {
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
                    } else if (!analysis.penetratesUpperConcrete && analysis.zOuterMin >= LOWER_CONCRETE_Z_TOP - 1 && analysis.zOuterMax <= LOWER_FLOORING_Z_TOP + 1) {
                        if (analysis.zOuterMax <= LOWER_INSULATION_Z_TOP + 1) {
                            analysis.layerStatus = 'inside_lower_insulation';
                            analysis.layerBadge = 'Fits inside 13 cm Lower Insulation (-0.22..-0.09 m, incl. crossover arc)';
                            analysis.layerSeverity = 'ok';
                        } else if (analysis.zOuterMax <= LOWER_SCREED_Z_TOP + 1) {
                            const screedCoverMm = Math.round(LOWER_SCREED_Z_TOP - analysis.zOuterMax);
                            analysis.layerStatus = 'inside_lower_screed';
                            analysis.layerBadge = `Crossover arc enters 7 cm Lower Screed (${screedCoverMm} mm cover left)`;
                            analysis.layerSeverity = screedCoverMm < 20 ? 'warn' : 'ok';
                        } else if (analysis.zOuterMax <= LOWER_FLOORING_Z_TOP + 1) {
                            analysis.layerStatus = 'breaches_lower_flooring';
                            analysis.layerBadge = 'Crossover arc enters 2 cm Lower Flooring (-0.02..±0.00 m)';
                            analysis.layerSeverity = 'danger';
                        }
                    }
                }
            }

            const sizeLabel = isNonCirc
                ? `${segProfile === 'rect' ? `Rect ${segWidthMm}×${segHeightMm}` : `Oval ${segHeightMm}×${segWidthMm}`}${seg.insulated ? ' ISO' : ''}`
                : (sysSpec.isWater && segLaggingMm > 0
                    ? `Ø${seg.diameterMm} + ${segLaggingMm}mm lag (Ø${segOuterDiaMm})`
                    : `${isRecup ? (seg.ductType === 'peflex' ? 'PE-FLEX ' : 'Spiro ') : ''}Ø${seg.diameterMm}${seg.insulated ? ' ISO' : ''}`);

            totalLengthMm += segActualLenMm;
            lengthByDn[seg.diameterMm] = (lengthByDn[seg.diameterMm] || 0) + segActualLenMm;
            lengthBySystem[segSys] = (lengthBySystem[segSys] || 0) + segActualLenMm;
            const sysDnKey = `${segSys}:${seg.diameterMm}`;
            lengthBySystemDn[sysDnKey] = (lengthBySystemDn[sysDnKey] || 0) + segActualLenMm;
            const specBomKey = `${segSys}|${sizeLabel}`;
            lengthBySpecKey[specBomKey] = (lengthBySpecKey[specBomKey] || 0) + segActualLenMm;

            const connStart = devPortConns.bySegEndKey[`${pipe.id}|${seg.id}|p1`] || null;
            const connEnd = devPortConns.bySegEndKey[`${pipe.id}|${seg.id}|p2`] || null;
            const trimStartMm = connStart ? connStart.segTrimMm : 0;
            const trimEndMm = connEnd ? connEnd.segTrimMm : 0;

            if (!isNonCirc) {
                if (!connStart) registerNode(seg.p1, seg.diameterMm, segSys);
                if (!connEnd) registerNode(seg.p2, seg.diameterMm, segSys);
            }

            // Compute trimmed visual endpoints so pipe enters device-port elbows cleanly with zero overlapping butt-caps!
            const rawPoly3D = (centerline3D && centerline3D.length > 2) ? centerline3D : [seg.p1, seg.p2];
            const trimmedDraw = (trimStartMm > 0 || trimEndMm > 0)
                ? trimPolyline3D(rawPoly3D, trimStartMm, trimEndMm)
                : rawPoly3D;
            const drawPoly3D = trimmedDraw.length >= 2 ? trimmedDraw : rawPoly3D;
            const drawP1 = drawPoly3D[0];
            const drawP2 = drawPoly3D[drawPoly3D.length - 1];

            // 1. Main Pipe / Duct Barrel (Oval/Rect profile prism, curved water arch, or round cylinder)
            let barrelPart = null;
            if (isNonCirc) {
                barrelPart = buildProfileSegmentPart(
                    `${pipe.id}_${seg.id}_BARREL`,
                    `${sysSpec.shortName} ${sizeLabel} (${segActualLenMm} mm)`,
                    'pipe_pvc_barrel',
                    seg.p1,
                    seg.p2,
                    segProfile,
                    segWidthMm,
                    segHeightMm,
                    sysSpec.colorRgb,
                    seg.profileAngleDeg || 0,
                    true
                );
            } else if (seg.flexPath) {
                barrelPart = buildSweptTubePart(
                    `${pipe.id}_${seg.id}_BARREL`,
                    `${sysSpec.shortName} flexible Ø${seg.diameterMm} (${segActualLenMm} mm)`,
                    'pipe_pvc_barrel',
                    drawPoly3D,
                    outerR,
                    sysSpec.colorRgb,
                    12,
                    true
                );
            } else if (drawPoly3D.length > 2) {
                barrelPart = buildCurvedTubePart(
                    `${pipe.id}_${seg.id}_BARREL`,
                    `${sysSpec.shortName} Ø${seg.diameterMm} Overpass Arc (${segActualLenMm} mm)`,
                    'pipe_pvc_barrel',
                    drawPoly3D,
                    outerR,
                    sysSpec.colorRgb,
                    14
                );
            } else {
                barrelPart = buildCylinderPart(
                    `${pipe.id}_${seg.id}_BARREL`,
                    `${sysSpec.shortName} ${sizeLabel} (${segActualLenMm} mm)`,
                    'pipe_pvc_barrel',
                    drawP1,
                    drawP2,
                    outerR,
                    sysSpec.colorRgb,
                    14,
                    true
                );
            }
            if (barrelPart) {
                barrelPart.segmentId = seg.id;
                barrelPart.system = segSys;
                barrelPart.trade = segTrade;
                barrelPart.diameterMm = seg.diameterMm;
                skeletonParts3D.push(barrelPart);
                expandBounds(barrelPart);
            }

            // 1b. Thermal / Acoustic Insulation Jacket (+22 mm) on insulated recuperation ducts
            if (isRecup && seg.insulated && !seg.flexPath && analysis.totalLenMm >= 90) {
                const axis = normalizeVec3([seg.p2[0] - seg.p1[0], seg.p2[1] - seg.p1[1], seg.p2[2] - seg.p1[2]]);
                const insetS = Math.max(trimStartMm + (connStart ? 10 : 0), Math.min(45, analysis.totalLenMm * 0.12));
                const insetE = Math.max(trimEndMm + (connEnd ? 10 : 0), Math.min(45, analysis.totalLenMm * 0.12));
                if (analysis.totalLenMm - insetS - insetE >= 20) {
                    const isoA = [seg.p1[0] + axis[0] * insetS, seg.p1[1] + axis[1] * insetS, seg.p1[2] + axis[2] * insetS];
                    const isoB = [seg.p2[0] - axis[0] * insetE, seg.p2[1] - axis[1] * insetE, seg.p2[2] - axis[2] * insetE];
                    const isoCol = [0.28, 0.33, 0.40];
                    const isoPart = isNonCirc
                        ? buildProfileSegmentPart(
                            `${pipe.id}_${seg.id}_ISO`,
                            `Insulated Jacket ${sizeLabel}`,
                            'pipe_duct_insulation',
                            isoA, isoB, segProfile, segWidthMm + 44, segHeightMm + 44,
                            isoCol, seg.profileAngleDeg || 0, true
                        )
                        : buildCylinderPart(
                            `${pipe.id}_${seg.id}_ISO`,
                            `Insulated Jacket Ø${seg.diameterMm + 44}`,
                            'pipe_duct_insulation',
                            isoA, isoB, outerR + 22, isoCol, 14, true
                        );
                    if (isoPart) {
                        isoPart.segmentId = seg.id;
                        isoPart.system = segSys;
                        isoPart.trade = segTrade;
                        skeletonParts3D.push(isoPart);
                        expandBounds(isoPart);
                    }
                }
            }

            // 1c. Water Pipe Lagging (Otulina / Thermal Insulation Sleeve) — exact outer Ø = diameterMm + 2 * laggingMm
            // Automatically splits cleanly around any inline water_shutoff_valve placed on this pipe!
            if (sysSpec.isWater && segLaggingMm > 0) {
                const lagCol = segSys === 'hot_water'
                    ? [0.64, 0.23, 0.27]
                    : (segSys === 'recirculation' ? [0.46, 0.26, 0.62] : [0.24, 0.39, 0.60]);
                const baseInset = analysis.totalLenMm >= 90 ? Math.min(18, analysis.totalLenMm * 0.05) : 0;
                const lagTrimS = connStart ? (trimStartMm + 10) : baseInset;
                const lagTrimE = connEnd ? (trimEndMm + 10) : baseInset;
                let polyTotalLen = 0;
                for (let k = 0; k + 1 < rawPoly3D.length; k++) {
                    polyTotalLen += Math.hypot(
                        rawPoly3D[k + 1][0] - rawPoly3D[k][0],
                        rawPoly3D[k + 1][1] - rawPoly3D[k][1],
                        rawPoly3D[k + 1][2] - rawPoly3D[k][2]
                    );
                }
                let lagIntervals = [[lagTrimS, Math.max(lagTrimS, polyTotalLen - lagTrimE)]];
                if (allShutoffValves.length > 0 && analysis.totalLenMm >= 20) {
                    const straightLen = Math.hypot(seg.p2[0] - seg.p1[0], seg.p2[1] - seg.p1[1], seg.p2[2] - seg.p1[2]) || 1;
                    const ux = (seg.p2[0] - seg.p1[0]) / straightLen;
                    const uy = (seg.p2[1] - seg.p1[1]) / straightLen;
                    const uz = (seg.p2[2] - seg.p1[2]) / straightLen;
                    const lenRatio = polyTotalLen / straightLen;
                    allShutoffValves.forEach(vv => {
                        const vx = vv.pos[0] - seg.p1[0];
                        const vy = vv.pos[1] - seg.p1[1];
                        const vz = vv.pos[2] - seg.p1[2];
                        const sProj = vx * ux + vy * uy + vz * uz;
                        const perp = Math.hypot(vx - sProj * ux, vy - sProj * uy, vz - sProj * uz);
                        if (perp <= laggedOuterR + 16 && sProj >= -vv.halfL && sProj <= straightLen + vv.halfL) {
                            const cutS = sProj * lenRatio;
                            const cutA = cutS - (vv.halfL + 6);
                            const cutB = cutS + (vv.halfL + 6);
                            const nextIv = [];
                            lagIntervals.forEach(([a, b]) => {
                                if (cutB <= a || cutA >= b) {
                                    nextIv.push([a, b]);
                                } else {
                                    if (cutA - a >= 15) nextIv.push([a, cutA]);
                                    if (b - cutB >= 15) nextIv.push([cutB, b]);
                                }
                            });
                            lagIntervals = nextIv;
                        }
                    });
                }
                lagIntervals.forEach(([ivA, ivB], ivIdx) => {
                    if (ivB - ivA < 15) return;
                    const lagPoly3D = trimPolyline3D(rawPoly3D, ivA, Math.max(0, polyTotalLen - ivB));
                    let lagPart = null;
                    const partSuffix = lagIntervals.length > 1 ? `_LAGGING_${ivIdx + 1}` : '_LAGGING';
                    if (lagPoly3D.length > 2) {
                        lagPart = buildCurvedTubePart(
                            `${pipe.id}_${seg.id}${partSuffix}`,
                            `${sysSpec.shortName} Lagging Ø${segOuterDiaMm} (${seg.diameterMm}+2×${segLaggingMm} mm)`,
                            'pipe_water_lagging',
                            lagPoly3D,
                            laggedOuterR,
                            lagCol,
                            16
                        );
                    } else if (lagPoly3D.length === 2) {
                        lagPart = buildCylinderPart(
                            `${pipe.id}_${seg.id}${partSuffix}`,
                            `${sysSpec.shortName} Lagging Ø${segOuterDiaMm} (${seg.diameterMm}+2×${segLaggingMm} mm)`,
                            'pipe_water_lagging',
                            lagPoly3D[0],
                            lagPoly3D[1],
                            laggedOuterR,
                            lagCol,
                            16,
                            true
                        );
                    }
                    if (lagPart) {
                        lagPart.segmentId = seg.id;
                        lagPart.system = segSys;
                        lagPart.trade = segTrade;
                        lagPart.diameterMm = seg.diameterMm;
                        lagPart.laggingMm = segLaggingMm;
                        lagPart.outerDiameterMm = segOuterDiaMm;
                        skeletonParts3D.push(lagPart);
                        expandBounds(lagPart);
                    }
                });
            }

            // 2. Socket Bell Hub / Press Coupling / Galvanized Duct Flange near p2 (skipped when terminated by a device-port elbow!)
            if (analysis.totalLenMm >= 65 && !connEnd) {
                const endPrev = (centerline3D && centerline3D.length >= 2)
                    ? centerline3D[centerline3D.length - 2]
                    : seg.p1;
                const endSegLen = Math.hypot(seg.p2[0] - endPrev[0], seg.p2[1] - endPrev[1], seg.p2[2] - endPrev[2]);
                const effSocketLen = Math.min(isNonCirc ? 28 : socketLen, Math.max(12, endSegLen * 0.85));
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
                if (isNonCirc) {
                    const flangePart = buildProfileSegmentPart(
                        `${pipe.id}_${seg.id}_FLANGE`,
                        `Duct Coupler ${sizeLabel}`,
                        'pipe_pvc_socket',
                        bellStart, seg.p2, segProfile, segWidthMm + 12, segHeightMm + 12,
                        sysSpec.socketColorRgb, seg.profileAngleDeg || 0, true
                    );
                    if (flangePart) {
                        flangePart.segmentId = seg.id;
                        flangePart.system = segSys;
                        flangePart.trade = segTrade;
                        skeletonParts3D.push(flangePart);
                    }
                } else {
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
                        bellPart.trade = segTrade;
                        skeletonParts3D.push(bellPart);
                    }

                    // Seal ring lip (dark EPDM for sewage, metallic ring for water & ducts)
                    const ringThick = (sysSpec.isWater || isRecup) ? 5 : 8;
                    const gasketEnd = [
                        bellStart[0] + axis[0] * ringThick,
                        bellStart[1] + axis[1] * ringThick,
                        bellStart[2] + axis[2] * ringThick
                    ];
                    const gasketPart = buildCylinderPart(
                        `${pipe.id}_${seg.id}_GASKET`,
                        `${isRecup ? 'Duct Seal Ring' : (sysSpec.isWater ? 'Press Ring' : 'EPDM Seal')} Ø${seg.diameterMm}`,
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
                        gasketPart.trade = segTrade;
                        skeletonParts3D.push(gasketPart);
                    }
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
                        diameterMm: segOuterDiaMm,
                        x: px,
                        y: py
                    });
                } else {
                    const padR = sysSpec.isWater ? 10 : 12;
                    const penRadius = isNonCirc ? (Math.max(segWidthMm, segHeightMm) * 0.5 + padR) : (laggedOuterR + padR);
                    const sleevePart = buildCylinderPart(
                        `${pipe.id}_${seg.id}_PENETRATION_SLEEVE`,
                        `Concrete Floor Penetration Collar Ø${Math.round(penRadius * 2)}`,
                        'pipe_floor_penetration',
                        [px, py, CONCRETE_Z_BOT - 8],
                        [px, py, CONCRETE_Z_TOP + 8],
                        penRadius,
                        sysSpec.sleeveColorRgb,
                        16,
                        true
                    );
                    if (sleevePart) {
                        sleevePart.segmentId = seg.id;
                        sleevePart.system = segSys;
                        sleevePart.trade = segTrade;
                        skeletonParts3D.push(sleevePart);
                        expandBounds(sleevePart);
                    }
                    penetrations.push({
                        kind: 'circular_core',
                        segmentId: seg.id,
                        system: segSys,
                        trade: segTrade,
                        x: px,
                        y: py,
                        zBottom: CONCRETE_Z_BOT,
                        zTop: CONCRETE_Z_TOP,
                        diameterMm: seg.diameterMm,
                        coreDrillMm: Math.round(penRadius * 2)
                    });
                }
            }

            compiledSegments.push({
                ...seg,
                system: segSys,
                trade: segTrade,
                profile: segProfile,
                widthMm: segWidthMm,
                heightMm: segHeightMm,
                laggingMm: segLaggingMm,
                outerDiameterMm: segOuterDiaMm,
                sizeLabel,
                colorHex: sysSpec.colorHex,
                borderHex: sysSpec.borderHex,
                highlightHex: sysSpec.highlightHex,
                systemName: sysSpec.shortName,
                systemIcon: sysSpec.icon,
                isWater: !!sysSpec.isWater,
                isRecuperation: isRecup,
                index: idx,
                ...analysis,
                drawP1: drawP1.slice(),
                drawP2: drawP2.slice(),
                centerline3D: drawPoly3D.length > 2 ? drawPoly3D : null,
                trimStartMm,
                trimEndMm,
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
            const margin = TRIPLE_SLOT_SPEC.marginMm || 42;
            const minLong = grp.items.length >= 3 ? (TRIPLE_SLOT_SPEC.minLengthMm || 260) : 100;
            const minShort = TRIPLE_SLOT_SPEC.minWidthMm || 100;
            const cx = Math.round(0.5 * (minX + maxX));
            const cy = Math.round(0.5 * (minY + maxY));

            const spanXRaw = maxX - minX;
            const spanYRaw = maxY - minY;
            const longAlongX = grp.slotAxis === 'x' || (grp.slotAxis !== 'y' && spanXRaw >= spanYRaw);
            const rawSpanX = spanXRaw + maxDn + margin * 2;
            const rawSpanY = spanYRaw + maxDn + margin * 2;
            const xSpan = Math.max(longAlongX ? minLong : minShort, Math.ceil(rawSpanX / 10) * 10);
            const ySpan = Math.max(longAlongX ? minShort : minLong, Math.ceil(rawSpanY / 10) * 10);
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
                    hubPart.trade = getTradeForSystem(node.system);
                    skeletonParts3D.push(hubPart);
                }
            }
        });

        // 5. Explicit Hydraulic Elbows, Fittings & Recuperation Equipment (HRV units, 1→N manifolds, silencers, diffusers, bends)
        (Array.isArray(pipe.fittings) ? pipe.fittings : []).forEach((fit, fIdx) => {
            const fitSys = sanitizeSegmentSystem(fit.system, pipeFallbackSys);
            const sysSpec = getSystemSpec(fitSys);
            const fitTrade = getTradeForSystem(fitSys);
            const geom = computeFittingWorldGeom(fit);
            if (!geom) return;

            const bomDevM = fit.type === 'recup_unit' && fit.deviceModelId ? getRecuperatorModel(fit.deviceModelId) : null;
            const bomHpM = (fit.type === 'hp_nibe_s1157' || fit.type === 'hp_tank_bast9030' || fit.type === 'hp_buffer_ukv100') && fit.deviceModelId
                ? getHeatPumpModel(fit.deviceModelId)
                : null;
            const bomWsM = fit.type === 'ws_ecowater_400_boost'
                ? getWaterSoftenerModel(fit.deviceModelId || 'ecowater_evolution_400_boost')
                : null;
            const bomDnTag = fit.type === 'recup_manifold'
                ? `${fit.diameterMm}→${fit.branchCount || 8}×${fit.branchDn || 75}`
                : (fit.type === 'recup_unit'
                    ? (bomDevM
                        ? `${bomDevM.shortName} (${bomDevM.widthMm}×${bomDevM.depthMm}×${bomDevM.heightMm})`
                        : `${fit.unitWidthMm || 720}×${fit.unitDepthMm || 560} (4×Ø${fit.diameterMm})`)
                    : (bomHpM
                        ? (bomHpM.diameterMm
                            ? `Ø${bomHpM.diameterMm}×${bomHpM.heightMm}`
                            : `${bomHpM.widthMm}×${bomHpM.depthMm}×${bomHpM.heightMm}`)
                        : (bomWsM
                            ? `${bomWsM.widthMm}×${bomWsM.depthMm}×${bomWsM.heightMm}`
                            : String(fit.diameterMm))));
            const bomKey = `${fitSys}:${fit.type}:${bomDnTag}`;
            fittingsByTypeDn[bomKey] = (fittingsByTypeDn[bomKey] || 0) + 1;

            // Main swept body branches (slightly deeper socket shade for realistic molded fitting contrast)
            const bodyRgb = [
                Math.min(1, sysSpec.colorRgb[0] * 0.94 + 0.03),
                Math.min(1, sysSpec.colorRgb[1] * 0.94 + 0.02),
                Math.min(1, sysSpec.colorRgb[2] * 0.94 + 0.02)
            ];

            // 5a. Oriented 3D Equipment Cabinets, Manifold Plenums, Diffuser Boxes & Damper Handles
            (geom.boxes || []).forEach((bx, bxIdx) => {
                const bxRgb = bx.useSystemColor ? sysSpec.colorRgb : (bx.colorRgb || [0.68, 0.74, 0.80]);
                const boxPart = buildOrientedBoxPart(
                    `${pipe.id}_${fit.id}_BOX_${bxIdx}`,
                    bx.label || `${geom.spec.name} Housing`,
                    'pipe_equipment_box',
                    bx.localBox,
                    fit.pos,
                    fit.yawDeg,
                    bxRgb,
                    bx.wireColorRgba || [0.40, 0.82, 0.95, 0.85]
                );
                if (boxPart) {
                    boxPart.fittingId = fit.id;
                    boxPart.system = fitSys;
                    boxPart.trade = fitTrade;
                    skeletonParts3D.push(boxPart);
                    expandBounds(boxPart);
                }
            });

            // Collect any active auto-elbow connections on this device fitting's ports
            const fitPortConns = [];
            if (DEVICE_FITTING_TYPES.has(fit.type)) {
                (geom.ports || []).forEach(port => {
                    const cMatch = devPortConns.byPortKey[`${pipe.id}|${fit.id}|${port.id}`];
                    if (cMatch) fitPortConns.push(cMatch);
                });
            }

            // 5b. Swept Circular & Flat/Oval Branches / Spigots
            geom.branches.forEach((br, bIdx) => {
                const brSys = br.system || fitSys;
                const brRgb = br.colorRgb || (br.system ? getSystemSpec(br.system).colorRgb : bodyRgb);
                let brPts = br.pts;
                // Trim connected device port straight stub cleanly back to elbow tangent E0 so nothing pokes out the back!
                if (fitPortConns.length > 0 && br.pts && br.pts.length === 2 && !br.isTankBody && !br.isEquipDetail) {
                    const mConn = fitPortConns.find(mc =>
                        Math.hypot(br.pts[1][0] - mc.portPt[0], br.pts[1][1] - mc.portPt[1], br.pts[1][2] - mc.portPt[2]) < 3
                    );
                    if (mConn) {
                        const remLen = Math.hypot(mConn.e0[0] - br.pts[0][0], mConn.e0[1] - br.pts[0][1], mConn.e0[2] - br.pts[0][2]);
                        if (remLen < 2) {
                            br.drawPts = [];
                            br.trimmedByElbow = true;
                            return;
                        }
                        brPts = [br.pts[0], mConn.e0];
                        br.drawPts = brPts;
                        br.trimmedByElbow = true;
                    }
                }
                let part = null;
                if (br.profile === 'oval' || br.profile === 'rect') {
                    part = buildProfileSweptPart(
                        `${pipe.id}_${fit.id}_BODY_${bIdx}`,
                        `${sysSpec.shortName} ${geom.spec.name}`,
                        'pipe_pvc_barrel',
                        brPts,
                        br.profile,
                        br.widthMm || 117,
                        br.heightMm || 52,
                        brRgb,
                        true
                    );
                } else {
                    const radiiArg = br.radii ? br.radii : (br.dn * 0.5);
                    part = buildSweptTubePart(
                        `${pipe.id}_${fit.id}_BODY_${bIdx}`,
                        `${sysSpec.shortName} ${geom.spec.name} Ø${br.dn}`,
                        (br.isTankBody || br.isEquipDetail) ? 'pipe_equipment_box' : 'pipe_pvc_barrel',
                        brPts,
                        radiiArg,
                        brRgb,
                        br.sides || 14,
                        true
                    );
                }
                if (part) {
                    part.fittingId = fit.id;
                    part.system = brSys;
                    part.trade = fitTrade;
                    part.diameterMm = br.dn;
                    skeletonParts3D.push(part);
                    expandBounds(part);
                }
            });

            // 5c. Flared Socket Bells (kielichy) & EPDM / Press / Duct Seal Rings at each open fitting port
            geom.sockets.forEach((sk, sIdx) => {
                // Skip open-port flat socket cap when an automatic swept elbow/coupler is mounted on this port!
                if (fitPortConns.some(mc => Math.hypot(sk.pt[0] - mc.portPt[0], sk.pt[1] - mc.portPt[1], sk.pt[2] - mc.portPt[2]) < 3)) {
                    return;
                }
                const skSys = sk.system || fitSys;
                const skSpec = getSystemSpec(skSys);
                const dnSpec = DIAMETER_CATALOG[sk.dn] || DIAMETER_CATALOG[skSpec.defaultDiameterMm] || DIAMETER_CATALOG[110];
                const sockR = (dnSpec.socketOuterMm || (sk.dn + 8)) * 0.5;
                const sockLen = Math.max(12, Math.min(dnSpec.socketLengthMm || 34, sk.dn * 0.36));
                const sEnd = [
                    sk.pt[0] + sk.dir[0] * sockLen,
                    sk.pt[1] + sk.dir[1] * sockLen,
                    sk.pt[2] + sk.dir[2] * sockLen
                ];
                const bellPart = buildCylinderPart(
                    `${pipe.id}_${fit.id}_SOCK_${sIdx}`,
                    `${geom.spec.name} Socket Ø${sk.dn}`,
                    'pipe_pvc_socket',
                    sk.pt,
                    sEnd,
                    sockR,
                    skSpec.socketColorRgb,
                    14,
                    true
                );
                if (bellPart) {
                    bellPart.fittingId = fit.id;
                    bellPart.system = skSys;
                    bellPart.trade = fitTrade;
                    skeletonParts3D.push(bellPart);
                    expandBounds(bellPart);
                }

                const ringT = (skSpec.isWater || skSpec.isRecuperation) ? 5 : 7;
                const gEnd = [
                    sk.pt[0] + sk.dir[0] * ringT,
                    sk.pt[1] + sk.dir[1] * ringT,
                    sk.pt[2] + sk.dir[2] * ringT
                ];
                const gasketPart = buildCylinderPart(
                    `${pipe.id}_${fit.id}_GASK_${sIdx}`,
                    `${skSpec.isRecuperation ? 'Duct Seal' : (skSpec.isWater ? 'Press Ring' : 'EPDM Seal')} Ø${sk.dn}`,
                    'pipe_pvc_gasket',
                    sk.pt,
                    gEnd,
                    sockR + 1.4,
                    skSpec.gasketColorRgb,
                    14,
                    false
                );
                if (gasketPart) {
                    gasketPart.fittingId = fit.id;
                    gasketPart.system = skSys;
                    gasketPart.trade = fitTrade;
                    skeletonParts3D.push(gasketPart);
                }
            });

            // 5d. Automatic Smooth Swept 3D Elbows & Press-Union Collars for Connected Device Ports!
            fitPortConns.forEach((mc, cIdx) => {
                devicePortElbows.push(mc);
                const elPart = buildSweptTubePart(
                    `${pipe.id}_${fit.id}_PORT_ELBOW_${mc.portId}_${cIdx}`,
                    `${geom.spec.name} ${mc.portId} ${mc.isElbow ? `${Math.round(mc.angleDeg)}° Elbow` : 'Union'} Ø${mc.portDn}→Ø${mc.segDn}`,
                    'pipe_device_elbow',
                    mc.arcPts,
                    mc.arcRadii,
                    mc.socketColorRgb,
                    16,
                    true
                );
                if (elPart) {
                    elPart.fittingId = fit.id;
                    elPart.segmentId = mc.segId;
                    elPart.portId = mc.portId;
                    elPart.system = mc.segSys;
                    elPart.trade = mc.segTrade;
                    elPart.isAutoPortElbow = true;
                    elPart.angleDeg = mc.angleDeg;
                    skeletonParts3D.push(elPart);
                    expandBounds(elPart);
                }

                // Port-side union nut / collar at E0 + Pipe-side press collar at E1
                const collarSpecs = [
                    { pt: mc.e0, dir: mc.portDir, r: mc.portDn * 0.5 + 4.4, len: 9, tag: 'PORT' },
                    { pt: mc.e1, dir: [-mc.segDir[0], -mc.segDir[1], -mc.segDir[2]], r: mc.segDn * 0.5 + 4.4, len: 10, tag: 'PIPE' }
                ];
                collarSpecs.forEach(cs => {
                    const cA = [cs.pt[0] - cs.dir[0] * (cs.len * 0.45), cs.pt[1] - cs.dir[1] * (cs.len * 0.45), cs.pt[2] - cs.dir[2] * (cs.len * 0.45)];
                    const cB = [cs.pt[0] + cs.dir[0] * (cs.len * 0.55), cs.pt[1] + cs.dir[1] * (cs.len * 0.55), cs.pt[2] + cs.dir[2] * (cs.len * 0.55)];
                    const colPart = buildCylinderPart(
                        `${pipe.id}_${fit.id}_ELCOL_${mc.portId}_${cs.tag}`,
                        `${mc.portId} Union Collar`,
                        'pipe_pvc_socket',
                        cA, cB, cs.r, mc.socketColorRgb, 16, true
                    );
                    if (colPart) {
                        colPart.fittingId = fit.id;
                        colPart.segmentId = mc.segId;
                        colPart.system = mc.segSys;
                        colPart.trade = mc.segTrade;
                        skeletonParts3D.push(colPart);
                    }
                    const gB = [cA[0] + cs.dir[0] * 3.5, cA[1] + cs.dir[1] * 3.5, cA[2] + cs.dir[2] * 3.5];
                    const gPart = buildCylinderPart(
                        `${pipe.id}_${fit.id}_ELGSK_${mc.portId}_${cs.tag}`,
                        `${mc.portId} Seal Ring`,
                        'pipe_pvc_gasket',
                        cA, gB, cs.r + 1.0, mc.gasketColorRgb, 16, false
                    );
                    if (gPart) {
                        gPart.fittingId = fit.id;
                        gPart.segmentId = mc.segId;
                        gPart.system = mc.segSys;
                        gPart.trade = mc.segTrade;
                        skeletonParts3D.push(gPart);
                    }
                });
            });

            // Threaded Inspection Caps (for Cleanout Tee)
            (geom.caps || []).forEach((cp, cIdx) => {
                const capR = cp.dn * 0.56;
                const capLen = Math.max(14, cp.dn * 0.24);
                const cEnd = [
                    cp.pt[0] + cp.dir[0] * capLen,
                    cp.pt[1] + cp.dir[1] * capLen,
                    cp.pt[2] + cp.dir[2] * capLen
                ];
                const capPart = buildCylinderPart(
                    `${pipe.id}_${fit.id}_CAP_${cIdx}`,
                    `Cleanout Screw Cap Ø${cp.dn}`,
                    'pipe_pvc_gasket',
                    cp.pt,
                    cEnd,
                    capR,
                    [0.18, 0.22, 0.28],
                    8,
                    true
                );
                if (capPart) {
                    capPart.fittingId = fit.id;
                    capPart.system = fitSys;
                    capPart.trade = fitTrade;
                    skeletonParts3D.push(capPart);
                    expandBounds(capPart);
                }
            });

            // Compute outer Z bounds across fitting branches AND equipment boxes
            let fzMin = Infinity, fzMax = -Infinity;
            geom.branches.forEach(br => {
                const p0 = br.pts[0], pLast = br.pts[br.pts.length - 1];
                const isPureVert = p0 && pLast && Math.hypot(pLast[0] - p0[0], pLast[1] - p0[1]) < 4;
                const zPad = isPureVert ? 0 : (br.radii ? Math.max(...br.radii) : ((br.heightMm || br.dn) * 0.5));
                br.pts.forEach(p => {
                    if (p[2] - zPad < fzMin) fzMin = p[2] - zPad;
                    if (p[2] + zPad > fzMax) fzMax = p[2] + zPad;
                });
            });
            (geom.boxes || []).forEach(bx => {
                if (bx.zMin < fzMin) fzMin = bx.zMin;
                if (bx.zMax > fzMax) fzMax = bx.zMax;
            });
            if (!Number.isFinite(fzMin)) { fzMin = fit.pos[2] - fit.diameterMm * 0.5; fzMax = fit.pos[2] + fit.diameterMm * 0.5; }

            const devModel = fit.deviceModelId ? (getRecuperatorModel(fit.deviceModelId) || getHeatPumpModel(fit.deviceModelId) || getWaterSoftenerModel(fit.deviceModelId)) : null;
            compiledFittings.push({
                ...fit,
                system: fitSys,
                trade: fitTrade,
                index: fIdx,
                typeName: devModel ? devModel.name : geom.spec.name,
                typeShortName: devModel ? devModel.shortName : geom.spec.shortName,
                deviceModelName: devModel ? devModel.name : null,
                category: geom.spec.category,
                wallMountable: !!geom.spec.wallMountable,
                hasSecondaryDn: !!geom.spec.hasSecondaryDn,
                isVertical: geom.isVertical,
                mountDepthHalfMm: geom.mountDepthHalfMm,
                boundingR: geom.boundingR,
                colorHex: sysSpec.colorHex,
                borderHex: sysSpec.borderHex,
                highlightHex: sysSpec.highlightHex,
                systemName: sysSpec.shortName,
                systemIcon: sysSpec.icon,
                isWater: !!sysSpec.isWater,
                isRecuperation: !!sysSpec.isRecuperation,
                zOuterMin: Math.round(fzMin),
                zOuterMax: Math.round(fzMax),
                branches: geom.branches,
                boxes: geom.boxes,
                ports: geom.ports,
                sockets: geom.sockets,
                caps: geom.caps,
                connectedPortIds: fitPortConns.map(c => c.portId)
            });
        });

        if (!Number.isFinite(xMin)) {
            xMin = 0; xMax = 0; yMin = 0; yMax = 0; zMin = 0; zMax = 0;
        }

        const footprint2D = [
            [xMin, yMin],
            [xMax, yMin],
            [xMax, yMax],
            [xMin, yMax]
        ];

        const pipeSys = ALLOWED_PIPE_SYSTEMS.includes(pipe.system) ? pipe.system : 'sewage';
        const hasRecup = pipeSys === 'recuperation'
            || compiledSegments.some(s => s.isRecuperation)
            || compiledFittings.some(f => f.isRecuperation);
        const hasWater = !hasRecup && (pipeSys === 'water_bundle'
            || compiledSegments.some(s => s.isWater)
            || compiledFittings.some(f => f.isWater));
        const pipeTrade = hasRecup ? 'recuperation' : (hasWater ? 'water' : 'sewage');
        const firstSysId = (compiledSegments[0] && compiledSegments[0].system)
            || (compiledFittings[0] && compiledFittings[0].system)
            || (pipeSys === 'water_bundle' ? 'cold_water' : (pipeSys === 'recuperation' ? 'recup_supply' : pipeSys));
        const primarySpec = getSystemSpec(firstSysId);

        return {
            id: pipe.id,
            name: pipe.name,
            shortName: pipe.name,
            system: pipeSys,
            trade: pipeTrade,
            isWaterPipe: hasWater,
            isRecuperationPipe: hasRecup,
            systemIcon: hasRecup ? '🌀' : (pipeSys === 'water_bundle' ? '💧' : primarySpec.icon),
            category: hasRecup ? 'recuperation_duct' : (hasWater ? 'water_pipe' : 'sewage_pipe'),
            isPipe: true,
            isRoomFurniture: true, // Enables seamless 3D rendering in objects_3d.html & walkthrough_3d.html
            room: pipe.roomId,
            roomId: pipe.roomId,
            floor: pipe.floor,
            hostWallId: 'FLOOR_UPPER_CONCRETE',
            normal: [0, 0, 1],
            material: pipeSys === 'water_bundle'
                ? 'pex_ppr_water'
                : (hasRecup ? 'hvac_recuperation' : primarySpec.materialId),
            materialLabel: pipeSys === 'water_bundle'
                ? 'Domestic Water 3-Line Bundle (Cold Blue / Hot Red / Recirc Violet)'
                : (hasRecup ? 'Recuperation MVHR Ductwork & Equipment (PE-FLEX / Spiro / Oval)' : primarySpec.name),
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
            lengthBySpecKey,
            jointCount,
            fittingCount: compiledFittings.length,
            fittingsByTypeDn,
            penetrations,
            segments: compiledSegments,
            fittings: compiledFittings,
            devicePortElbows,
            footprint2D,
            skeletonParts3D,
            frontParts3D: []
        };
    }

    // =========================================================================
    // MULTI-VERSION MEP SETUPS + PER-VERSION UNDO / REDO HISTORY ENGINE
    // =========================================================================
    const MAX_HISTORY = 60;
    const versionHistoryMap = Object.create(null);
    let isRestoringHistory = false;
    let batchDepth = 0;
    let batchSnapshot = null;
    let versionUidSeq = 1;

    function clonePipeList(list) {
        return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
    }

    function ensureVersionsInitialized() {
        const stored = PersistenceService.getAll(VERSIONS_ENTITY_TYPE);
        let list = Array.isArray(stored) ? stored.map(normalizeVersionRecord).filter(Boolean) : [];
        if (list.length === 0) {
            const currentPipes = PersistenceService.getAll(ENTITY_TYPE);
            const nowIso = new Date().toISOString();
            list = [{
                id: 'VER_default',
                name: 'Default Setup',
                isActive: true,
                createdAt: nowIso,
                updatedAt: nowIso,
                pipes: clonePipeList(currentPipes)
            }];
            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
            return list;
        }
        let activeIdx = list.findIndex(v => v.isActive);
        if (activeIdx === -1) {
            activeIdx = 0;
            list[0].isActive = true;
            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
        } else {
            let hadMultiple = false;
            list.forEach((v, idx) => {
                if (idx !== activeIdx && v.isActive) {
                    v.isActive = false;
                    hadMultiple = true;
                }
            });
            if (hadMultiple) {
                PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
            }
        }
        return list;
    }

    function getActiveVersionRecord() {
        const list = ensureVersionsInitialized();
        return list.find(v => v.isActive) || list[0];
    }

    function getActiveHistory() {
        const active = getActiveVersionRecord();
        const key = active ? active.id : 'VER_default';
        if (!versionHistoryMap[key]) {
            versionHistoryMap[key] = { undo: [], redo: [] };
        }
        return versionHistoryMap[key];
    }

    function summarizeVersion(v) {
        const pipes = Array.isArray(v.pipes) ? v.pipes : [];
        let segmentCount = 0;
        let fittingCount = 0;
        pipes.forEach(p => {
            segmentCount += Array.isArray(p.segments) ? p.segments.length : 0;
            fittingCount += Array.isArray(p.fittings) ? p.fittings.length : 0;
        });
        return {
            id: v.id,
            name: v.name,
            isActive: Boolean(v.isActive),
            createdAt: v.createdAt,
            updatedAt: v.updatedAt,
            pipeCount: pipes.length,
            segmentCount,
            fittingCount
        };
    }

    function syncActiveVersionPipes(nextPipesList) {
        const list = ensureVersionsInitialized();
        const idx = list.findIndex(v => v.isActive);
        const targetIdx = idx !== -1 ? idx : 0;
        list[targetIdx].isActive = true;
        list[targetIdx].pipes = clonePipeList(nextPipesList);
        list[targetIdx].updatedAt = new Date().toISOString();
        PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
    }

    function nextVersionId() {
        return `VER_${Date.now().toString(36)}_${versionUidSeq++}`;
    }

    function makeUniqueVersionName(preferred, existingList) {
        const used = new Set((existingList || []).map(v => v.name.toLowerCase()));
        const base = sanitizeVersionName(preferred, 'Setup');
        if (!used.has(base.toLowerCase())) return base;
        for (let n = 2; n < 500; n++) {
            const cand = sanitizeVersionName(`${base} ${n}`, `Setup ${n}`);
            if (!used.has(cand.toLowerCase())) return cand;
        }
        return sanitizeVersionName(`${base} ${Date.now().toString(36).slice(-3)}`, 'Setup');
    }

    function recordUndoTransition(prevList, nextList) {
        if (isRestoringHistory || batchDepth > 0) return;
        const prevJson = JSON.stringify(prevList || []);
        const nextJson = JSON.stringify(nextList || []);
        if (prevJson === nextJson) return;
        const hist = getActiveHistory();
        hist.undo.push(JSON.parse(prevJson));
        if (hist.undo.length > MAX_HISTORY) hist.undo.shift();
        hist.redo.length = 0;
    }

    // =========================================================================
    // PUBLIC STORE API
    // =========================================================================
    /**
     * Brings saved ventilation ducts in line with two rules: a riser through the slab ends on the concrete (3160, it used
     * to be the finished floor 3330), and a distribution box fed from above or below is flat and sits on the duct end.
     * Everything joined further on moves along; the first upright duct on the way takes up the height difference.
     * Returns a corrected copy, or null when there is nothing to change.
     */
    function lowerDuctsToConcrete(pipes) {
        if (!Array.isArray(pipes)) return null;
        const list = JSON.parse(JSON.stringify(pipes));
        const parts = [];
        list.forEach(pipe => {
            const isDuct = (sys) => getTradeForSystem(sys || pipe.system) === 'recuperation';
            (pipe.segments || []).forEach(g => {
                if (!isDuct(g.system)) return;
                parts.push({ seg: g, ends: [{ id: 'p1', pt: g.p1.slice() }, { id: 'p2', pt: g.p2.slice() }] });
            });
            (pipe.fittings || []).forEach(f => {
                const geom = isDuct(f.system) || f.type === 'recup_unit' ? computeFittingWorldGeom(f) : null;
                if (!geom) return;
                const part = { fit: f, rise: 0, ends: geom.ports.map(p => ({ id: p.id, pt: p.pt.slice() })) };
                const trunk = f.type === 'recup_manifold' && f.inletStyle === 'top' && part.ends.find(e => e.id === 'trunk_in');
                if (trunk) {
                    // Ends as they were with the old, tall box and its 76 mm collar
                    const t = Math.max(125, Number(f.diameterMm) || 0), b = Number(f.branchDn) === 90 ? 90 : 75;
                    const tall = Number(f.boxRows) === 2 && (Number(f.branchCount) || 8) >= 4 ? Math.max(t + 36, b * 2 + 64) : Math.max(t + 24, b + 44);
                    const side = f.flip ? -1 : 1;
                    const flat = Math.abs(trunk.pt[2] - f.pos[2]);
                    trunk.pt[2] = f.pos[2] + side * (tall / 2 + 76);
                    part.rise = side * (tall / 2 + 76 - flat);
                }
                parts.push(part);
            });
        });
        const joinedTo = (part, end) => parts.flatMap(o => (o === part ? [] : o.ends
            .filter(e => Math.hypot(e.pt[0] - end.pt[0], e.pt[1] - end.pt[1], e.pt[2] - end.pt[2]) <= 6).map(e => ({ part: o, end: e }))));
        const moved = new Set();
        let changed = false;
        const pushOn = (part, except, dz) => part.ends.filter(e => e !== except).forEach(e => joinedTo(part, e).forEach(j => shift(j.part, j.end, dz)));
        const shift = (part, via, dz) => {
            if (Math.abs(dz) < 0.5 || moved.has(part) || (part.fit && part.fit.type === 'recup_unit')) return;
            moved.add(part);
            changed = true;
            if (part.fit) {
                const own = dz + part.rise;
                part.fit.pos[2] = Math.round(part.fit.pos[2] + own);
                pushOn(part, via, own);
                return;
            }
            const g = part.seg, near = g[via.id], far = via.id === 'p1' ? g.p2 : g.p1;
            const upright = Math.hypot(near[0] - far[0], near[1] - far[1]) < 1;
            const before = far[2] - near[2], after = before - dz;
            near[2] = Math.round(near[2] + dz);
            if (upright && before * after > 0 && Math.abs(after) >= 20) return;
            far[2] = Math.round(far[2] + dz);
            pushOn(part, via, dz);
        };
        parts.filter(p => p.seg).forEach(part => {
            const g = part.seg, top = part.ends[g.p1[2] > g.p2[2] ? 0 : 1], bottom = part.ends[g.p1[2] > g.p2[2] ? 1 : 0];
            if (Math.hypot(g.p1[0] - g.p2[0], g.p1[1] - g.p2[1]) >= 1) return;
            if (Math.abs(top.pt[2] - FLOORING_Z_TOP) > 2 || bottom.pt[2] > CONCRETE_Z_BOT + 1 || moved.has(part)) return;
            moved.add(part);
            changed = true;
            const dz = CONCRETE_Z_TOP - top.pt[2];
            g[top.id][2] = CONCRETE_Z_TOP;
            joinedTo(part, top).forEach(j => shift(j.part, j.end, dz));
        });
        parts.filter(p => p.fit && p.rise && !moved.has(p)).forEach(part => {
            moved.add(part);
            changed = true;
            part.fit.pos[2] = Math.round(part.fit.pos[2] + part.rise);
            pushOn(part, part.ends.find(e => e.id === 'trunk_in'), part.rise);
        });
        return changed ? list : null;
    }

    (function lowerSavedDuctsOnce() {
        const MIGRATION_KEY = 'jetski_pipe_migration_ducts_on_concrete_v1';
        try {
            if (typeof window === 'undefined' || !window.localStorage) return;
            if (PersistenceService.getAdapterName() !== 'localStorage') return;
            if (window.localStorage.getItem(MIGRATION_KEY) === '1') return;
            if (PersistenceService.getAdapter().readRaw(ENTITY_TYPE) !== null) {
                const next = lowerDuctsToConcrete(PersistenceService.getAll(ENTITY_TYPE));
                if (next) PersistenceService.saveAll(ENTITY_TYPE, next);
            }
            const versions = PersistenceService.getAll(VERSIONS_ENTITY_TYPE) || [];
            let changed = false;
            versions.forEach(v => {
                const next = lowerDuctsToConcrete(v.pipes);
                if (next) { v.pipes = next; changed = true; }
            });
            if (changed) PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, versions);
            window.localStorage.setItem(MIGRATION_KEY, '1');
        } catch (err) {
            console.warn('PipeStore: could not lower saved ducts to the concrete');
        }
    }());

    const PipeStore = {
        lowerDuctsToConcrete,
        flexCurve,
        flexInfo,
        ENTITY_TYPE,
        ALLOWED_DIAMETERS,
        ALLOWED_SEWAGE_DIAMETERS,
        ALLOWED_WATER_DIAMETERS,
        ALLOWED_RECUP_DIAMETERS,
        ALLOWED_SEGMENT_SYSTEMS,
        UPPER_SLAB_FOOTPRINT,
        LOWER_CONCRETE_Z_BOT,
        LOWER_CONCRETE_Z_TOP,
        LOWER_INSULATION_Z_TOP,
        LOWER_SCREED_Z_TOP,
        LOWER_FLOORING_Z_TOP,
        CONCRETE_Z_BOT,
        CONCRETE_Z_TOP,
        INSULATION_Z_TOP,
        SCREED_Z_TOP,
        FLOORING_Z_TOP,
        UPPER_CEILING_Z,

        getSystemSpec: getSystemSpec,
        getTradeForSystem: getTradeForSystem,
        sanitizeLaggingMm: sanitizeLaggingMm,
        getSegmentOuterDiameterMm: getSegmentOuterDiameterMm,
        getTradesCatalog: function () { return TRADES_CATALOG.slice(); },
        getDuctPresets: function () { return DUCT_PRESETS.slice(); },
        getRecuperatorModels: function () { return RECUPERATOR_MODELS.slice(); },
        getRecuperatorModel: getRecuperatorModel,
        getHeatPumpModels: function () { return HEATPUMP_MODELS.slice(); },
        getHeatPumpModel: getHeatPumpModel,
        getWaterSoftenerModels: function () { return WATERSOFTENER_MODELS.slice(); },
        getWaterSoftenerModel: getWaterSoftenerModel,
        getFittingSpec: getFittingSpec,
        getFittingsCatalog: function () { return FITTINGS_CATALOG.slice(); },
        getDefaultSecondaryDn: getDefaultSecondaryDn,
        getMaxSewageHorizontalCenterZ: getMaxSewageHorizontalCenterZ,
        getDefaultSewageHorizontalZ: getDefaultSewageHorizontalZ,
        clampSewageHorizontalZ: clampSewageHorizontalZ,
        clampSewageSegmentPoints: clampSewageSegmentPoints,
        clampSewageFittingZ: clampSewageFittingZ,
        computeFittingLocalGeom: computeFittingLocalGeom,
        computeFittingWorldGeom: computeFittingWorldGeom,

        getCatalog: function () {
            return {
                trades: TRADES_CATALOG,
                systems: SYSTEM_CATALOG,
                ductPresets: DUCT_PRESETS,
                recuperatorModels: RECUPERATOR_MODELS,
                heatPumpModels: HEATPUMP_MODELS,
                waterSoftenerModels: WATERSOFTENER_MODELS,
                tripleSlotSpec: TRIPLE_SLOT_SPEC,
                material: MATERIAL_SPEC,
                diameters: DIAMETER_CATALOG,
                fittingsCatalog: FITTINGS_CATALOG,
                lowerFloorLayers: LOWER_FLOOR_LAYERS,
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
            const prev = clonePipeList(this.getAll());
            const normalized = (Array.isArray(pipesList) ? pipesList : [])
                .map(normalizePipeItem)
                .filter(Boolean);
            recordUndoTransition(prev, normalized);
            const res = PersistenceService.saveAll(ENTITY_TYPE, normalized);
            syncActiveVersionPipes(normalized);
            return res;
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
            const parentSys = list[idx].system === 'water_bundle'
                ? 'cold_water'
                : (list[idx].system === 'recuperation' ? 'recup_supply' : (list[idx].system || 'sewage'));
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
            const pitch = clampNum(o.pitchMm, 50, 180, TRIPLE_SLOT_SPEC.pitchMm || 90);
            const coldDn = sanitizeDiameter(o.coldDn || TRIPLE_SLOT_SPEC.defaultColdDn, 'cold_water');
            const hotDn = sanitizeDiameter(o.hotDn || TRIPLE_SLOT_SPEC.defaultHotDn, 'hot_water');
            const recircDn = sanitizeDiameter(o.recircDn || TRIPLE_SLOT_SPEC.defaultRecircDn, 'recirculation');
            const lagMm = sanitizeLaggingMm(o.laggingMm, 'cold_water');
            const maxOuter = Math.max(coldDn, hotDn, recircDn) + 2 * lagMm;
            const minGap = TRIPLE_SLOT_SPEC.minGapMm || 40;
            const effPitch = Math.max(pitch, Math.ceil((maxOuter + minGap) / 5) * 5);
            const suffix = Date.now().toString(36).slice(-5);
            const slotGroupId = `SLOT_W_${suffix}`;

            const offsets = [-effPitch, 0, effPitch];
            const specs = [
                { key: 'COLD', system: 'cold_water', dn: coldDn, title: 'Cold Water' },
                { key: 'HOT', system: 'hot_water', dn: hotDn, title: 'Hot Water' },
                { key: 'RECIRC', system: 'recirculation', dn: recircDn, title: 'Recirculation' }
            ];

            const newSegs = specs.map((sp, i) => {
                const off = offsets[i];
                const px = axis === 'x' ? cx + off : cx;
                const py = axis === 'y' ? cy + off : cy;
                const segRec = {
                    id: `W_${sp.key}_${suffix}`,
                    system: sp.system,
                    p1: [px, py, zTop],
                    p2: [px, py, zBot],
                    diameterMm: sp.dn,
                    kind: 'floor_penetration',
                    slotGroupId,
                    slotAxis: axis,
                    slotPitchMm: effPitch,
                    customSlotPitch: o.pitchMm !== undefined,
                    label: lagMm > 0
                        ? `${sp.title} Ø${sp.dn}+${lagMm}mm lag (Ø${sp.dn + 2 * lagMm}) drop`
                        : `${sp.title} Ø${sp.dn} drop (3-pipe slot)`
                };
                if (lagMm > 0) segRec.laggingMm = lagMm;
                return segRec;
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

        updateTripleSlotSpacing: function (pipeId, slotGroupId, newPitchMm) {
            if (!pipeId || !slotGroupId) return false;
            const list = this.getAll();
            const pIdx = list.findIndex(p => p.id === pipeId);
            if (pIdx === -1) return false;
            const changed = repositionSlotGroupOnSegments(list[pIdx].segments, slotGroupId, newPitchMm, list, true);
            if (!changed) return false;
            this.saveAll(list);
            return true;
        },

        deleteSegment: function (pipeId, segId) {
            const list = this.getAll();
            const pIdx = list.findIndex(p => p.id === pipeId);
            if (pIdx === -1) return false;
            const nextSegs = list[pIdx].segments.filter(s => s.id !== segId);
            const hasFits = Array.isArray(list[pIdx].fittings) && list[pIdx].fittings.length > 0;
            if (nextSegs.length === 0 && !hasFits) {
                list.splice(pIdx, 1);
            } else {
                list[pIdx].segments = nextSegs;
            }
            this.saveAll(list);
            return true;
        },

        addFitting: function (pipeId, fittingObj, metaOpts) {
            const list = this.getAll();
            const idx = pipeId ? list.findIndex(p => p.id === pipeId) : -1;
            const fitSys = sanitizeSegmentSystem(fittingObj && fittingObj.system, 'sewage');
            if (idx !== -1) {
                const existingFits = Array.isArray(list[idx].fittings) ? list[idx].fittings : [];
                const norm = normalizeFitting(fittingObj, existingFits.length, fitSys);
                if (!norm) return null;
                list[idx].fittings = existingFits.concat([norm]);
                this.saveAll(list);
                return { pipeId: list[idx].id, fitting: norm };
            }
            const o = metaOpts || {};
            const roomCode = sanitizeText(o.roomId || '1.02', 24);
            const sysSpec = getSystemSpec(fitSys);
            const seq = list.length + 1;
            const newPipeId = pipeId || `PIPE_${sysSpec.isRecuperation ? 'RECUP' : (sysSpec.isWater ? 'WATER' : 'SEWAGE')}_${roomCode.replace(/[^A-Za-z0-9]/g, '_')}_${seq}`;
            const normFit = normalizeFitting(fittingObj, 0, fitSys);
            if (!normFit) return null;
            const created = this.addPipe({
                id: newPipeId,
                name: `${o.roomName || roomCode} ${sysSpec.isRecuperation ? 'Recuperation' : sysSpec.shortName} #${seq}`,
                system: sysSpec.isRecuperation ? 'recuperation' : fitSys,
                roomId: roomCode,
                floor: o.floor || 'first',
                segments: [],
                fittings: [normFit]
            });
            return created && created.fittings && created.fittings[0]
                ? { pipeId: created.id, fitting: created.fittings[0] }
                : null;
        },

        updateFitting: function (pipeId, fittingId, patch) {
            const list = this.getAll();
            const pIdx = list.findIndex(p => p.id === pipeId);
            if (pIdx === -1 || !Array.isArray(list[pIdx].fittings)) return null;
            const fIdx = list[pIdx].fittings.findIndex(f => f.id === fittingId);
            if (fIdx === -1) return null;
            const cur = list[pIdx].fittings[fIdx];
            const updated = normalizeFitting(Object.assign({}, cur, patch, { id: fittingId }), fIdx, cur.system);
            if (!updated) return null;
            list[pIdx].fittings[fIdx] = updated;
            this.saveAll(list);
            return updated;
        },

        deleteFitting: function (pipeId, fittingId) {
            const list = this.getAll();
            const pIdx = list.findIndex(p => p.id === pipeId);
            if (pIdx === -1 || !Array.isArray(list[pIdx].fittings)) return false;
            const nextFits = list[pIdx].fittings.filter(f => f.id !== fittingId);
            const hasSegs = Array.isArray(list[pIdx].segments) && list[pIdx].segments.length > 0;
            if (nextFits.length === 0 && !hasSegs) {
                list.splice(pIdx, 1);
            } else {
                list[pIdx].fittings = nextFits;
            }
            this.saveAll(list);
            return true;
        },

        clearAll: function () {
            return this.saveAll([]);
        },

        resetDefaults: function () {
            const prev = clonePipeList(this.getAll());
            const res = PersistenceService.resetToDefaults(ENTITY_TYPE);
            const next = clonePipeList(this.getAll());
            recordUndoTransition(prev, next);
            syncActiveVersionPipes(next);
            return res;
        },

        // =====================================================================
        // MULTI-VERSION MEP SETUP MANAGEMENT
        // =====================================================================
        getVersions: function () {
            return ensureVersionsInitialized().map(summarizeVersion);
        },

        getActiveVersion: function () {
            return summarizeVersion(getActiveVersionRecord());
        },

        switchVersion: function (versionId) {
            const list = ensureVersionsInitialized();
            const targetIdx = list.findIndex(v => v.id === versionId);
            if (targetIdx === -1) return null;

            // Flush live active pipes into the outgoing version first so zero edits are lost
            const curIdx = list.findIndex(v => v.isActive);
            if (curIdx !== -1) {
                list[curIdx].pipes = clonePipeList(this.getAll());
            }
            if (curIdx === targetIdx) {
                return summarizeVersion(list[targetIdx]);
            }

            list.forEach((v, idx) => { v.isActive = (idx === targetIdx); });
            batchDepth = 0;
            batchSnapshot = null;
            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);

            const targetPipes = clonePipeList(list[targetIdx].pipes);
            isRestoringHistory = true;
            try {
                PersistenceService.saveAll(ENTITY_TYPE, targetPipes);
            } finally {
                isRestoringHistory = false;
            }
            return summarizeVersion(list[targetIdx]);
        },

        createEmptyVersion: function (name) {
            const list = ensureVersionsInitialized();
            const curIdx = list.findIndex(v => v.isActive);
            if (curIdx !== -1) {
                list[curIdx].pipes = clonePipeList(this.getAll());
                list[curIdx].isActive = false;
            }
            const cleanName = (typeof name === 'string' && name.trim().length > 0)
                ? sanitizeVersionName(name, `Setup ${list.length + 1}`)
                : makeUniqueVersionName(`Setup ${list.length + 1}`, list);
            const nowIso = new Date().toISOString();
            const created = {
                id: nextVersionId(),
                name: cleanName,
                isActive: true,
                createdAt: nowIso,
                updatedAt: nowIso,
                pipes: []
            };
            list.push(created);
            batchDepth = 0;
            batchSnapshot = null;
            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);

            isRestoringHistory = true;
            try {
                PersistenceService.saveAll(ENTITY_TYPE, []);
            } finally {
                isRestoringHistory = false;
            }
            return summarizeVersion(created);
        },

        duplicateVersion: function (sourceVersionId, name) {
            const list = ensureVersionsInitialized();
            const curIdx = list.findIndex(v => v.isActive);
            if (curIdx !== -1) {
                list[curIdx].pipes = clonePipeList(this.getAll());
            }
            const srcIdx = sourceVersionId
                ? list.findIndex(v => v.id === sourceVersionId)
                : (curIdx !== -1 ? curIdx : 0);
            if (srcIdx === -1) return null;

            const src = list[srcIdx];
            list.forEach(v => { v.isActive = false; });
            const cleanName = (typeof name === 'string' && name.trim().length > 0)
                ? sanitizeVersionName(name, `${src.name} Copy`)
                : makeUniqueVersionName(`${src.name} Copy`, list);
            const nowIso = new Date().toISOString();
            const clonedPipes = clonePipeList(src.pipes);
            const duplicated = {
                id: nextVersionId(),
                name: cleanName,
                isActive: true,
                createdAt: nowIso,
                updatedAt: nowIso,
                pipes: clonedPipes
            };
            list.push(duplicated);
            batchDepth = 0;
            batchSnapshot = null;
            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);

            isRestoringHistory = true;
            try {
                PersistenceService.saveAll(ENTITY_TYPE, clonePipeList(clonedPipes));
            } finally {
                isRestoringHistory = false;
            }
            return summarizeVersion(duplicated);
        },

        duplicateActiveVersion: function (name) {
            const active = getActiveVersionRecord();
            return this.duplicateVersion(active ? active.id : null, name);
        },

        renameVersion: function (versionId, newName) {
            const trimmed = sanitizeVersionName(newName, '');
            if (!trimmed) return null;
            const list = ensureVersionsInitialized();
            const idx = list.findIndex(v => v.id === versionId);
            if (idx === -1) return null;
            list[idx].name = trimmed;
            list[idx].updatedAt = new Date().toISOString();
            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
            return summarizeVersion(list[idx]);
        },

        deleteVersion: function (versionId) {
            const list = ensureVersionsInitialized();
            if (list.length <= 1) return null; // Always keep at least 1 version
            const idx = list.findIndex(v => v.id === versionId);
            if (idx === -1) return null;
            const wasActive = Boolean(list[idx].isActive);
            list.splice(idx, 1);
            delete versionHistoryMap[versionId];

            if (wasActive) {
                const nextIdx = Math.min(idx, list.length - 1);
                list.forEach((v, i) => { v.isActive = (i === nextIdx); });
                batchDepth = 0;
                batchSnapshot = null;
                PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
                const nextPipes = clonePipeList(list[nextIdx].pipes);
                isRestoringHistory = true;
                try {
                    PersistenceService.saveAll(ENTITY_TYPE, nextPipes);
                } finally {
                    isRestoringHistory = false;
                }
                return { deletedId: versionId, activeVersion: summarizeVersion(list[nextIdx]) };
            }

            PersistenceService.saveAll(VERSIONS_ENTITY_TYPE, list);
            return { deletedId: versionId, activeVersion: summarizeVersion(list.find(v => v.isActive) || list[0]) };
        },

        subscribeVersions: function (listener) {
            return PersistenceService.subscribe(VERSIONS_ENTITY_TYPE, listener);
        },

        beginBatch: function () {
            if (batchDepth === 0) {
                batchSnapshot = clonePipeList(this.getAll());
            }
            batchDepth += 1;
        },

        endBatch: function () {
            if (batchDepth <= 0) return;
            batchDepth -= 1;
            if (batchDepth === 0 && batchSnapshot !== null) {
                const startSnap = batchSnapshot;
                batchSnapshot = null;
                recordUndoTransition(startSnap, clonePipeList(this.getAll()));
            }
        },

        canUndo: function () {
            return getActiveHistory().undo.length > 0;
        },

        canRedo: function () {
            return getActiveHistory().redo.length > 0;
        },

        getHistoryCounts: function () {
            const hist = getActiveHistory();
            return { undo: hist.undo.length, redo: hist.redo.length };
        },

        clearHistory: function () {
            const hist = getActiveHistory();
            hist.undo.length = 0;
            hist.redo.length = 0;
            batchDepth = 0;
            batchSnapshot = null;
        },

        undo: function () {
            const hist = getActiveHistory();
            if (hist.undo.length === 0) return false;
            batchDepth = 0;
            batchSnapshot = null;
            hist.redo.push(clonePipeList(this.getAll()));
            if (hist.redo.length > MAX_HISTORY) hist.redo.shift();
            const prev = hist.undo.pop();
            isRestoringHistory = true;
            try {
                PersistenceService.saveAll(ENTITY_TYPE, prev);
                syncActiveVersionPipes(prev);
            } finally {
                isRestoringHistory = false;
            }
            return true;
        },

        redo: function () {
            const hist = getActiveHistory();
            if (hist.redo.length === 0) return false;
            batchDepth = 0;
            batchSnapshot = null;
            hist.undo.push(clonePipeList(this.getAll()));
            if (hist.undo.length > MAX_HISTORY) hist.undo.shift();
            const next = hist.redo.pop();
            isRestoringHistory = true;
            try {
                PersistenceService.saveAll(ENTITY_TYPE, next);
                syncActiveVersionPipes(next);
            } finally {
                isRestoringHistory = false;
            }
            return true;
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
